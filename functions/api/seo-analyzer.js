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
  const text = String(raw || "").replace(/\r/g, "").replace(/\u0000/g, "").trim();
  const keys = {
    "seo score": "score",
    "verdict": "verdict",
    "overall assessment": "assessment",
    "assessment": "assessment",
    "title feedback": "titleFeedback",
    "title improvements": "titleFeedback",
    "description feedback": "descriptionFeedback",
    "description improvements": "descriptionFeedback",
    "keyword strategy": "keywordStrategy",
    "recommended tags": "recommendedTags",
    "suggested title": "suggestedTitle",
    "optimized title": "suggestedTitle",
    "improved description": "improvedDescription",
    "rewritten description": "improvedDescription",
    "priority actions": "priorityActions",
    "action plan": "priorityActions",
    "next steps": "priorityActions"
  };
  const headingPattern = /(?:^|[\n]|\s)(?:#{1,6}\s*)?(?:\*\*)?(SEO\s+Score|Verdict|Overall\s+assessment|Assessment|Title\s+feedback|Title\s+improvements|Description\s+feedback|Description\s+improvements|Keyword\s+strategy|Recommended\s+tags|Suggested\s+title|Optimized\s+title|Improved\s+description|Rewritten\s+description|Priority\s+actions|Action\s+plan|Next\s+steps)(?:\*\*)?\s*[:=-]\s*/gi;
  const matches = [];
  let match;
  while ((match = headingPattern.exec(text)) !== null) {
    const label = match[1].toLowerCase().replace(/\s+/g, " ");
    matches.push({ key: keys[label], start: match.index, contentStart: headingPattern.lastIndex });
  }

  const sections = {};
  for (let i = 0; i < matches.length; i++) {
    const item = matches[i];
    const end = i + 1 < matches.length ? matches[i + 1].start : text.length;
    const content = text.slice(item.contentStart, end)
      .replace(/^\s*\([^)]*\)\s*/, "")
      .replace(/\s+/g, " ")
      .replace(/\*\*/g, "")
      .trim();
    if (content && !sections[item.key]) sections[item.key] = content;
  }

  const clean = value => String(value || "").replace(/^\s*[-*•]+\s*/, "").replace(/\s+/g, " ").trim();
  const scoreText = sections.score || "";
  const scoreMatch = scoreText.match(/(\d{1,3})\s*(?:\/\s*100)?/) ||
    text.match(/\b(\d{1,3})\s*\/\s*100\b/);
  const tags = String(sections.recommendedTags || "")
    .split(/[,;\n]/).map(clean).filter(Boolean).slice(0, 15);
  const actions = String(sections.priorityActions || "")
    .split(/(?=\b\d+[.)]\s*)|[;•]/)
    .map(clean).filter(Boolean).map(x => x.replace(/^\d+[.)]\s*/, "")).slice(0, 6);
  const parsedAny = matches.length > 0;

  return {
    score: scoreMatch ? Math.min(100, Number(scoreMatch[1])) : 0,
    verdict: clean(sections.verdict) || "Text report generated",
    assessment: clean(sections.assessment) || (!parsedAny ? text.slice(0, 3000) : ""),
    titleFeedback: clean(sections.titleFeedback),
    descriptionFeedback: clean(sections.descriptionFeedback),
    keywordStrategy: clean(sections.keywordStrategy),
    recommendedTags: tags,
    suggestedTitle: clean(sections.suggestedTitle),
    improvedDescription: clean(sections.improvedDescription),
    priorityActions: actions
  };
}

function normalizeKeywordTokens(value) {
  const stop = new Set(["a", "an", "and", "are", "for", "from", "how", "in", "of", "on", "the", "to", "with", "your"]);
  const aliases = { software: "tool", tools: "tool", editor: "tool", editors: "tool", editing: "edit", videos: "video", apps: "app" };
  return String(value || "").toLowerCase().normalize("NFKD")
    .replace(/[\\u0300-\\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim().split(/\\s+/)
    .map(token => aliases[token] || (token.endsWith("s") && token.length > 4 ? token.slice(0, -1) : token))
    .filter(token => token && !stop.has(token));
}

function assessKeywordRelevance(keyword, title, description) {
  const keywordTokens = [...new Set(normalizeKeywordTokens(keyword))];
  const contentTokens = new Set(normalizeKeywordTokens(title + " " + description));
  if (!keywordTokens.length) return { status: "unclear", coverage: 0 };
  const matched = keywordTokens.filter(token => contentTokens.has(token)).length;
  const coverage = Math.round((matched / keywordTokens.length) * 100);
  return {
    status: coverage >= 60 ? "relevant" : coverage >= 30 ? "partial" : "mismatch",
    coverage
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

  const system = "You are a careful YouTube metadata and discoverability consultant. The video TITLE and DESCRIPTION are the source of truth for what the video is actually about; CURRENT TAGS provide supporting context. The PRIMARY SEARCH PHRASE is only a target keyword to evaluate, NOT an instruction to change the video topic. First determine the actual video topic from the title and description, then assess whether the primary phrase genuinely matches that topic and viewer intent. CRITICAL: If the primary phrase is unrelated or materially mismatched, explicitly flag the mismatch and lower the SEO score for keyword alignment, BUT NEVER rewrite the title, description, or tags to target that unrelated phrase. In a mismatch case, every suggested title, improved description, and recommended tag must remain faithful to the actual video topic. Do not invent a different video, product, audience, or subject. In Keyword strategy, explain that the supplied phrase is mismatched and recommend a more suitable primary phrase based on the existing title and description. Do not insert the unrelated phrase merely to satisfy keyword placement. If the phrase is relevant, optimize naturally around it without stuffing. Score consistently with this fixed 100-point rubric: topic and viewer-intent accuracy 25 points; primary-keyword relevance 20; title clarity and accuracy 15; description usefulness and accuracy 15; metadata readability and natural wording 10; tag relevance 5; overall search-intent fit 10. Award points per category, then add them for the final score. Do not give points for merely repeating keywords. A mismatched primary phrase should mainly reduce primary-keyword relevance and search-intent fit; do not double-penalize the same mismatch across unrelated categories when the title and description accurately describe the video. Use the same standards on every analysis. Return a plain-text report using every exact heading requested by the user, each on its own line. Include a numeric SEO score out of 100 and a verdict. Do not promise rankings, views or traffic. Do not claim tags are a major ranking factor. Avoid keyword stuffing and misleading clickbait.";
  const prompt = "Analyze this YouTube metadata. Primary search phrase: " + keyword + "\\nTITLE: " + title + "\\nDESCRIPTION: " + description + "\\nCURRENT TAGS: " + (tags || "Not provided") + "\\nMANDATORY WORKFLOW: (1) Identify the actual video topic using TITLE and DESCRIPTION. (2) Decide whether the primary search phrase matches that topic and likely viewer intent. (3) Optimize metadata only for the actual video topic. The primary phrase must never override or redefine the video topic. If it is unrelated, clearly label it as a keyword-topic mismatch. In that case, do not add the supplied phrase to the title, description, or tags; do not suggest a new video about that phrase; and do not fabricate content about it. Instead, keep all recommendations about the actual video topic and recommend a relevant replacement primary keyword in Keyword strategy. Score the mismatch under keyword alignment, while acknowledging when the existing metadata itself accurately describes the video. If the phrase is relevant, optimize around it naturally. Score metadata quality, not predicted algorithm ranking. Check clarity, relevance, natural keyword placement, viewer intent, readability and usefulness. Evaluate the current title by its actual clarity, accuracy, readability and usefulness, not by character count alone. Count title characters including spaces and punctuation when discussing length. Treat 60-70 characters as a flexible guideline, not a target: do not recommend shortening or expanding a title that already communicates the topic clearly, and never add filler just to reach a range. Suggest a title change only when it solves a specific weakness. In Priority actions, include only changes that are genuinely needed; do not tell the user to update a title, description or tags when your own feedback says that item is already good. If no material change is needed for an item, say to keep it as-is. Make the improved description natural and useful. Output this exact report structure, with each heading on a separate line and useful content beneath it:\\nSEO Score: [number]/100\\nVerdict:\\nOverall assessment:\\nTitle feedback:\\nDescription feedback:\\nKeyword strategy:\\nRecommended tags: (8-15 comma-separated tags)\\nSuggested title:\\nImproved description:\\nPriority actions: (3-6 numbered actions)\\nDo not omit any heading.";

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

    // Deterministic checks override contradictory model commentary.
    const keywordCheck = assessKeywordRelevance(keyword, title, description);
    const titleCharacterCount = [...title].length;
    if (keywordCheck.status === "relevant") {
      const mismatchPattern = /\\b(mismatch|does not match|unrelated|not match|not closely)\\b/i;
      if (mismatchPattern.test(analysis.verdict)) analysis.verdict = "Good metadata quality; primary keyword is relevant";
      if (mismatchPattern.test(analysis.assessment)) {
        analysis.assessment = "The primary search phrase is relevant to the video topic based on the title and description. " + analysis.assessment.replace(/However,?[^.]*?(?:mismatch|does not match|unrelated)[^.]*\\.?/ig, "").trim();
      }
      if (mismatchPattern.test(analysis.keywordStrategy)) {
        analysis.keywordStrategy = "The primary search phrase is relevant to the actual video topic. It shares " + keywordCheck.coverage + "% of its meaningful terms with the title and description. Keep it, and use close variations naturally where useful.";
        analysis.score = Math.min(100, analysis.score + 5);
      }
    } else if (keywordCheck.status === "mismatch") {
      analysis.keywordStrategy = "The primary search phrase appears unrelated to the actual video topic (only " + keywordCheck.coverage + "% meaningful-term overlap). Replace it with a phrase drawn from the title and description. Do not rewrite accurate metadata to target the unrelated phrase.";
      analysis.score = Math.max(0, analysis.score - 5);
    } else if (keywordCheck.status === "partial") {
      analysis.keywordStrategy = "The primary search phrase has partial relevance (" + keywordCheck.coverage + "% meaningful-term overlap). Consider a closer phrase based on the title and description, but keep all metadata faithful to the actual video.";
    }

    const countNote = "Actual title length: " + titleCharacterCount + " characters (including spaces and punctuation). The 60–70 character range is only a flexible guideline, not a pass/fail rule.";
    if (!/actual title length:/i.test(analysis.titleFeedback)) {
      analysis.titleFeedback = (analysis.titleFeedback ? analysis.titleFeedback + " " : "") + countNote;
    }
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
