/* ==========================================================
   ASTERICK — INTENT STORE + SMALL-BATCH SEMANTIC RANKER
   ========================================================== */
"use strict";

const TEXT_INPUTS = [{ type: "text", languages: ["en"] }];
const TEXT_OUTPUTS = [{ type: "text", languages: ["en"] }];
const INTENT_SCHEMA = {
  type: "object",
  properties: {
    intent: { type: "string", enum: ["current_page_find", "page_question", "website_search", "product_search", "news_search", "document_search"] },
    category: { type: "string" },
    brand: { type: "string" },
    color: { type: "string" },
    documentType: { type: "string" },
    dateRange: { type: "string" },
    site: { type: "string" },
    constraints: {
      type: "object",
      properties: {
        minPrice: { type: "number" },
        maxPrice: { type: "number" },
        currency: { type: "string", enum: ["INR", "USD", "EUR", "GBP", "unknown"] }
      },
      required: ["minPrice", "maxPrice", "currency"]
    }
  },
  required: ["intent", "category", "brand", "color", "documentType", "dateRange", "site", "constraints"]
};
let textSessionPromise = null;
let textSessionLastUsed = 0;
let textSessionPromptCount = 0;
let sessionCleanupTimer = null;

function parseIntentDeterministically(task) {
  const text = String(task || "").trim();
  const lower = text.toLowerCase();
  const documentType = (lower.match(/\b(question papers?|past papers?|pdfs?|documents?|forms?|reports?|manuals?)\b/i) || [])[0] || "";
  const news = /\b(news|latest|breaking|headlines?|articles?|stories|reports?|what happened|who is)\b/i.test(lower);
  const documentSearch = Boolean(documentType) || /\b(sppu|university|exam papers?)\b/i.test(lower);
  const product = /\b(shoes?|sneakers?|footwear|running shoes?|phones?|smartphones?|laptops?|headphones?|products?|buy|price|under\s*[\u20b9$\d])/i.test(lower);
  const asksQuestion = /\?|\b(is this|does this|what is|where is|how much|eligibility|criteria|on this page|this page|current page)\b/i.test(lower);
  const explicitSearch = /\b(search|find|look for|show me)\b/i.test(lower);
  const siteMatch = lower.match(/\b(?:on|from|at)\s+(amazon|flipkart|walmart|ebay|google|youtube|reddit|wikipedia|\w+\.com)\b/i);
  const price = lower.match(/\b(under|below|less than|no more than|maximum|max|up to|within|over|above|at least|minimum|min)\s*(?:[\u20b9$]|rs\.?\s*|inr\s*|usd\s*)?([\d,]+(?:\.\d+)?)/i);
  const number = price ? Number(price[2].replace(/,/g, "")) : null;
  let currency = "unknown";
  if (/[\u20b9]|\b(?:rs\.?|inr)\b/i.test(lower)) currency = "INR";
  else if (lower.includes("$" ) || /\busd\b/i.test(lower)) currency = "USD";
  else if (lower.includes("€") || /\beur\b/i.test(lower)) currency = "EUR";
  else if (lower.includes("£") || /\bgbp\b/i.test(lower)) currency = "GBP";
  if (/\u20ac|\beur\b/i.test(lower)) currency = "EUR";
  if (/\u00a3|\bgbp\b/i.test(lower)) currency = "GBP";
  const colors = "black|white|red|blue|green|brown|grey|gray|pink|yellow|orange|purple";
  const colorMatch = lower.match(new RegExp(`\\b(${colors})\\b`, "i"));
  const brandMatch = lower.match(/\b(nike|adidas|puma|reebok|asics|new balance|samsung|apple|sony|lenovo|hp|dell)\b/i);
  const yearRange = lower.match(/\b(?:between\s+)?(19\d{2}|20\d{2})(?:\s*(?:-|to|through)\s*(19\d{2}|20\d{2}))?\b/);
  let intent = "current_page_find";
  if (asksQuestion && !explicitSearch) intent = "page_question";
  else if (product) intent = "product_search";
  else if (documentSearch) intent = "document_search";
  else if (news) intent = "news_search";
  else if (explicitSearch && !/\b(this page|on this page|here)\b/i.test(lower)) intent = "website_search";
  let maxPrice = null;
  let minPrice = null;
  if (number !== null && Number.isFinite(number) && number > 0) {
    if (/\b(over|above|at least|minimum|min)\b/i.test(price[1])) minPrice = number;
    else maxPrice = number;
  }
  return {
    intent,
    category: cleanIntentText(text.replace(/^(please\s+)?(find|search for|show me|look for)\s+/i, "").replace(price?.[0] || "", "").replace(siteMatch?.[0] || "", "").replace(colorMatch?.[0] || "", "").replace(brandMatch?.[0] || "", "").replace(documentType, "")),
    brand: brandMatch?.[0] || "",
    color: colorMatch?.[0] || "",
    documentType,
    dateRange: yearRange ? (yearRange[2] ? `${yearRange[1]}-${yearRange[2]}` : yearRange[1]) : "",
    site: siteMatch?.[1] || "",
    constraints: { minPrice, maxPrice, currency }
  };
}

function cleanIntentText(value) {
  return String(value || "").replace(/[?.!,;]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
}

function validateIntent(raw, task) {
  const fallback = parseIntentDeterministically(task);
  const allowed = new Set(["current_page_find", "page_question", "website_search", "product_search", "news_search", "document_search"]);
  if (!raw || !allowed.has(raw.intent)) return fallback;
  return {
    intent: fallback.intent === "current_page_find" ? raw.intent : fallback.intent,
    category: cleanIntentText(raw.category) || fallback.category,
    brand: cleanIntentText(raw.brand) || fallback.brand,
    color: cleanIntentText(raw.color) || fallback.color,
    documentType: cleanIntentText(raw.documentType) || fallback.documentType,
    dateRange: cleanIntentText(raw.dateRange) || fallback.dateRange,
    site: fallback.site || "",
    constraints: {
      /* Numeric comparisons and currency come only from deterministic parsing. */
      minPrice: fallback.constraints.minPrice,
      maxPrice: fallback.constraints.maxPrice,
      currency: fallback.constraints.currency
    }
  };
}

async function getTextSession() {
  if (typeof LanguageModel === "undefined" || typeof LanguageModel.create !== "function") throw new Error("Chrome's LanguageModel API is unavailable in the extension service worker.");
  if (!textSessionPromise) {
    textSessionPromise = LanguageModel.create({
      expectedInputs: TEXT_INPUTS,
      expectedOutputs: TEXT_OUTPUTS,
      initialPrompts: [{ role: "system", content: "You are Asterick's conservative, evidence-based webpage retrieval and intent parsing engine. Follow the requested output schema and use only supplied evidence." }],
      topK: 1,
      temperature: 0.1
    }).catch(error => { textSessionPromise = null; textSessionPromptCount = 0; throw error; });
  }
  const session = await textSessionPromise;
  textSessionLastUsed = Date.now();
  if (sessionCleanupTimer) clearTimeout(sessionCleanupTimer);
  sessionCleanupTimer = setTimeout(() => {
    if (Date.now() - textSessionLastUsed < 10 * 60 * 1000 || !textSessionPromise) return;
    Promise.resolve(textSessionPromise).then(value => value.destroy()).catch(() => {}).finally(() => { textSessionPromise = null; });
  }, 10 * 60 * 1000);
  return session;
}

async function noteTextPrompt(session) {
  textSessionPromptCount++;
  textSessionLastUsed = Date.now();
  if (textSessionPromptCount < 4) return;
  try { await session.destroy(); }
  finally {
    if (textSessionPromise) textSessionPromise = null;
    textSessionPromptCount = 0;
  }
}

async function getAIStatus() {
  if (typeof LanguageModel === "undefined" || typeof LanguageModel.availability !== "function") {
    return { success: false, text: "unsupported", image: "unsupported", message: "LanguageModel is not exposed in this Chrome extension context." };
  }
  try {
    const [text, image] = await Promise.all([
      LanguageModel.availability({ expectedInputs: TEXT_INPUTS, expectedOutputs: TEXT_OUTPUTS }),
      LanguageModel.availability({ expectedInputs: IMAGE_INPUTS, expectedOutputs: TEXT_OUTPUTS })
    ]);
    return { success: true, text, image, message: "Availability checked for text and image input separately." };
  } catch (error) {
    return { success: false, text: "error", image: "error", error: safeError(error) };
  }
}

const RANK_SCHEMA = {
  type: "object",
  properties: {
    pageType: { type: "string" },
    results: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          relevance: { type: "number" },
          isMatch: { type: "boolean" },
          evidence: { type: "string" },
          reason: { type: "string" }
        },
        required: ["id", "relevance", "isMatch", "evidence", "reason"]
      }
    }
  },
  required: ["pageType", "results"]
};

const INTENT_PREFIX = "asterickActiveIntent_";

function safeError(error) {
  return {
    name: error?.name || "Error",
    message: error?.message || String(error),
    requested: error?.requested ?? null,
    contextWindow: error?.contextWindow ?? null
  };
}

function clamp(value) {
  const num = Number(value);
  return Number.isFinite(num) ? Math.max(0, Math.min(100, num)) : 0;
}

function intentKey(tabId) {
  return INTENT_PREFIX + String(tabId);
}

async function getIntent(tabId) {
  if (!Number.isInteger(tabId)) return null;
  const key = intentKey(tabId);
  const stored = await chrome.storage.session.get(key);
  return stored[key] || null;
}

async function setIntent(tabId, intent) {
  if (!Number.isInteger(tabId)) throw new Error("Invalid tab ID for active intent.");
  const key = intentKey(tabId);
  await chrome.storage.session.set({ [key]: intent });
}

async function updateIntent(tabId, patch) {
  const current = await getIntent(tabId);
  if (!current) return null;
  const updated = { ...current, ...patch, updatedAt: Date.now() };
  await setIntent(tabId, updated);
  return updated;
}

function normalizeCandidate(candidate) {
  return {
    id: String(candidate?.id || "").slice(0, 80),
    type: String(candidate?.type || "content").slice(0, 30),
    text: String(candidate?.text || "").replace(/\s+/g, " ").slice(0, 180),
    context: String(candidate?.context || "").replace(/\s+/g, " ").slice(0, 80),
    href: String(candidate?.href || "").slice(0, 160),
    alt: String(candidate?.alt || "").slice(0, 80),
    priceText: String(candidate?.priceText || "").slice(0, 60),
    localScore: clamp(candidate?.localScore),
    hasBudgetMatch: candidate?.hasBudgetMatch !== false
  };
}

function createShortPrompt(task, page, candidates, intent = null) {
  const shortPage = {
    title: String(page?.title || "").slice(0, 100),
    hostname: String(page?.hostname || "").slice(0, 80)
  };
  const shortCandidates = candidates.map(normalizeCandidate);

  return `Task: ${String(task || "Find the most useful content").slice(0, 180)}\n` +
    `Structured intent: ${JSON.stringify(intent || {})}\n` +
    `Page: ${JSON.stringify(shortPage)}\n` +
    `Candidates: ${JSON.stringify(shortCandidates)}\n\n` +
    `Rank each candidate for the user's task. This is retrieval, not general summarization. ` +
    `Only score high when the candidate itself or its context meaningfully matches the task. ` +
    `Respect constraints such as year, document type, product category and maximum price. ` +
    `Use only supplied IDs. Return at most 4 results. ` +
    `For text evidence, return a short exact substring from that candidate's text. ` +
    `If a candidate is not relevant, set isMatch=false and relevance below 35. ` +
    `Do not invent links or factual claims.`;
}

async function rankBatchWithModel(task, page, candidates, intent = null) {
  if (typeof LanguageModel === "undefined" || typeof LanguageModel.create !== "function") {
    throw new Error("Chrome's LanguageModel API is not available in the extension service worker.");
  }

  const availabilityOptions = {
    expectedInputs: TEXT_INPUTS,
    expectedOutputs: TEXT_OUTPUTS
  };
  const state = await LanguageModel.availability(availabilityOptions);

  if (state !== "available") {
    throw new Error(`Chrome's built-in AI model is not ready (availability: ${state}).`);
  }

  const session = await getTextSession();
  try {
    const raw = await session.prompt(
      createShortPrompt(task, page, candidates, intent),
      {
        responseConstraint: RANK_SCHEMA,
        omitResponseConstraintInput: true
      }
    );
    await noteTextPrompt(session);

    const parsed = JSON.parse(raw);
    const permitted = new Map(candidates.map(item => [item.id, item]));
    const results = (Array.isArray(parsed.results) ? parsed.results : [])
      .filter(item => item && permitted.has(item.id))
      .map(item => {
        const candidate = permitted.get(item.id);
        let evidence = String(item.evidence || "").trim().slice(0, 90);
        if (evidence && !String(candidate.text || "").toLowerCase().includes(evidence.toLowerCase())) {
          evidence = "";
        }
        return {
          id: item.id,
          relevance: clamp(item.relevance),
          isMatch: Boolean(item.isMatch),
          evidence,
          reason: String(item.reason || "").slice(0, 180),
          usedAI: true,
          localScore: clamp(candidate.localScore)
        };
      });

    /* Ensure one omitted JSON row can't silently discard a potentially useful candidate. */
    const returnedIds = new Set(results.map(item => item.id));
    const missing = candidates.filter(candidate => !returnedIds.has(candidate.id));
    const fallbackRows = keywordFallback(task, missing);

    return {
      success: true,
      usedAI: true,
      pageType: String(parsed.pageType || "unknown"),
      results: [...results, ...fallbackRows]
    };
  } finally { textSessionLastUsed = Date.now(); }
}

async function interpretIntent(task) {
  const fallback = parseIntentDeterministically(task);
  try {
    if (typeof LanguageModel === "undefined" || typeof LanguageModel.availability !== "function") return { intent: fallback, usedAI: false, reason: "LanguageModel unavailable; deterministic intent parsing used." };
    const availability = await LanguageModel.availability({ expectedInputs: TEXT_INPUTS, expectedOutputs: TEXT_OUTPUTS });
    if (availability !== "available") return { intent: fallback, usedAI: false, reason: `Gemini Nano ${availability}; deterministic intent parsing used.` };
    const session = await getTextSession();
    const raw = await session.prompt(`Classify the user objective and extract its explicit entities. Never invent a price, currency, brand, category, date, or site. Use empty strings for unknown text fields and 0 for missing numeric constraints. Objective: ${String(task || "").slice(0, 400)}`, { responseConstraint: INTENT_SCHEMA, omitResponseConstraintInput: true });
    await noteTextPrompt(session);
    const parsed = JSON.parse(raw);
    textSessionLastUsed = Date.now();
    return { intent: validateIntent(parsed, task), usedAI: true, reason: "Gemini Nano returned a validated structured intent." };
  } catch (error) {
    console.warn("Asterick intent interpretation failed; using deterministic parsing:", safeError(error));
    return { intent: fallback, usedAI: false, reason: `${error?.name || "Error"}: ${error?.message || String(error)}` };
  }
}

function keywordFallback(task, candidates) {
  const stopWords = new Set([
    "find", "show", "take", "go", "navigate", "open", "focus", "the", "and", "for", "with", "from", "this", "that", "please", "what", "are", "you", "want", "need", "where", "how", "can", "get", "about", "to", "of", "in", "on", "a", "an", "is", "under", "below", "less", "than", "within", "up", "maximum", "max"
  ]);
  const tokens = String(task || "").toLowerCase().match(/[a-z0-9]+/g) || [];
  const terms = [...new Set(tokens.filter(token => token.length > 1 && !stopWords.has(token)))];

  return candidates.map(candidate => {
    const normalized = normalizeCandidate(candidate);
    const haystack = `${normalized.text} ${normalized.context} ${normalized.href} ${normalized.alt}`.toLowerCase();
    let matched = 0;
    for (const term of terms) {
      const singular = term.length > 4 && term.endsWith("s") ? term.slice(0, -1) : term;
      if (haystack.includes(term) || (singular !== term && haystack.includes(singular))) matched++;
    }
    const coverage = terms.length ? matched / terms.length : 0;
    const score = Math.round(coverage * 80 + Math.min(20, normalized.localScore * 0.2));
    return {
      id: normalized.id,
      relevance: Math.min(100, score),
      isMatch: coverage >= 0.5 && normalized.hasBudgetMatch,
      evidence: normalized.text.slice(0, 70),
      reason: "Keyword-based fallback; Gemini Nano did not rank this candidate.",
      usedAI: false
    };
  });
}

async function rankCandidates(task, page, candidates, intent = null, depth = 0) {
  const small = (Array.isArray(candidates) ? candidates : []).slice(0, 4);
  if (!small.length) return { success: true, usedAI: false, results: [] };

  try {
    return await rankBatchWithModel(task, page, small, intent);
  } catch (error) {
    const err = safeError(error);
    console.warn("Asterick rank batch failed:", err);

    const isQuota = err.name === "QuotaExceededError" || /context window|quota exceeded/i.test(err.message);
    if (isQuota && small.length > 1 && depth < 4) {
      const midpoint = Math.ceil(small.length / 2);
      const left = await rankCandidates(task, page, small.slice(0, midpoint), intent, depth + 1);
      const right = await rankCandidates(task, page, small.slice(midpoint), intent, depth + 1);
      return {
        success: Boolean(left.success || right.success),
        usedAI: Boolean(left.usedAI || right.usedAI),
        results: [...(left.results || []), ...(right.results || [])],
        warnings: ["A model request exceeded context capacity and was split into smaller batches.", ...(left.warnings || []), ...(right.warnings || [])],
        error: left.error || right.error || null
      };
    }

    return {
      success: false,
      usedAI: false,
      error: err,
      results: keywordFallback(task, small),
      warnings: ["AI ranking failed for this batch; local keyword matching was used."]
    };
  }
}



const IMAGE_INPUTS = [
  { type: "text", languages: ["en"] },
  { type: "image" }
];

const IMAGE_SCHEMA = {
  type: "object",
  properties: {
    isMatch: { type: "boolean" },
    relevance: { type: "number" },
    evidence: { type: "string" },
    reason: { type: "string" }
  },
  required: ["isMatch", "relevance", "evidence", "reason"]
};

async function fetchAndShrinkImage(imageUrl) {
  if (!/^https?:\/\//i.test(String(imageUrl || ""))) {
    throw new Error("The image URL is not an HTTP(S) URL.");
  }

  const response = await fetch(imageUrl, {
    credentials: "omit",
    redirect: "follow",
    cache: "force-cache"
  });

  if (!response.ok) throw new Error(`Image fetch failed with HTTP ${response.status}.`);
  const original = await response.blob();
  if (!original.type.startsWith("image/")) throw new Error("The resource is not an image.");
  if (original.size > 8 * 1024 * 1024) throw new Error("The image is too large to analyze safely.");

  if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas !== "function") {
    if (original.size <= 400 * 1024) return original;
    throw new Error("Image compression is unavailable in this browser context.");
  }

  let bitmap;
  try {
    bitmap = await createImageBitmap(original);
    const maxDimension = 512;
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create an image analysis canvas.");
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.48 });
    if (blob.size > 450 * 1024) throw new Error("The compressed image is still too large.");
    return blob;
  } finally {
    try { bitmap?.close(); } catch {}
  }
}

async function analyzeImageForIntent(task, page, candidate) {
  const options = { expectedInputs: IMAGE_INPUTS, expectedOutputs: TEXT_OUTPUTS };
  if (typeof LanguageModel === "undefined" || typeof LanguageModel.create !== "function") {
    throw new Error("Chrome's built-in LanguageModel API is unavailable in the extension worker.");
  }

  const availability = await LanguageModel.availability(options);
  if (availability !== "available") {
    throw new Error(`Gemini Nano image input is not available (availability: ${availability}).`);
  }

  const imageBlob = await fetchAndShrinkImage(candidate.imageUrl);
  const session = await LanguageModel.create({
    ...options,
    initialPrompts: [{
      role: "system",
      content: "You are Asterick's visual retrieval engine. Inspect the supplied image itself. Determine if it contains information matching the user's objective. Do not guess text that is not visible. Return a conservative relevance score from 0 to 100 and exact visible words when legible."
    }],
    topK: 1,
    temperature: 0.1
  });

  try {
    const prompt = `User objective: ${String(task || "").slice(0, 180)}\n` +
      `Page: ${JSON.stringify({ title: String(page?.title || "").slice(0, 90), hostname: String(page?.hostname || "").slice(0, 80) })}\n` +
      `Candidate type: ${String(candidate.type || "visual region")}\n` +
      `Accessible text/alt/context: ${String(candidate.text || "").slice(0, 120)} | ${String(candidate.context || "").slice(0, 80)}\n` +
      "Does this image itself contain or depict the requested objective? Return isMatch=false and relevance below 35 if unrelated. If text is visible inside the image, quote only a short exact phrase. Do not infer news facts from an image alone.";

    const raw = await session.prompt([
      {
        role: "user",
        content: [
          { type: "text", value: prompt },
          { type: "image", value: imageBlob }
        ]
      }
    ], {
      responseConstraint: IMAGE_SCHEMA,
      omitResponseConstraintInput: true
    });

    const parsed = JSON.parse(raw);
    return {
      success: true,
      result: {
        isMatch: Boolean(parsed.isMatch),
        relevance: clamp(parsed.relevance),
        evidence: String(parsed.evidence || "").slice(0, 100),
        reason: String(parsed.reason || "").slice(0, 180)
      }
    };
  } finally {
    try { session.destroy(); } catch {}
  }
}


chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== "string") return false;
  const supported = new Set([
    "ASTERICK_GET_AI_STATUS",
    "ASTERICK_INTERPRET_INTENT",
    "ASTERICK_SET_ACTIVE_INTENT",
    "ASTERICK_GET_ACTIVE_INTENT",
    "ASTERICK_UPDATE_ACTIVE_INTENT",
    "ASTERICK_CLEAR_ACTIVE_INTENT",
    "ASTERICK_RANK_INTENT_BATCH",
    "ASTERICK_ANALYZE_IMAGE_CANDIDATE"
  ]);
  if (!supported.has(message.type)) return false;

  (async () => {
    switch (message.type) {
      case "ASTERICK_GET_AI_STATUS": {
        return await getAIStatus();
      }

      case "ASTERICK_INTERPRET_INTENT": {
        return { success: true, ...(await interpretIntent(String(message.task || "").slice(0, 400))) };
      }

      case "ASTERICK_SET_ACTIVE_INTENT": {
        const tabId = Number(message.tabId);
        const task = String(message.task || "").trim().slice(0, 400);
        if (!Number.isInteger(tabId) || !task) throw new Error("A valid tab ID and task are required.");
        const intent = {
          tabId,
          task,
          searched: false,
          navigated: false,
          startedAt: Date.now(),
          updatedAt: Date.now()
        };
        await setIntent(tabId, intent);
        return { success: true, intent };
      }

      case "ASTERICK_GET_ACTIVE_INTENT": {
        const tabId = sender?.tab?.id;
        const intent = await getIntent(tabId);
        if (intent && Date.now() - Number(intent.startedAt || 0) > 45 * 60 * 1000) {
          await chrome.storage.session.remove(intentKey(tabId));
          return { success: true, intent: null };
        }
        return { success: true, intent };
      }

      case "ASTERICK_UPDATE_ACTIVE_INTENT": {
        const tabId = Number(message.tabId ?? sender?.tab?.id);
        const intent = await updateIntent(tabId, message.patch || {});
        return { success: Boolean(intent), intent };
      }

      case "ASTERICK_CLEAR_ACTIVE_INTENT": {
        const tabId = Number(message.tabId ?? sender?.tab?.id);
        if (Number.isInteger(tabId)) await chrome.storage.session.remove(intentKey(tabId));
        return { success: true };
      }

      case "ASTERICK_RANK_INTENT_BATCH": {
        const task = String(message.task || "").slice(0, 400);
        const page = message.page || {};
        const candidates = Array.isArray(message.candidates) ? message.candidates.slice(0, 4) : [];
        return await rankCandidates(task, page, candidates, message.intent || null);
      }

      case "ASTERICK_ANALYZE_IMAGE_CANDIDATE": {
        const task = String(message.task || "").slice(0, 400);
        const page = message.page || {};
        const candidate = message.candidate || {};
        return await analyzeImageForIntent(task, page, candidate);
      }

      default:
        return undefined;
    }
  })().then(result => {
    if (result !== undefined) sendResponse(result);
  }).catch(error => {
    sendResponse({ success: false, error: safeError(error) });
  });

  return true;
});

chrome.tabs.onRemoved.addListener(async tabId => {
  try { await chrome.storage.session.remove(intentKey(tabId)); } catch {}
});
