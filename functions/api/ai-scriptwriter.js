const SUPABASE_URL = "https://ctdaqlfqtixvhgddqeus.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_V6URQQ0EEJMP5XTkIh7i3Q_wbe7SP1N";
const MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";

export async function onRequestPost({ request, env }) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });
  if (!env.AI || typeof env.AI.run !== "function") {
    return json({
      error: "AI model binding is not connected yet. In Cloudflare: Workers & Pages → youtube-intelligence-x → Settings → Functions → Workers AI binding. Add a binding named AI, then retry."
    }, 503);
  }

  const authorization = request.headers.get("authorization") || "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in to generate and save an AI script." }, 401);

  try {
    const userResponse = await fetch(SUPABASE_URL + "/auth/v1/user", {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, authorization: "Bearer " + token }
    });
    if (!userResponse.ok) return json({ error: "Your session has expired. Sign in again and retry." }, 401);
  } catch {
    return json({ error: "Could not verify your account session. Please retry." }, 502);
  }

  let body;
  try { body = await request.json(); } catch { return json({ error: "Send a valid JSON request." }, 400); }
  const topic = String(body.topic || "").trim().slice(0, 180);
  const title = String(body.title || "").trim().slice(0, 180);
  const audience = String(body.audience || "general viewers").slice(0, 80);
  const format = String(body.format || "story").slice(0, 40);
  const language = ["English", "Urdu", "Hindi", "Roman Urdu", "Spanish"].includes(body.language) ? body.language : "English";
  const duration = ["5", "8", "12"].includes(String(body.duration)) ? Number(body.duration) : 8;
  if (!topic || !title) return json({ error: "A topic and selected video title are required." }, 400);

  const system = "You are an experienced YouTube scriptwriter. Write original, engaging, production-ready narration. Never invent facts, statistics, quotes, experiments, sources or personal experiences. If factual details are uncertain, insert a clear [VERIFY THIS] note or a [ADD YOUR REAL EXAMPLE] placeholder. Avoid padding, repeated points and generic hype. Include spoken narration, clear section headings, visual/B-roll directions in brackets, smooth transitions, a strong opening hook, pattern interrupts where natural, a satisfying payoff and one relevant call to action. Do not claim the creator personally tested anything unless the brief explicitly says so.";
  const user = [
    "Write a complete YouTube video script.",
    "Topic: " + topic,
    "Video title: " + title,
    "Target audience: " + audience,
    "Format: " + format,
    "Language: " + language + ". Use natural, fluent language. For Roman Urdu, write Urdu/Hindi speech using Latin letters.",
    "Target runtime: about " + duration + " minutes.",
    "Structure: cold open, brief setup, 3 to 5 developed sections with transitions, conclusion and CTA.",
    "Write the actual words the presenter should say, not merely an outline. Add concise [VISUAL: ...] directions throughout. Estimate spoken length realistically for the runtime. Use a useful, conversational tone.",
    "Return only the finished script with readable headings. Do not add a preface or explain your process."
  ].join("\n");

  try {
    const result = await env.AI.run(MODEL, {
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      max_tokens: duration === 12 ? 5000 : duration === 8 ? 3800 : 2600,
      temperature: 0.7
    });
    const script = String(result?.response || result?.result?.response || "").trim();
    if (!script) return json({ error: "The AI model returned an empty script. Please retry." }, 502);
    return json({ script, model: MODEL, language, duration, generatedAt: new Date().toISOString() });
  } catch (error) {
    return json({ error: "AI generation failed: " + (error?.message || "Unknown model error") }, 502);
  }
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: { "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type, authorization" }
  });
}
