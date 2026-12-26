const STOP = new Set(["the","and","for","with","from","this","that","your","you","are","was","how","why","what","when","where","who","into","about","after","before","over","under","new","best","top","vs","part","full","official","video","a","an","to","of","in","on","is","it","my","i","we","our","at","by","as","or","be","if","but","not","more","most","can","will","all","one","two","3","4","5"]);

function tokens(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/).filter(word => word.length > 2 && !STOP.has(word));
}
function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
function scoreBand(value) {
  return value >= 70 ? "Strong" : value >= 45 ? "Moderate" : "Early";
}

export async function onRequestPost({ request, env }) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });
  if (!env.YOUTUBE_API_KEY) return json({ error: "YouTube API key is not configured." }, 500);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Send a valid JSON request." }, 400); }
  const niche = String(body.niche || "").trim().slice(0, 100);
  const audience = String(body.audience || "").trim().slice(0, 80);
  const region = String(body.region || "").trim().toUpperCase();
  const days = Math.min(365, Math.max(30, Number(body.days) || 90));
  if (!niche || niche.length < 2) return json({ error: "Enter a niche or topic with at least 2 characters." }, 400);
  if (region && !/^[A-Z]{2}$/.test(region)) return json({ error: "Choose a valid two-letter country code." }, 400);

  const api = async (resource, params) => {
    const url = new URL("https://www.googleapis.com/youtube/v3/" + resource);
    Object.entries({ ...params, key: env.YOUTUBE_API_KEY }).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
    });
    const response = await fetch(url);
    const data = await response.json();
    if (!response.ok) throw new Error(data?.error?.message || "YouTube API request failed.");
    return data;
  };

  try {
    const publishedAfter = new Date(Date.now() - days * 86400000).toISOString();
    const search = await api("search", {
      part: "snippet", type: "video", q: niche, order: "relevance",
      maxResults: 25, publishedAfter, ...(region ? { regionCode: region } : {})
    });
    const ids = (search.items || []).map(item => item.id?.videoId).filter(Boolean);
    if (!ids.length) {
      return json({
        niche, audience, sampleSize: 0, videos: [], channels: [], subtopics: [],
        metrics: { medianViews: 0, medianViewsPerDay: 0, averageEngagementRate: 0, activeCreators: 0 },
        opportunityScore: 0, opportunityBand: "Insufficient data",
        recommendations: ["Try a broader niche phrase or a longer research window."],
        analysisNote: "No matching public videos were returned for this query and time window.",
        source: "YouTube Data API v3", generatedAt: new Date().toISOString()
      });
    }

    const videoData = await api("videos", { part: "snippet,statistics,contentDetails", id: ids.join(",") });
    const videos = (videoData.items || []).map(video => {
      const publishedAt = video.snippet?.publishedAt || null;
      const ageDays = Math.max(1, publishedAt ? (Date.now() - Date.parse(publishedAt)) / 86400000 : 1);
      const views = Number(video.statistics?.viewCount || 0);
      const likes = Number(video.statistics?.likeCount || 0);
      const comments = Number(video.statistics?.commentCount || 0);
      return {
        videoId: video.id,
        title: video.snippet?.title || "Untitled video",
        channelId: video.snippet?.channelId || "",
        channelTitle: video.snippet?.channelTitle || "Unknown channel",
        publishedAt, views, likes, comments,
        viewsPerDay: Math.round(views / ageDays),
        engagementRate: views ? Number(((likes + comments) / views * 100).toFixed(2)) : 0
      };
    }).sort((a, b) => b.viewsPerDay - a.viewsPerDay);

    const channelIds = [...new Set(videos.map(video => video.channelId).filter(Boolean))];
    const channelData = channelIds.length
      ? await api("channels", { part: "snippet,statistics", id: channelIds.slice(0, 50).join(",") })
      : { items: [] };
    const channelMap = new Map((channelData.items || []).map(channel => [channel.id, {
      id: channel.id,
      title: channel.snippet?.title || "YouTube channel",
      subscribers: Number(channel.statistics?.subscriberCount || 0),
      hiddenSubscribers: Boolean(channel.statistics?.hiddenSubscriberCount),
      videoCount: Number(channel.statistics?.videoCount || 0),
      url: "https://www.youtube.com/channel/" + channel.id
    }]));
    const creators = channelIds.map(id => channelMap.get(id)).filter(Boolean);
    const medianViews = Math.round(median(videos.map(video => video.views)));
    const medianViewsPerDay = Math.round(median(videos.map(video => video.viewsPerDay)));
    const averageEngagementRate = Number((videos.reduce((sum, video) => sum + video.engagementRate, 0) / videos.length).toFixed(2));
    const activeCreators = creators.length;
    const smallCreatorCount = creators.filter(channel => !channel.hiddenSubscribers && channel.subscribers < 100000).length;
    const smallCreatorShare = activeCreators ? smallCreatorCount / activeCreators : 0;

    const counts = new Map();
    videos.forEach(video => {
      const words = [...new Set(tokens(video.title))];
      words.forEach(word => counts.set(word, (counts.get(word) || 0) + 1));
    });
    const subtopics = [...counts.entries()]
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([topic, mentions]) => ({ topic, mentions }));

    const demandScore = Math.min(100, Math.round(Math.log10(Math.max(1, medianViewsPerDay) + 1) * 18));
    const competitionPenalty = Math.min(35, Math.max(0, activeCreators - 5) * 3 + Math.round((1 - smallCreatorShare) * 15));
    const opportunityScore = Math.max(0, Math.min(100, Math.round(demandScore + smallCreatorShare * 25 - competitionPenalty)));
    const recommendations = [];
    if (smallCreatorShare >= 0.5) recommendations.push("Several sampled creators have under 100,000 subscribers. Test a focused subtopic where a smaller channel can compete with a clear angle.");
    else recommendations.push("The sampled results lean toward established creators. Narrow the niche to a specific audience, problem or format before entering.");
    if (subtopics.length) recommendations.push("Validate the strongest recurring subtopics with a small batch of videos rather than covering the entire niche at once.");
    if (averageEngagementRate > 3) recommendations.push("The sample shows comparatively active public engagement. Study the questions and objections viewers leave in comments.");
    else recommendations.push("Public engagement in this sample is modest. Look for underserved questions and stronger practical value, not just broad topic coverage.");
    recommendations.push("Treat views-per-day and creator size as directional public signals, not search-volume estimates or guaranteed future demand.");

    return json({
      niche, audience, region: region || "Worldwide", days,
      sampleSize: videos.length,
      metrics: { medianViews, medianViewsPerDay, averageEngagementRate, activeCreators, smallCreatorShare: Number((smallCreatorShare * 100).toFixed(1)) },
      opportunityScore, opportunityBand: scoreBand(opportunityScore),
      subtopics,
      channels: creators.sort((a, b) => b.subscribers - a.subscribers).slice(0, 8),
      videos: videos.slice(0, 10),
      recommendations,
      methodology: "One relevance-ranked sample of up to 25 public videos published in the selected time window. Demand is proxied by observed views-per-day; competition is proxied by distinct creators and public subscriber counts. This is not YouTube keyword search volume.",
      source: "YouTube Data API v3",
      generatedAt: new Date().toISOString()
    });
  } catch (error) {
    return json({ error: error.message || "Could not research this niche." }, 502);
  }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type" } });
}
