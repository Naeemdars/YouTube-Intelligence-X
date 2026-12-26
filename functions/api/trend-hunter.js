const STOP = new Set(["the","and","for","with","from","this","that","your","you","are","was","how","why","what","when","where","who","into","about","after","before","over","under","new","best","top","vs","part","full","official","video","a","an","to","of","in","on","is","it","my","i","we","our","at","by","as","or","be","if","but","not","more","most","can","will","all","one","two","3","4","5","2026","2025"]);
function words(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/).filter(word => word.length > 2 && !STOP.has(word));
}
function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
export async function onRequestPost({ request, env }) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });
  if (!env.YOUTUBE_API_KEY) return json({ error: "YouTube API key is not configured." }, 500);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Send a valid JSON request." }, 400); }
  const seed = String(body.seed || "").trim().slice(0, 100);
  const region = String(body.region || "").trim().toUpperCase();
  const windowDays = Math.min(30, Math.max(7, Number(body.windowDays) || 30));
  if (seed.length < 2) return json({ error: "Enter a topic or niche with at least 2 characters." }, 400);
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
  const fetchWindow = async (after, before) => {
    const search = await api("search", {
      part: "snippet", type: "video", q: seed, order: "date", maxResults: 25,
      publishedAfter: after.toISOString(), publishedBefore: before.toISOString(),
      ...(region ? { regionCode: region } : {})
    });
    const ids = (search.items || []).map(item => item.id?.videoId).filter(Boolean);
    if (!ids.length) return [];
    const details = await api("videos", { part: "snippet,statistics", id: ids.join(",") });
    return (details.items || []).map(video => {
      const publishedAt = video.snippet?.publishedAt || null;
      const ageDays = Math.max(1, (before.getTime() - Date.parse(publishedAt || before)) / 86400000);
      const views = Number(video.statistics?.viewCount || 0);
      const likes = Number(video.statistics?.likeCount || 0);
      const comments = Number(video.statistics?.commentCount || 0);
      return {
        videoId: video.id, title: video.snippet?.title || "Untitled video",
        channelTitle: video.snippet?.channelTitle || "Unknown channel",
        publishedAt, views, viewsPerDay: Math.round(views / ageDays),
        engagementRate: views ? Number(((likes + comments) / views * 100).toFixed(2)) : 0
      };
    });
  };

  try {
    const now = new Date();
    const currentStart = new Date(now.getTime() - windowDays * 86400000);
    const previousStart = new Date(now.getTime() - 2 * windowDays * 86400000);
    const [current, previous] = await Promise.all([
      fetchWindow(currentStart, now),
      fetchWindow(previousStart, currentStart)
    ]);
    if (!current.length) return json({
      seed, region: region || "Worldwide", windowDays, currentSample: 0, previousSample: previous.length,
      trends: [], videos: [], recommendations: ["Try a broader topic phrase or select a different region."],
      note: "No recent matching public videos were found in the selected window.",
      source: "YouTube Data API v3", generatedAt: now.toISOString()
    });

    const currentCounts = new Map(), previousCounts = new Map();
    const countTitles = (videos, counts) => videos.forEach(video => {
      const unique = [...new Set(words(video.title))];
      unique.forEach(word => counts.set(word, (counts.get(word) || 0) + 1));
    });
    countTitles(current, currentCounts);
    countTitles(previous, previousCounts);
    const trends = [...currentCounts.entries()]
      .filter(([topic, count]) => count >= 2 && topic.length > 2)
      .map(([topic, currentMentions]) => {
        const previousMentions = previousCounts.get(topic) || 0;
        const growth = previousMentions
          ? Math.round((currentMentions - previousMentions) / previousMentions * 100)
          : currentMentions * 100;
        const currentVelocity = median(current.filter(video => words(video.title).includes(topic)).map(video => video.viewsPerDay));
        const previousVelocity = median(previous.filter(video => words(video.title).includes(topic)).map(video => video.viewsPerDay));
        const velocityGrowth = previousVelocity
          ? Math.round((currentVelocity - previousVelocity) / previousVelocity * 100)
          : (currentVelocity > 0 ? 100 : 0);
        const momentumScore = Math.min(100, Math.max(0,
          Math.round(35 + Math.min(45, Math.max(-35, growth) * 0.45) + Math.min(20, Math.max(-20, velocityGrowth) * 0.25))
        ));
        return { topic, currentMentions, previousMentions, mentionGrowthPercent: growth,
          medianViewsPerDay: currentVelocity, velocityGrowthPercent: velocityGrowth, momentumScore,
          signal: growth >= 50 && velocityGrowth >= 20 ? "Rising" : growth > 0 || velocityGrowth > 0 ? "Watch" : "Cooling" };
      })
      .sort((a, b) => b.momentumScore - a.momentumScore || b.currentMentions - a.currentMentions)
      .slice(0, 12);

    const recommendations = [];
    if (trends.some(item => item.signal === "Rising")) recommendations.push("Investigate the rising terms first. Check whether the videos offer a repeatable viewer problem you can solve.");
    else recommendations.push("The sample does not show a strong rising phrase. Try a broader seed topic or compare a different region.");
    recommendations.push("Open several example videos and review their upload dates, audience comments and originality before choosing a topic.");
    recommendations.push("Search ranking and the 25-result sample can affect these signals. Treat them as leads to validate, not proof of overall platform-wide trend demand.");
    return json({
      seed, region: region || "Worldwide", windowDays, currentSample: current.length, previousSample: previous.length,
      trends, videos: current.sort((a, b) => b.viewsPerDay - a.viewsPerDay).slice(0, 10),
      recommendations,
      methodology: "Compares up to 25 date-sorted public search results in each of two equal time windows. Topic momentum uses repeated title terms and median views/day. Search sampling is not a complete YouTube trend index.",
      source: "YouTube Data API v3", generatedAt: now.toISOString()
    });
  } catch (error) {
    return json({ error: error.message || "Could not scan emerging topics." }, 502);
  }
}
export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type" } });
}
