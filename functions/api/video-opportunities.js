const STOP = new Set(["the","and","for","with","from","this","that","your","you","are","was","how","why","what","when","where","who","into","about","after","before","over","under","new","best","top","vs","part","full","official","video","2026","2025","2024","a","an","to","of","in","on","is","it","my","i","we","our","at","by","as","or","be","if","but","not","more","most","can","will","all","one","two","3","4","5"]);

function tokenize(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/)
    .filter(word => word.length > 2 && !STOP.has(word));
}
function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a,b) => a-b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid-1] + sorted[mid]) / 2;
}
function parseChannel(value) {
  const input = String(value || "").trim();
  if (/^UC[A-Za-z0-9_-]{20,}$/.test(input)) return { id: input };
  if (input.startsWith("@")) return { handle: input.slice(1) };
  if (/^https?:\/\//i.test(input)) {
    const url = new URL(input);
    if (!/(^|\.)youtube\.com$/i.test(url.hostname)) throw new Error("Use a YouTube channel URL or @handle.");
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "channel" && parts[1]) return { id: parts[1] };
    if (parts[0]?.startsWith("@")) return { handle: parts[0].slice(1) };
    if (parts[0] === "c" && parts[1]) return { handle: parts[1] };
    throw new Error("Use a channel URL such as youtube.com/@handle.");
  }
  return { handle: input.replace(/^@/, "") };
}

export async function onRequestPost({ request, env }) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });
  if (!env.YOUTUBE_API_KEY) return json({ error: "YouTube API key is not configured." }, 500);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Send a valid JSON request." }, 400); }
  const channels = Array.isArray(body.channels) ? body.channels.map(v => String(v).trim()).filter(Boolean) : [];
  if (channels.length < 2 || channels.length > 5) return json({ error: "Enter between 2 and 5 competitor channels." }, 400);
  if (channels.some(v => v.length > 300)) return json({ error: "A channel entry is too long." }, 400);

  const api = async (resource, params) => {
    const url = new URL("https://www.googleapis.com/youtube/v3/" + resource);
    Object.entries({ ...params, key: env.YOUTUBE_API_KEY }).forEach(([key,value]) => url.searchParams.set(key, String(value)));
    const response = await fetch(url);
    const data = await response.json();
    if (!response.ok) throw new Error(data?.error?.message || "YouTube API request failed.");
    return data;
  };

  try {
    const reports = await Promise.all(channels.map(async input => {
      const target = parseChannel(input);
      const channelData = await api("channels", {
        part: "snippet,statistics,contentDetails",
        ...(target.id ? { id: target.id } : { forHandle: target.handle })
      });
      const channel = channelData.items?.[0];
      if (!channel) throw new Error("Channel not found: " + input);
      const uploadsId = channel.contentDetails?.relatedPlaylists?.uploads;
      let videos = [];
      if (uploadsId) {
        const playlist = await api("playlistItems", { part: "snippet,contentDetails", playlistId: uploadsId, maxResults: 20 });
        const ids = (playlist.items || []).map(item => item.contentDetails?.videoId).filter(Boolean);
        if (ids.length) {
          const videoData = await api("videos", { part: "snippet,statistics", id: ids.join(",") });
          const now = Date.now();
          videos = (videoData.items || []).map(video => {
            const publishedAt = video.snippet?.publishedAt || null;
            const ageDays = Math.max(1, publishedAt ? (now - Date.parse(publishedAt)) / 86400000 : 1);
            const views = Number(video.statistics?.viewCount || 0);
            return {
              title: video.snippet?.title || "Untitled video",
              videoId: video.id,
              publishedAt,
              views,
              likes: Number(video.statistics?.likeCount || 0),
              comments: Number(video.statistics?.commentCount || 0),
              viewsPerDay: Math.round(views / ageDays)
            };
          });
        }
      }
      const baseline = median(videos.map(v => v.viewsPerDay));
      const ranked = videos.map(v => ({
        ...v,
        performanceIndex: baseline ? Number((v.viewsPerDay / baseline).toFixed(2)) : 0
      })).sort((a,b) => b.performanceIndex - a.performanceIndex);
      return {
        channel: { id: channel.id, title: channel.snippet?.title || "YouTube channel", url: "https://www.youtube.com/channel/" + channel.id },
        baselineViewsPerDay: Math.round(baseline),
        videos: ranked
      };
    }));

    const allVideos = reports.flatMap(report => report.videos.map(video => ({ ...video, channelTitle: report.channel.title })));
    const standoutVideos = allVideos.filter(video => video.performanceIndex >= 1.5).sort((a,b) => b.performanceIndex-a.performanceIndex).slice(0,12);
    const termCounts = new Map();
    allVideos.forEach(video => {
      const words = tokenize(video.title);
      for (let i=0; i<words.length; i++) {
        termCounts.set(words[i], (termCounts.get(words[i]) || 0) + 1);
        if (i < words.length-1) {
          const phrase = words[i] + " " + words[i+1];
          termCounts.set(phrase, (termCounts.get(phrase) || 0) + 1);
        }
      }
    });
    const topics = [...termCounts.entries()].filter(([term,count]) => count >= 2 && term.split(" ").length === 2)
      .sort((a,b) => b[1]-a[1]).slice(0,8).map(([term,count]) => ({ topic: term, mentions: count }));
    const patterns = [
      { name: "Number-led titles", count: allVideos.filter(v => /^\s*\d+/.test(v.title)).length },
      { name: "Question-led titles", count: allVideos.filter(v => /^\s*(why|how|what|is|can|does|did)\b/i.test(v.title)).length },
      { name: "Bracket or parenthesis hooks", count: allVideos.filter(v => /[[(].+[)\]]/.test(v.title)).length },
      { name: "VS or comparison titles", count: allVideos.filter(v => /\b(vs\.?|versus|compared to)\b/i.test(v.title)).length }
    ].filter(item => item.count > 0).sort((a,b) => b.count-a.count);

    const ideaTopics = topics.length ? topics.map(t => t.topic) : standoutVideos.slice(0,5).map(v => tokenize(v.title).slice(0,2).join(" ")).filter(Boolean);
    const templates = [
      topic => "I Tested " + topic + " So You Don't Have To",
      topic => "The Truth About " + topic + " Nobody Explains",
      topic => "7 " + topic + " Mistakes Beginners Should Avoid",
      topic => topic.charAt(0).toUpperCase() + topic.slice(1) + ": What Actually Works?",
      topic => "I Tried " + topic + " for 30 Days. Here's What Happened"
    ];
    const ideas = Array.from({ length: 10 }, (_, index) => {
      const topic = ideaTopics[index % Math.max(1, ideaTopics.length)] || "your niche";
      return { title: templates[index % templates.length](topic), angle: index % 2 ? "Explain the practical lesson with examples and a clear takeaway." : "Test the idea with a real comparison, experiment or case study.", basedOn: topic };
    });
    return json({
      channels: reports.map(report => ({
        channel: report.channel,
        baselineViewsPerDay: report.baselineViewsPerDay,
        videosAnalyzed: report.videos.length,
        standoutVideos: report.videos.filter(v => v.performanceIndex >= 1.5).slice(0,5)
      })),
      standoutVideos,
      recurringTopics: topics,
      titlePatterns: patterns,
      ideas,
      analysisNote: "Heuristic analysis of up to 20 recent public uploads per channel. Standouts are videos with at least 1.5x that channel's median views-per-day in this sample. This is a research signal, not a prediction of future views.",
      source: "YouTube Data API v3",
      generatedAt: new Date().toISOString()
    });
  } catch (error) {
    return json({ error: error.message || "Could not analyze these channels." }, 502);
  }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type" } });
}
