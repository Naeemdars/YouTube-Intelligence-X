const SUPABASE_URL = "https://ctdaqlfqtixvhgddqeus.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN0ZGFxbGZxdGl4dmhnZGRxZXVzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgyMDA4NTMsImV4cCI6MjExMzc3Njg1M30.NdP86CwngcQzwGtloZL6na6nMws2EyZL-Wy-m-Bm9L8";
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
  const token = (request.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in to use Retention Analyst." }, 401);
  try {
    const auth = await fetch(SUPABASE_URL + "/auth/v1/user", {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, authorization: "Bearer " + token }
    });
    if (!auth.ok) {
      let detail = {};
      try { detail = await auth.json(); } catch {}
      const code = String(detail.code || detail.error_code || "").slice(0, 80);
      const message = String(detail.msg || detail.message || detail.error_description || "").slice(0, 180);
      return json({
        error: "Supabase session verification failed.",
        diagnostic: { httpStatus: auth.status, code: code || null, message: message || null }
      }, auth.status === 401 ? 401 : 502);
    }
  } catch {
    return json({ error: "Could not verify your account session." }, 502);
  }

  let body;
  try { body = await request.json(); } catch { return json({ error: "Send valid JSON." }, 400); }
  const title = String(body.title || "").trim().slice(0, 160);
  const script = String(body.script || "").trim().slice(0, 14000);
  const audience = String(body.audience || "").trim().slice(0, 120);
  const format = String(body.format || "General").trim().slice(0, 80);
  const duration = Math.min(60, Math.max(1, Number(body.duration) || 8));
  const retentionNotes = String(body.retentionNotes || "").trim().slice(0, 3000);
  if (script.length < 250) return json({ error: "Paste at least 250 characters of your script or transcript for a useful audit." }, 400);

  const system = "You are an experienced YouTube audience-retention editor. Give specific, evidence-based editorial feedback on the supplied script or transcript. Do not claim to know actual audience retention, average view duration, retention curves, drop-off timestamps, or viewer behavior unless the user explicitly supplied those analytics. Clearly distinguish script-based predictions from supplied analytics observations. Do not fabricate timestamps, quotes, scenes, or metrics. Be constructive but candid. Prioritize changes with the highest likely impact. Return a readable plain-text report with clear headings and concise bullets.";
  const prompt = "Audit this YouTube video for retention.\nVIDEO TITLE: " + (title || "Not supplied") +
    "\nFORMAT: " + format + "\nTARGET AUDIENCE: " + (audience || "Not supplied") +
    "\nTARGET LENGTH: " + duration + " minutes\nOWNER-SUPPLIED RETENTION ANALYTICS (if any): " +
    (retentionNotes || "Not supplied") + "\nSCRIPT / TRANSCRIPT:\n" + script +
    "\n\nReturn these exact sections: 1) Overall retention diagnosis, 2) Opening 30-second audit, 3) Strong moments to preserve, 4) Likely drop-off risks (identify script passages or quote short phrases, do not invent timestamps), 5) Curiosity loops and payoff gaps, 6) Pacing and structure, 7) Specific rewrite of the opening (keep the video's actual topic), 8) Recommended edits in priority order (5 actions), 9) Suggested beat-by-beat outline. If owner-supplied analytics are absent, state clearly that this is a script-based retention audit, not a measurement of actual viewer retention. If analytics are supplied, discuss only the observations actually provided and relate them cautiously to the script.";
  try {
    const result = await env.AI.run(MODEL, {
      messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
      max_tokens: 3200,
      temperature: 0.2
    });
    const analysis = extractText(result).trim();
    if (!analysis) return json({ error: "The AI returned an empty report. Please try again." }, 502);
    return json({
      analysis, model: MODEL, generatedAt: new Date().toISOString(),
      method: retentionNotes ? "Script review with user-supplied analytics notes" : "Script-based editorial audit",
      analyticsProvided: Boolean(retentionNotes)
    });
  } catch (error) {
    return json({ error: "Retention analysis failed: " + (error?.message || "Unknown model error") }, 502);
  }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type, authorization" } });
}
