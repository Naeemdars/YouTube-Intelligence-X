const SUPABASE_URL = "https://ctdaqlfqtixvhgddqeus.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_V6URQQ0EEJMP5XTkIh7i3Q_wbe7SP1N";
const MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";

function collectText(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(collectText).filter(Boolean).join("\n");
  if (!value || typeof value !== "object") return "";
  for (const key of ["response", "output_text", "text", "content", "generated_text", "output", "result"]) {
    if (value[key] !== undefined) {
      const text = collectText(value[key]);
      if (text) return text;
    }
  }
  if (Array.isArray(value.choices)) return collectText(value.choices);
  if (Array.isArray(value.message?.content)) return collectText(value.message.content);
  for (const [key, nested] of Object.entries(value)) {
    if (["usage", "timings", "metrics"].includes(key)) continue;
    const text = collectText(nested);
    if (text) return text;
  }
  return "";
}

function parseReport(raw) {
  const cleaned = String(raw || "")
    .replace(/\u0000/g, "")
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();
  try {
    const direct = JSON.parse(cleaned);
    if (direct && typeof direct === "object" && !Array.isArray(direct)) return direct;
  } catch {}
  const start = cleaned.indexOf("{");
  if (start < 0) return null;
  let depth = 0, quoted = false, escaped = false;
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') quoted = false;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      try {
        const parsed = JSON.parse(cleaned.slice(start, i + 1));
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
      } catch { return null; }
    }
  }
  return null;
}


function parseTextReport(raw) {
  const text = String(raw || "").replace(/\r/g, "").trim();
  const headings = {
    assessment: ["overall assessment", "assessment"],
    titleFeedback: ["title feedback", "title improvements"],
    descriptionFeedback: ["description feedback", "description improvements"],
    keywordStrategy: ["keyword strategy"],
    recommendedTags: ["recommended tags", "tags"],
    suggestedTitle: ["suggested title", "optimized title"],
    improvedDescription: ["improved description", "rewritten description"],
    priorityActions: ["priority actions", "action plan", "next steps"]
  };
  const lines = text.split("\n");
  const found = {};
  let current = null;
  for (const line of lines) {
    const clean = line.trim().replace(/^#{1,6}\s*/, "").replace(/^\*\*/, "").replace(/\*\*:?$/, "").replace(/:$/, "").trim().toLowerCase();
    let matched = null;
    for (const [key, names] of Object.entries(headings)) {
      if (names.includes(clean)) { matched = key; break; }
    }
    if (matched) { current = matched; found[current] = []; continue; }
    if (current) found[current].push(line.replace(/^\s*[-*•]\s*/, "").trim());
  }
  const value = key => (found[key] || []).join("\n").trim();
  const scoreMatch = text.match(/(?:seo\s*)?(?:score|rating)\s*[:=-]?\s*(\d{1,3})\s*(?:\/\s*100)?/i) ||
    text.match(/\b(\d{1,3})\s*\/\s*100\b/);
  const tagsText = value("recommendedTags");
  const actionsText = value("priorityActions");
  return {
    score: scoreMatch ? Math.min(100, Number(scoreMatch[1])) : 0,
    verdict: (text.match(/verdict\s*[:=-]\s*(.+)/i) || [])[1]?.trim() || "Text report generated",
    assessment: value("assessment") || text.slice(0, 3000),
    titleFeedback: value("titleFeedback"),
    descriptionFeedback: value("descriptionFeedback"),
    keywordStrategy: value("keywordStrategy"),
    recommendedTags: tagsText ? tagsText.split(/[,\n]/).map(x => x.trim()).filter(Boolean).slice(0, 15) : [],
    suggestedTitle: value("suggestedTitle"),
    improvedDescription: value("improvedDescription"),
    priorityActions: actionsText ? actionsText.split("\n").map(x => x.trim()).filter(Boolean).slice(0, 6) : []
  };
}

export async function onRequestPost({ request, env }) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });
  if (!env.AI || typeof env.AI.run !== "function") return json({ error: "Workers AI binding is unavailable. Check the AI binding named AI." }, 503);
  const token = (request.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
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

  const system = "You are a careful YouTube metadata and discoverability consultant. Return a plain-text report using every exact heading requested by the user, each on its own line. Include a numeric SEO score out of 100 and a verdict. Do not promise rankings, views or traffic. Do not claim tags are a major ranking factor. Avoid keyword stuffing and misleading clickbait.";
  const prompt = "Analyze this YouTube metadata. Primary search phrase: " + keyword + "\nTITLE: " + title + "\nDESCRIPTION: " + description + "\nCURRENT TAGS: " + (tags || "Not provided") + "\nScore metadata quality, not predicted algorithm ranking. Check clarity, relevance, natural keyword placement, viewer intent, readability and usefulness. Keep the suggested title accurate and about 60-70 characters where practical. Make the improved description natural and useful. Output this exact report structure, with each heading on a separate line and useful content beneath it:\\nSEO Score: [number]/100\\nVerdict:\\nOverall assessment:\\nTitle feedback:\\nDescription feedback:\\nKeyword strategy:\\nRecommended tags: (8-15 comma-separated tags)\\nSuggested title:\\nImproved description:\\nPriority actions: (3-6 numbered actions)\\nDo not omit any heading.";

  try {
    const result = await env.AI.run(MODEL, {
      messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
      max_tokens: 3000,
      temperature: 0.1,
    });
    const raw = collectText(result);
    let analysis = parseReport(raw) || parseTextReport(raw);
    if (!analysis && raw.trim()) {
      analysis = {
        score: 0,
        verdict: "Text report generated",
        assessment: raw.trim().slice(0, 12000),
        titleFeedback: "", descriptionFeedback: "", keywordStrategy: "",
        recommendedTags: [], suggestedTitle: "", improvedDescription: "", priorityActions: []
      };
    }
    if (!analysis) {
      return json({ error: "The AI returned an empty response. Please try again." }, 502);
    }
    const stringFields = ["verdict", "assessment", "titleFeedback", "descriptionFeedback", "keywordStrategy", "suggestedTitle", "improvedDescription"];
    for (const key of stringFields) analysis[key] = typeof analysis[key] === "string" ? analysis[key] : "";
    analysis.recommendedTags = Array.isArray(analysis.recommendedTags) ? analysis.recommendedTags.map(String).slice(0, 15) : [];
    analysis.priorityActions = Array.isArray(analysis.priorityActions) ? analysis.priorityActions.map(String).slice(0, 6) : [];
    analysis.score = Math.max(0, Math.min(100, Number(analysis.score) || 0));
    if (!analysis.assessment && !analysis.titleFeedback && !analysis.descriptionFeedback) {
      return json({ error: "The AI returned an incomplete report. Please retry." }, 502);
    }
    return json({ analysis, model: MODEL, generatedAt: new Date().toISOString() });
  } catch (error) {
    return json({ error: "AI SEO analysis failed: " + (error?.message || "Unknown model error") }, 502);
  }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type, authorization" } });
}
