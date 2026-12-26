const SUPABASE_URL = "https://ctdaqlfqtixvhgddqeus.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_V6URQQ0EEJMP5XTkIh7i3Q_wbe7SP1N";
const MODEL = "@cf/meta/llama-3.1-8b-instruct";

export async function onRequestPost({ request, env }) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });
  if (!env.AI || typeof env.AI.run !== "function") return json({ error: "Workers AI binding is unavailable. Check the AI binding named AI." }, 503);
  const token = (request.headers.get("authorization") || "").match(/^Bearer\\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in to use the AI SEO Analyzer." }, 401);
  try {
    const auth = await fetch(SUPABASE_URL + "/auth/v1/user", { headers: { apikey: SUPABASE_PUBLISHABLE_KEY, authorization: "Bearer " + token } });
    if (!auth.ok) return json({ error: "Your session has expired. Sign in again." }, 401);
  } catch { return json({ error: "Could not verify your account session." }, 502); }
  let body;
  try { body = await request.json(); } catch { return json({ error: "Send valid JSON." }, 400); }
  const title = String(body.title || "").trim().slice(0, 120);
  const description = String(body.description || "").trim().slice(0, 5000);
  const tags = String(body.tags || "").trim().slice(0, 1000);
  const keyword = String(body.keyword || "").trim().slice(0, 100);
  if (!title || !description || !keyword) return json({ error: "Title, description and primary keyword are required." }, 400);
  const system = "You are a careful YouTube metadata and discoverability consultant. Give realistic, evidence-aware editorial feedback. Do not promise rankings, views or traffic. Do not claim tags are a major ranking factor. Avoid keyword stuffing, misleading clickbait and repetitive keywords. Return valid JSON only, with keys score (integer 0-100), verdict, assessment, titleFeedback, descriptionFeedback, keywordStrategy, recommendedTags (array of 8-15 concise tags), suggestedTitle, improvedDescription, priorityActions (array of 3-6 actions).";
  const prompt = "Analyze this YouTube metadata. Primary search phrase: " + keyword + "\\nTITLE: " + title + "\\nDESCRIPTION: " + description + "\\nCURRENT TAGS: " + (tags || "Not provided") + "\\nScore the metadata quality, not a predicted algorithm ranking. Check clarity, relevance, natural keyword placement, viewer intent, readability, description usefulness and consistency. Keep suggested title accurate and within about 60-70 characters where practical. Make the improved description natural, useful and not stuffed with keywords. Return only the JSON object.";
  try {
    const result = await env.AI.run(MODEL, { messages: [{ role: "system", content: system }, { role: "user", content: prompt }], max_tokens: 1800, temperature: 0.3 });
    const raw = String(result?.response || result?.result?.response || "").trim().replace(/^\`\`\`(?:json)?/i, "").replace(/\`\`\`$/i, "").trim();
    let analysis;
    try { analysis = JSON.parse(raw); } catch { return json({ error: "The AI returned an unreadable report. Please retry." }, 502); }
    analysis.score = Math.max(0, Math.min(100, Number(analysis.score) || 0));
    return json({ analysis, model: MODEL, generatedAt: new Date().toISOString() });
  } catch (error) { return json({ error: "AI SEO analysis failed: " + (error?.message || "Unknown model error") }, 502); }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type, authorization" } });
}
