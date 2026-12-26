const SUPABASE_URL = "https://ctdaqlfqtixvhgddqeus.supabase.co";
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
  if (!env.AI?.run) return json({ error: "Workers AI binding is unavailable." }, 503);
  if (!env.YOUTUBE_API_KEY) return json({ error: "YouTube API key is not configured." }, 500);
  const supabaseKey = request.headers.get("apikey");
  if (!supabaseKey) return json({ error: "Supabase client key is missing." }, 401);
  const token = (request.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in to use Revenue Planner." }, 401);
  try {
    const auth = await fetch(SUPABASE_URL + "/auth/v1/user", { headers: { apikey: supabaseKey, authorization: "Bearer " + token } });
    if (!auth.ok) return json({ error: "Your session could not be verified. Please sign in again." }, auth.status === 401 ? 401 : 502);
  } catch { return json({ error: "Could not verify your account session." }, 502); }
  let body;
  try { body = await request.json(); } catch { return json({ error: "Send valid JSON." }, 400); }
  const input = String(body.channel || "").trim().slice(0, 300);
  const niche = String(body.niche || "").trim().slice(0, 100);
  const audience = String(body.audience || "").trim().slice(0, 120);
  const market = String(body.market || "Worldwide").slice(0, 60);
  const stages = {
    "Starting out": "Starting out / not monetized",
    "Building an audience": "Building an audience",
    "Eligible or applying": "May be eligible or applying for YouTube Partner Program",
    "Already monetized": "Already monetized",
    "Established creator": "Established creator diversifying income"
  };
  const stage = stages[body.stage] ? body.stage : "Starting out";
  if (!input) return json({ error: "Enter a YouTube channel URL or @handle." }, 400);
  let handle = "", channelId = "";
  try {
    if (/^UC[A-Za-z0-9_-]{20,}$/.test(input)) channelId = input;
    else if (input.startsWith("@")) handle = input.slice(1);
    else if (/^https?:\/\//i.test(input)) {
      const url = new URL(input);
      const host = url.hostname.toLowerCase().replace(/^www\./, "");
      if (host !== "youtube.com" && host !== "m.youtube.com") return json({ error: "Paste a YouTube channel URL or @handle." }, 400);
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts[0] === "channel" && parts[1]) channelId = parts[1];
      else if (parts[0]?.startsWith("@")) handle = parts[0].slice(1);
      else if ((parts[0] === "c" || parts[0] === "user") && parts[1]) handle = parts[1];
      else return json({ error: "Use youtube.com/@handle or a channel @handle." }, 400);
    } else handle = input.replace(/^@/, "");
    if (!channelId && !/^[A-Za-z0-9._-]{2,}$/.test(handle)) return json({ error: "That channel handle is not valid." }, 400);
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
    const channelData = await api("channels", { part: "snippet,statistics,contentDetails", ...(channelId ? { id: channelId } : { forHandle: handle }) });
    const channel = channelData.items?.[0];
    if (!channel) return json({ error: "Channel not found. Check the URL or @handle." }, 404);
    let recentVideos = [];
    const uploadsId = channel.contentDetails?.relatedPlaylists?.uploads;
    if (uploadsId) {
      const playlist = await api("playlistItems", { part: "snippet,contentDetails", playlistId: uploadsId, maxResults: 15 });
      const ids = (playlist.items || []).map(item => item.contentDetails?.videoId).filter(Boolean);
      if (ids.length) {
        const details = await api("videos", { part: "snippet,statistics,contentDetails", id: ids.join(",") });
        recentVideos = (details.items || []).map(video => ({
          title: video.snippet?.title || "Untitled", publishedAt: video.snippet?.publishedAt || null,
          views: Number(video.statistics?.viewCount || 0), likes: Number(video.statistics?.likeCount || 0),
          comments: Number(video.statistics?.commentCount || 0), videoId: video.id
        }));
      }
    }
    const stats = channel.statistics || {};
    const views = recentVideos.reduce((sum, video) => sum + video.views, 0);
    const interactions = recentVideos.reduce((sum, video) => sum + video.likes + video.comments, 0);
    const avgViews = recentVideos.length ? Math.round(views / recentVideos.length) : 0;
    const engagementRate = views ? Number((interactions / views * 100).toFixed(2)) : 0;
    const sample = recentVideos.map((v, i) => (i + 1) + ". " + v.title + " | " + v.views + " views | " + v.publishedAt).join("\n") || "No recent public uploads found.";
    const prompt = "Create a realistic creator monetization roadmap using only the public channel facts and creator context below. Clearly label observations and hypotheses.\nCHANNEL: " + (channel.snippet?.title || "YouTube channel") +
      "\nDESCRIPTION: " + String(channel.snippet?.description || "").slice(0, 1200) +
      "\nSUBSCRIBERS: " + (stats.hiddenSubscriberCount ? "Hidden" : Number(stats.subscriberCount || 0)) +
      "\nTOTAL VIEWS: " + Number(stats.viewCount || 0) + "\nUPLOADS: " + Number(stats.videoCount || 0) +
      "\nRECENT SAMPLE: " + recentVideos.length + " videos; average views " + avgViews + "; public engagement " + engagementRate + "%" +
      "\nNICHE: " + (niche || "Infer cautiously from content") + "\nAUDIENCE: " + (audience || "Infer cautiously") +
      "\nMARKET: " + market + "\nSTAGE: " + stages[stage] + "\nRECENT TITLES:\n" + sample +
      "\n\nSections: 1) Readiness diagnosis. 2) Rank best-fit monetization paths: YouTube Partner Program ads/fan funding where applicable, sponsorships, affiliate offers, products, services, memberships/community, licensing and UGC. Explain fit and prerequisites. 3) Suggest one small offer or sponsor proposition to validate, without inventing credentials or results. 4) A practical 90-day plan in three 30-day phases. 5) Revenue tracking model with variables and formulas, but do not invent RPM, conversion rates, prices or earnings. 6) Media-kit checklist and honest outreach approach. 7) Disclosure, legal and audience-trust risks. 8) First five actions this week. 9) State that eligibility and feature availability must be checked in YouTube Studio; public data cannot confirm approval, watch hours, Shorts views, revenue or private analytics. Never promise income or imply subscribers alone generate revenue.";
    const ai = await env.AI.run(MODEL, { messages: [
      { role: "system", content: "You are Revenue Planner, a careful creator-business strategist. Be practical, ethical, specific and candid. Never fabricate earnings or guarantee income." },
      { role: "user", content: prompt }
    ], max_tokens: 3500, temperature: 0.25 });
    const plan = extractText(ai).trim();
    if (!plan) return json({ error: "The AI returned an empty revenue plan. Please try again." }, 502);
    return json({
      channel: { id: channel.id, title: channel.snippet?.title || "YouTube channel", url: "https://www.youtube.com/channel/" + channel.id },
      stage, stageLabel: stages[stage], market, marketLabel: market, sampleSize: recentVideos.length,
      publicMetrics: { subscribers: stats.hiddenSubscriberCount ? null : Number(stats.subscriberCount || 0), subscribersHidden: Boolean(stats.hiddenSubscriberCount), averageRecentViews: avgViews, engagementRate },
      recentVideos: recentVideos.slice(0, 10), plan, model: MODEL, generatedAt: new Date().toISOString(),
      methodology: "Based on the public channel profile and up to 15 latest public uploads. Private revenue, watch hours, audience demographics and YouTube Studio eligibility are not accessible."
    });
  } catch (error) { return json({ error: error.message || "Could not generate a revenue plan." }, 502); }
}
export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type, authorization" } });
}