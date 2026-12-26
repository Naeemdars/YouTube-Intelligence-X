const SUPABASE_URL = "https://ctdaqlfqtixvhgddqeus.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN0ZGFxbGZxdGl4dmhnZGRxZXVzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgyMDA4NTMsImV4cCI6MjExMzc3Njg1M30.NdP86CwngcQzwGtloZL6na6nMws2EyZL-Wy-m-Bm9L8";
const MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";

function extractText(result) {
  if (typeof result === "string") return result;
  if (typeof result?.response === "string") return result.response;
  if (Array.isArray(result?.content)) return result.content.map(item => item.text || "").join("\n");
  return "";
}

export async function onRequestPost({ request, env }) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });
  if (!env.AI || typeof env.AI.run !== "function") return json({ error: "Workers AI binding is unavailable. Check the AI binding named AI." }, 503);
  if (!env.YOUTUBE_API_KEY) return json({ error: "YouTube API key is not configured." }, 500);
  const token = (request.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in to use Growth Strategist." }, 401);
  try {
    const auth = await fetch(SUPABASE_URL + "/auth/v1/user", {
      headers: { apikey: SUPABASE_ANON_KEY, authorization: "Bearer " + token }
    });
    if (!auth.ok) return json({ error: "Supabase session verification failed. Please refresh your sign-in and retry.", httpStatus: auth.status }, auth.status === 401 ? 401 : 502);
  } catch {
    return json({ error: "Could not verify your account session." }, 502);
  }

  let body;
  try { body = await request.json(); } catch { return json({ error: "Send valid JSON." }, 400); }
  const input = String(body.channel || "").trim().slice(0, 300);
  const goal = String(body.goal || "increase_reach");
  const audience = String(body.audience || "").trim().slice(0, 120);
  const capacity = String(body.capacity || "2 videos per week").slice(0, 80);
  const goals = {
    increase_reach: "Increase reach and views",
    improve_consistency: "Build a consistent publishing habit",
    grow_subscribers: "Convert viewers into subscribers",
    improve_engagement: "Improve audience engagement",
    launch_new_format: "Test a new content format"
  };
  if (!input) return json({ error: "Enter your YouTube channel URL or @handle." }, 400);
  if (!goals[goal]) return json({ error: "Choose a valid growth goal." }, 400);
  let handle = "", channelId = "", selectedVideoId = "";
  try {
    if (/^UC[A-Za-z0-9_-]{20,}$/.test(input)) channelId = input;
    else if (input.startsWith("@")) handle = input.slice(1);
    else if (/^https?:\/\//i.test(input)) {
      const url = new URL(input);
      const host = url.hostname.toLowerCase().replace(/^www\./, "");
      const isYoutube = host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be";
      if (!isYoutube) return json({ error: "Paste a YouTube video link, channel link, or @handle." }, 400);
      const parts = url.pathname.split("/").filter(Boolean);
      if (host === "youtu.be") selectedVideoId = parts[0] || "";
      else if (url.searchParams.get("v")) selectedVideoId = url.searchParams.get("v");
      else if (["shorts", "live", "embed"].includes(parts[0]) && parts[1]) selectedVideoId = parts[1];
      else if (parts[0] === "channel" && parts[1]) channelId = parts[1];
      else if (parts[0]?.startsWith("@")) handle = parts[0].slice(1);
      else if (parts[0] === "c" && parts[1]) handle = parts[1];
      else if (parts[0] === "user" && parts[1]) handle = parts[1];
      else return json({ error: "Use a YouTube video link (watch, youtu.be, shorts) or channel link (@handle)." }, 400);
      if (selectedVideoId && !/^[A-Za-z0-9_-]{6,20}$/.test(selectedVideoId)) return json({ error: "That YouTube video link does not contain a valid video ID." }, 400);
    } else handle = input.replace(/^@/, "");
  } catch { return json({ error: "That channel URL is not valid." }, 400); }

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
    let selectedVideo = null;
    if (selectedVideoId) {
      const videoData = await api("videos", { part: "snippet,statistics,contentDetails", id: selectedVideoId });
      const video = videoData.items?.[0];
      if (!video) return json({ error: "Video not found or it is not publicly accessible." }, 404);
      selectedVideo = {
        id: video.id, title: video.snippet?.title || "Untitled",
        description: String(video.snippet?.description || "").slice(0, 1800),
        publishedAt: video.snippet?.publishedAt || null,
        views: Number(video.statistics?.viewCount || 0),
        likes: Number(video.statistics?.likeCount || 0),
        comments: Number(video.statistics?.commentCount || 0),
        duration: video.contentDetails?.duration || null,
        channelId: video.snippet?.channelId || "",
        channelTitle: video.snippet?.channelTitle || ""
      };
      channelId = selectedVideo.channelId;
    }
    const channelData = await api("channels", {
      part: "snippet,statistics,contentDetails",
      ...(channelId ? { id: channelId } : { forHandle: handle })
    });
    const channel = channelData.items?.[0];
    if (!channel) return json({ error: "Channel not found. Check the URL or @handle." }, 404);
    const uploadsId = channel.contentDetails?.relatedPlaylists?.uploads;
    let recentVideos = [];
    if (uploadsId) {
      const playlist = await api("playlistItems", { part: "snippet,contentDetails", playlistId: uploadsId, maxResults: 15 });
      const ids = (playlist.items || []).map(item => item.contentDetails?.videoId).filter(Boolean);
      if (ids.length) {
        const details = await api("videos", { part: "snippet,statistics,contentDetails", id: ids.join(",") });
        recentVideos = (details.items || []).map(video => ({
          title: video.snippet?.title || "Untitled",
          publishedAt: video.snippet?.publishedAt || null,
          views: Number(video.statistics?.viewCount || 0),
          likes: Number(video.statistics?.likeCount || 0),
          comments: Number(video.statistics?.commentCount || 0),
          duration: video.contentDetails?.duration || null,
          videoId: video.id
        }));
      }
    }
    if (!recentVideos.length) return json({ error: "No recent public uploads were found for this channel, so a grounded strategy cannot be generated." }, 422);
    const stats = channel.statistics || {};
    const avgViews = Math.round(recentVideos.reduce((sum, video) => sum + video.views, 0) / recentVideos.length);
    const engagement = recentVideos.reduce((sum, video) => sum + video.likes + video.comments, 0);
    const views = recentVideos.reduce((sum, video) => sum + video.views, 0);
    const engagementRate = views ? Number((engagement / views * 100).toFixed(2)) : 0;
    const sample = recentVideos.map((video, index) =>
      (index + 1) + ". " + video.title + " | " + video.views + " views | " + video.publishedAt
    ).join("\n");
    const system = "You are Growth Strategist, a practical YouTube channel growth consultant. Create realistic, testable recommendations grounded only in the supplied public channel data and user constraints. Do not promise views, subscribers, revenue or virality. Do not claim access to private YouTube Analytics. Clearly separate observed facts from hypotheses. Prefer experiments with measurable success criteria, realistic effort and a clear decision rule. Be candid and avoid generic advice.";
    const prompt = "Create a 30-day YouTube growth strategy.\nCHANNEL: " + (channel.snippet?.title || "YouTube channel") +
      "\nCHANNEL DESCRIPTION: " + String(channel.snippet?.description || "").slice(0, 1200) +
      "\nSUBSCRIBERS: " + (stats.hiddenSubscriberCount ? "Hidden" : Number(stats.subscriberCount || 0)) +
      "\nTOTAL PUBLIC VIEWS: " + Number(stats.viewCount || 0) +
      "\nTOTAL UPLOADS: " + Number(stats.videoCount || 0) +
      "\nRECENT SAMPLE: " + recentVideos.length + " latest public uploads" +
      "\nAVERAGE VIEWS IN SAMPLE: " + avgViews +
      "\nPUBLIC ENGAGEMENT RATE IN SAMPLE: " + engagementRate + "%" +
      (selectedVideo ? "\nVIDEO LINK PROVIDED FOR FOCUSED AUDIT: " + JSON.stringify(selectedVideo) : "") +
      "\nUSER GOAL: " + goals[goal] +
      "\nTARGET AUDIENCE: " + (audience || "Infer cautiously from channel content; state uncertainty") +
      "\nPUBLISHING CAPACITY: " + capacity +
      "\nRECENT UPLOADS:\n" + sample +
      (selectedVideo ? "\n\nFOCUSED VIDEO AUDIT REQUIRED: Evaluate the supplied video's title, description, published date, public views/likes/comments and its relationship to the channel's recent uploads. Give a separate video-level diagnosis: packaging strengths and weaknesses, title improvement options, description/metadata improvements, likely audience promise, and 3 specific changes to test. Do not infer click-through rate, audience retention, impressions or watch time because those private analytics were not supplied." : "") +
      "\n\nReturn these sections: 1) Executive diagnosis with 3 observed signals, 2) Biggest growth bottleneck hypotheses (label as hypotheses), 3) Positioning and audience recommendation, 4) Three prioritized growth experiments with hypothesis, exact action, effort, metric and 30-day decision rule, 5) A realistic week-by-week 30-day action plan respecting publishing capacity, 6) Packaging and content recommendations based on the sampled titles, 7) What to stop, start and continue, 8) Risks and what public data cannot tell us, 9) First 3 actions to take this week." + (selectedVideo ? " Add a clearly labeled section: VIDEO-SPECIFIC AUDIT with the requested video diagnosis and 3 actionable edits." : "") + " Avoid claiming causation from views or subscriber counts.";
    const ai = await env.AI.run(MODEL, {
      messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
      max_tokens: 3500, temperature: 0.25
    });
    const strategy = extractText(ai).trim();
    if (!strategy) return json({ error: "The AI returned an empty strategy. Please try again." }, 502);
    return json({
      channel: { id: channel.id, title: channel.snippet?.title || "YouTube channel", url: "https://www.youtube.com/channel/" + channel.id },
      inputMode: selectedVideo ? "video_and_channel" : "channel",
      selectedVideo,
      goal, goalLabel: goals[goal], audience, capacity, capacityLabel: capacity,
      sampleSize: recentVideos.length, recentVideos: recentVideos.slice(0, 10),
      publicMetrics: { subscribers: stats.hiddenSubscriberCount ? null : Number(stats.subscriberCount || 0), subscribersHidden: Boolean(stats.hiddenSubscriberCount), averageRecentViews: avgViews, engagementRate },
      strategy, model: MODEL, generatedAt: new Date().toISOString(),
      methodology: selectedVideo ? "Includes a focused review of the supplied public video plus the channel profile and up to 15 latest public uploads. Public metrics are directional signals, not private YouTube Analytics." : "Based on channel profile and up to 15 latest public uploads. Public views, likes and comments are directional signals, not private YouTube Analytics or proof of causation."
    });
  } catch (error) {
    return json({ error: error.message || "Could not generate a growth strategy." }, 502);
  }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type, authorization" } });
}
