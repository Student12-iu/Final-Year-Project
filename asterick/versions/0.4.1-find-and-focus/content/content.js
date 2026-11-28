/* ==========================================================
   ASTERICK — FIND & FOCUS
   User intent -> retrieval -> page navigation -> highlight -> dim.
   ========================================================== */
(() => {
  "use strict";

  if (window.__ASTERICK_WIDGET_BOOTED__) return;
  window.__ASTERICK_WIDGET_BOOTED__ = true;

  let host, shadow, button, panel, statusToast;
  let isOpen = false;
  let isDragging = false;
  let dragMoved = false;
  let dragOffsetX = 0;
  let dragOffsetY = 0;
  let activeTask = "";
  let activeIntentInfo = null;
  let activeIntent = null;
  let activeMatches = new Map();
  let processedSignatures = new Set();
  let observer = null;
  let scanTimer = null;
  let wasNearBottom = false;
  let processing = false;
  let pendingScan = false;
  let searchAttemptedThisDocument = false;
  let focusModeEnabled = false;
  const originalTypography = new Map();

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function cleanText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function report(message, kind = "") {
    console.log("Asterick:", message);
    if (statusToast) {
      statusToast.textContent = message;
      statusToast.className = "toast visible" + (kind ? " " + kind : "");
      clearTimeout(report._timer);
      report._timer = setTimeout(() => {
        statusToast?.classList.remove("visible");
      }, 5200);
    }
    try {
      chrome.runtime.sendMessage({
        type: "ASTERICK_PROGRESS",
        message,
        kind
      }).catch(() => {});
    } catch {}
  }

  function errorInfo(error) {
    return `${error?.name || "Error"}: ${error?.message || String(error)}`;
  }

  function getSignature(candidate) {
    return `${candidate.type}|${cleanText(candidate.text).toLowerCase().slice(0, 160)}|${candidate.href || ""}`;
  }

  function getTaskKind(task) {
    const lower = task.toLowerCase();
    const asksQuestion = /\?|\b(is this|does this|what is|where is|how much|eligibility|criteria|on this page|this page|current page)\b/i.test(lower);
    const explicitSearch = /\b(search|find|look for|show me)\b/i.test(lower);
    let fallbackIntent = "current_page_find";
    if (asksQuestion && !explicitSearch) fallbackIntent = "page_question";
    else if (/\b(shoes?|sneakers?|footwear|phones?|smartphones?|laptops?|headphones?|products?|buy|price)\b/i.test(lower)) fallbackIntent = "product_search";
    else if (/\b(question papers?|past papers?|pdfs?|documents?|forms?|sppu|university|exam papers?)\b/i.test(lower)) fallbackIntent = "document_search";
    else if (/\b(news|latest|breaking|headlines?|articles?|stories|what happened|who is)\b/i.test(lower)) fallbackIntent = "news_search";
    else if (explicitSearch && !/\b(this page|on this page|here)\b/i.test(lower)) fallbackIntent = "website_search";
    const shopping = /\b(shoes?|sneakers?|footwear|phones?|smartphones?|laptops?|headphones?|products?|buy|under\s*[₹$\d])/i.test(lower);
    const documentTask = /\b(question papers?|pdf|documents?|download|exam forms?|results?)\b/i.test(lower);
    const newsTask = /\b(news|article|story|death|died|report|latest|who is|what happened)\b/i.test(lower);
    return {
      shopping: shopping || activeIntentInfo?.intent === "product_search" || activeIntentInfo?.constraints?.maxPrice != null || activeIntentInfo?.constraints?.minPrice != null,
      documentTask: documentTask || activeIntentInfo?.intent === "document_search",
      newsTask: newsTask || activeIntentInfo?.intent === "news_search",
      intent: activeIntentInfo?.intent || fallbackIntent
    };
  }

  function safeIntent(value, task) {
    const allowed = new Set(["current_page_find", "page_question", "website_search", "product_search", "news_search", "document_search"]);
    if (!value || !allowed.has(value.intent)) return null;
    const price = window.asterickFinder.taskConstraints(task);
    const constraints = value.constraints || {};
    const structuredMin = Number(constraints.minPrice);
    const structuredMax = Number(constraints.maxPrice);
    return {
      intent: value.intent,
      category: cleanText(value.category || "").slice(0, 100),
      brand: cleanText(value.brand || "").slice(0, 80),
      color: cleanText(value.color || "").slice(0, 40),
      documentType: cleanText(value.documentType || "").slice(0, 60),
      dateRange: cleanText(value.dateRange || "").slice(0, 40),
      site: cleanText(value.site || "").slice(0, 100),
      constraints: {
        minPrice: Number.isFinite(structuredMin) && structuredMin > 0 ? structuredMin : price.minPrice,
        maxPrice: Number.isFinite(structuredMax) && structuredMax > 0 ? structuredMax : price.maxPrice,
        currency: ["INR", "USD", "EUR", "GBP", "unknown"].includes(constraints.currency) ? constraints.currency : (price.currency || "unknown")
      }
    };
  }

  function chooseCandidates(candidates, isInitial) {
    const eligible = candidates.filter(candidate => {
      if (!candidate.text && !candidate.imageUrl) return false;
      if (candidate.hasBudgetMatch === false) return false;
      const sig = getSignature(candidate);
      return !processedSignatures.has(sig);
    });

    eligible.sort((a, b) => {
      const scoreDifference = Number(b.localScore || 0) - Number(a.localScore || 0);
      if (scoreDifference) return scoreDifference;
      if (a.type === "card" && b.type !== "card") return -1;
      if (b.type === "card" && a.type !== "card") return 1;
      return 0;
    });

    const textMatches = eligible.filter(candidate => Number(candidate.localScore || 0) > 0);
    if (isInitial) return textMatches.slice(0, 24);
    return textMatches.slice(0, 8);
  }

  function markProcessed(candidates) {
    for (const candidate of candidates) processedSignatures.add(getSignature(candidate));
    if (processedSignatures.size > 5000) {
      processedSignatures = new Set([...processedSignatures].slice(-2500));
    }
  }

  async function rankInSmallBatches(task, page, candidates) {
    const results = [];
    let anyAI = false;
    let failures = 0;
    const batchSize = 4;

    for (let index = 0; index < candidates.length; index += batchSize) {
      const batch = candidates.slice(index, index + batchSize);
      report(`Comparing candidate group ${Math.floor(index / batchSize) + 1} of ${Math.ceil(candidates.length / batchSize)}...`);

      try {
        const response = await chrome.runtime.sendMessage({
          type: "ASTERICK_RANK_INTENT_BATCH",
          task,
          intent: activeIntentInfo,
          page,
          candidates: batch.map(candidate => ({
            id: candidate.id,
            type: candidate.type,
            tag: candidate.tag,
            text: String(candidate.text || "").slice(0, 180),
            context: String(candidate.context || "").slice(0, 80),
            href: String(candidate.href || "").slice(0, 160),
            alt: String(candidate.alt || "").slice(0, 80),
            localScore: candidate.localScore,
            priceText: candidate.priceText,
            hasBudgetMatch: candidate.hasBudgetMatch
          }))
        });

        if (response?.results?.length) {
          if (response.usedAI) anyAI = true;
          if (response.success === false) failures++;
          for (const scored of response.results) {
            const candidate = batch.find(item => item.id === scored.id);
            if (!candidate) continue;
            const local = Number(candidate.localScore || 0);
            const aiScore = Number(scored.relevance || 0);
            const candidateUsedAI = scored.usedAI !== undefined
              ? Boolean(scored.usedAI)
              : Boolean(response.usedAI);
            if (candidateUsedAI) anyAI = true;
            let combined = candidateUsedAI
              ? Math.round(aiScore * 0.68 + local * 0.32)
              : Math.max(aiScore, local);

            if (!scored.isMatch && local < 62 && candidateUsedAI) combined = Math.min(combined, 38);
            if (local >= 68) combined = Math.max(combined, local);
            if (candidate.hasBudgetMatch === false) combined = 0;

            results.push({
              ...scored,
              relevance: Math.max(0, Math.min(100, combined)),
              evidence: cleanText(scored.evidence || "").slice(0, 100),
              usedAI: candidateUsedAI,
              localScore: local
            });
          }
        } else {
          failures++;
          for (const candidate of batch) {
            results.push(localFallback(candidate));
          }
        }
      } catch (error) {
        failures++;
        console.warn("Asterick candidate ranking error:", errorInfo(error));
        for (const candidate of batch) results.push(localFallback(candidate));
      }
    }

    return { results, anyAI, failures };
  }

  function localFallback(candidate) {
    return {
      id: candidate.id,
      relevance: Number(candidate.localScore || 0),
      isMatch: Number(candidate.localScore || 0) >= 40 && Number(candidate.tokenCoverage || 0) >= 0.5 && candidate.hasBudgetMatch !== false,
      evidence: phraseFromTask(candidate.text, activeTask),
      reason: "Local text and constraint matching; AI ranking was unavailable.",
      usedAI: false,
      localScore: Number(candidate.localScore || 0)
    };
  }

  function phraseFromTask(text, task) {
    const source = String(text || "");
    const tokens = (String(task || "").toLowerCase().match(/[a-z0-9]+/g) || [])
      .filter(token => token.length >= 3 && !["find", "under", "the", "for", "show", "news", "about"].includes(token));

    for (const token of tokens) {
      const match = source.match(new RegExp(`[^.!?]{0,45}\\b${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b[^.!?]{0,55}`, "i"));
      if (match) return cleanText(match[0]).slice(0, 90);
    }
    return cleanText(source).slice(0, 65);
  }

  async function analyzeImageCandidates(page, task, candidates) {
    const images = candidates
      .filter(item => item.imageUrl && ["image", "visual-region", "card"].includes(item.type))
      .sort((a, b) => {
        const areaA = (a.layout?.width || 0) * (a.layout?.height || 0);
        const areaB = (b.layout?.width || 0) * (b.layout?.height || 0);
        return areaB - areaA;
      })
      .slice(0, 3);

    const matches = [];
    for (const candidate of images) {
      try {
        report(`Inspecting a relevant image candidate (${matches.length + 1}/${images.length})...`);
        const response = await chrome.runtime.sendMessage({
          type: "ASTERICK_ANALYZE_IMAGE_CANDIDATE",
          task,
          page,
          candidate: {
            id: candidate.id,
            type: candidate.type,
            text: String(candidate.text || "").slice(0, 100),
            context: candidate.context,
            imageUrl: candidate.imageUrl
          }
        });
        if (response?.success && response.result?.isMatch && Number(response.result.relevance) >= 60) {
          matches.push({
            ...response.result,
            id: candidate.id,
            evidence: cleanText(response.result.evidence || "").slice(0, 100),
            imageMatch: true,
            usedAI: true
          });
        }
      } catch (error) {
        console.debug("Asterick image candidate skipped:", errorInfo(error));
      }
    }
    return matches;
  }

  function selectGoodMatches(scored, candidates) {
    const byId = new Map(candidates.map(candidate => [candidate.id, candidate]));
    const kind = getTaskKind(activeTask);

    return scored
      .filter(result => {
        const candidate = byId.get(result.id);
        if (!candidate) return false;
        if (candidate.hasBudgetMatch === false) return false;
        const coverage = Number(candidate.tokenCoverage || 0);
        if (kind.shopping && kind.intent === "product_search" && (candidate.type !== "card" || coverage < 0.5)) return false;
        if (!result.usedAI && (coverage < 0.5 || Number(candidate.localScore || 0) < 40)) return false;
        if (kind.shopping && kind.documentTask === false) {
          if (kind.shopping && Number(candidate.localScore || result.localScore || 0) < 25 && !result.imageMatch) return false;
        }
        return Number(result.relevance || 0) >= (result.usedAI ? 58 : 48) && (result.isMatch || result.imageMatch);
      })
      .sort((a, b) => Number(b.relevance || 0) - Number(a.relevance || 0))
      .filter((item, index, all) => all.findIndex(other => other.id === item.id) === index)
      .slice(0, kind.shopping ? 6 : 4);
  }

  async function updateActiveIntent(patch) {
    try {
      await chrome.runtime.sendMessage({
        type: "ASTERICK_UPDATE_ACTIVE_INTENT",
        patch
      });
    } catch (error) {
      console.debug("Asterick intent-state update failed:", errorInfo(error));
    }
    activeIntent = { ...(activeIntent || {}), ...patch };
  }

  async function attemptSearchIfNeeded(task) {
    if (searchAttemptedThisDocument || activeIntent?.searched || activeIntent?.navigated) return false;
    if (["current_page_find", "page_question"].includes(activeIntentInfo?.intent)) return false;
    if (/^amazon$/i.test(activeIntentInfo?.site || "") && !/(^|\.)amazon\./i.test(location.hostname)) {
      const host = activeIntentInfo?.constraints?.currency === "INR" ? "www.amazon.in" : "www.amazon.com";
      const url = `https://${host}/s?k=${encodeURIComponent(window.asterickFinder.cleanSearchQuery(task))}`;
      await updateActiveIntent({ searched: true, navigated: true });
      report("Opening Amazon search with your original objective and constraints...", "success");
      location.assign(url);
      return true;
    }
    searchAttemptedThisDocument = true;

    const result = await window.asterickFinder.attemptSiteSearch(
      task,
      async () => {
        await updateActiveIntent({ searched: true });
      }
    );
    if (!result.success) {
      console.info("Asterick site search was unavailable:", result.reason || "unknown reason");
      report(`Site search could not be submitted: ${result.reason || "No supported search control was found."}`, "warning");
      return false;
    }

    report("No strong match was found on this page. Searching this site for your objective...", "success");
    return true;
  }

  function maybeNavigateToArticle(best, scored) {
    if (activeIntent?.navigated || !best?.href || !best.href.startsWith("http")) return false;
    const kind = getTaskKind(activeTask);
    if (!kind.newsTask && !kind.documentTask) return false;
    if (Number(scored?.relevance || 0) < 76) return false;

    try {
      const url = new URL(best.href);
      if (url.hostname !== location.hostname) return false;
      if (url.href === location.href) return false;
      if (/\.pdf(?:$|[?#])/i.test(url.pathname)) return false;
      if (/^(mailto|tel|javascript):/i.test(url.protocol)) return false;

      updateActiveIntent({ navigated: true }).finally(() => {
        report("Opening the most relevant result and continuing to focus it...", "success");
        location.assign(url.href);
      });
      return true;
    } catch {
      return false;
    }
  }

  function applyFocus(results) {
    const applied = window.asterickFinder.applyIntentResults(results, true, true);
    report(`Found ${results.length} relevant item(s). Highlighted ${applied.highlighted}; dimmed ${applied.dimmed} unrelated content regions.`, "success");
  }

  async function evaluateCandidates(candidates, initial = false) {
    const selected = chooseCandidates(candidates, initial);
    if (!selected.length) return { matches: 0, ai: false, selected: 0 };

    markProcessed(selected);
    const ranked = await rankInSmallBatches(activeTask, activePageInfo, selected);
    let scored = ranked.results;
    let good = selectGoodMatches(scored, selected);

    if (good.length) {
      const previous = [...activeMatches.values()];
      for (const match of good) activeMatches.set(match.id, match);

      const combined = [...activeMatches.values()]
        .sort((a, b) => Number(b.relevance || 0) - Number(a.relevance || 0))
        .slice(0, getTaskKind(activeTask).shopping ? 6 : 4);
      activeMatches = new Map(combined.map(item => [item.id, item]));

      applyFocus(combined);

      const bestResult = combined[0];
      const bestCandidate = candidates.find(item => item.id === bestResult.id) ||
        window.asterickFinder.getRegistryItem(bestResult.id);

      if (initial && maybeNavigateToArticle(bestCandidate, bestResult)) {
        return { matches: combined.length, ai: ranked.anyAI, selected: selected.length, navigated: true };
      }
      return { matches: combined.length, ai: ranked.anyAI, selected: selected.length };
    }

    return { matches: 0, ai: ranked.anyAI, selected: selected.length, failures: ranked.failures };
  }

  let activePageInfo = {};

  async function runIntent(task, options = {}) {
    const normalizedTask = cleanText(task).slice(0, 400);
    if (!normalizedTask) {
      report("Enter an objective first, e.g. shoes under ₹5,000.", "warning");
      return;
    }
    if (processing) {
      report("Asterick is already working on the current objective.", "warning");
      pendingScan = true;
      return;
    }

    processing = true;
    activeTask = normalizedTask;
    if (shadow?.getElementById("ast-task")) shadow.getElementById("ast-task").textContent = normalizedTask;
    if (!activeIntent || activeIntent.task !== normalizedTask) {
      try {
        const stored = await chrome.runtime.sendMessage({ type: "ASTERICK_GET_ACTIVE_INTENT" });
        if (stored?.success && stored.intent) activeIntent = stored.intent;
      } catch {}
    }
    if (!options.restored) {
      activeMatches.clear();
      processedSignatures.clear();
      searchAttemptedThisDocument = false;
      window.asterickFinder.clearAll();
    }

    try {
      report(`Understanding your objective: “${activeTask}”...`);
      let intentResult = null;
      try {
        intentResult = await chrome.runtime.sendMessage({ type: "ASTERICK_INTERPRET_INTENT", task: activeTask });
      } catch (error) {
        console.warn("Asterick structured intent request failed; local rules will be used:", errorInfo(error));
      }
      activeIntentInfo = safeIntent(intentResult?.intent, activeTask) || {
        intent: getTaskKind(activeTask).intent,
        category: activeTask.replace(/^(please\s+)?(find|search for|show me|look for)\s+/i, "").slice(0, 100),
        brand: "", color: "", documentType: "", dateRange: "", site: "",
        constraints: { minPrice: null, maxPrice: window.asterickFinder.taskConstraints(activeTask).maxPrice, currency: "unknown" }
      };
      await updateActiveIntent({ structuredIntent: activeIntentInfo });
      const extracted = window.asterickFinder.scanPage(activeTask, activeIntentInfo);
      activePageInfo = extracted.page || {};
      enableDynamicTracking();
      if (!extracted.candidates.length) {
        report("No usable content was found on this page.", "warning");
        await maybeSearchAfterNoMatch(activeTask);
        return;
      }

      const initial = await evaluateCandidates(extracted.candidates, true);

      if (!initial.matches && !initial.navigated) {
        const refreshed = window.asterickFinder.scanPage(activeTask, activeIntentInfo);
        const visualCandidates = refreshed.candidates.filter(candidate => candidate.imageUrl && ["image", "visual-region", "card"].includes(candidate.type));
        const imageMatches = await analyzeImageCandidates(
          refreshed.page,
          activeTask,
          visualCandidates
        );
        markProcessed(visualCandidates);
        if (imageMatches.length) {
          const goodImageMatches = selectGoodMatches(imageMatches, refreshed.candidates);
          if (goodImageMatches.length) {
            for (const item of goodImageMatches) activeMatches.set(item.id, item);
            applyFocus([...activeMatches.values()]);
            enableDynamicTracking();
            return;
          }
        }

        const searched = await attemptSearchIfNeeded(activeTask);
        if (!searched) {
          const pageOnly = ["current_page_find", "page_question"].includes(activeIntentInfo?.intent);
          report(pageOnly
            ? "I couldn't find a sufficiently relevant answer on this page. Try a more specific phrase."
            : "I couldn't find a sufficiently relevant match or usable site search. Try a more specific objective.", "warning");
        }
      } else if (initial.matches) {
        if (initial.ai) {
          report("AI-ranked matches found. Scroll the page and Asterick will keep checking newly loaded content.", "success");
        } else {
          report("Matches found using local retrieval; Gemini Nano was unavailable for some batches.", "warning");
        }
      }

      enableDynamicTracking();
    } catch (error) {
      console.error("Asterick Find & Focus failure:", error?.name, error?.message || String(error), error?.stack);
      report(`Find & Focus failed: ${errorInfo(error)}`, "error");
    } finally {
      processing = false;
      if (pendingScan) {
        pendingScan = false;
        scheduleDynamicScan();
      }
    }
  }

  async function maybeSearchAfterNoMatch(task) {
    const searched = await attemptSearchIfNeeded(task);
    if (!searched) report("No relevant content or usable site search was found on this page.", "warning");
  }

  async function processDynamicScan() {
    if (!activeTask || !window.asterickFinder) return;
    const extracted = window.asterickFinder.scanPage(activeTask, activeIntentInfo);
    activePageInfo = extracted.page || activePageInfo;
    const candidates = chooseCandidates(extracted.candidates, false);
    if (candidates.length) {
      const result = await evaluateCandidates(candidates, false);
      if (result.matches) {
        report(`Found additional matching content while scanning the page (${result.matches} current result(s)).`, "success");
        return;
      }
    }

    const freshImages = extracted.candidates.filter(candidate => {
      const signature = getSignature(candidate);
      return candidate.imageUrl && !processedSignatures.has(signature);
    });
    if (freshImages.length) {
      const imageMatches = await analyzeImageCandidates(extracted.page, activeTask, freshImages);
      markProcessed(freshImages);
      const goodImageMatches = selectGoodMatches(imageMatches, extracted.candidates);
      if (goodImageMatches.length) {
        for (const item of goodImageMatches) activeMatches.set(item.id, item);
        applyFocus([...activeMatches.values()]);
      }
    }
  }

  function scheduleDynamicScan() {
    if (!activeTask) return;
    if (processing) {
      pendingScan = true;
      return;
    }
    clearTimeout(scanTimer);
    scanTimer = setTimeout(async () => {
      if (processing) {
        pendingScan = true;
        return;
      }
      processing = true;
      try {
        await processDynamicScan();
      } catch (error) {
        console.debug("Asterick dynamic scan failed:", errorInfo(error));
      } finally {
        processing = false;
        if (pendingScan) {
          pendingScan = false;
          scheduleDynamicScan();
        }
      }
    }, 800);
  }

  function handleDynamicScroll() {
    const nearBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - window.innerHeight;
    const enteredBottomZone = nearBottom && !wasNearBottom;
    wasNearBottom = nearBottom;
    if (!enteredBottomZone) return;
    scheduleDynamicScan();
  }

  function enableDynamicTracking() {
    if (observer || !document.body) return;
    observer = new MutationObserver(records => {
      if (records.some(record => {
        const target = record.target instanceof Element ? record.target : record.target?.parentElement;
        return target && !target.closest("#asterick-host");
      })) scheduleDynamicScan();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["src", "srcset", "alt", "href", "aria-label", "data-asin", "data-src", "data-lazy-src"]
    });
    wasNearBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - window.innerHeight;
    window.addEventListener("scroll", handleDynamicScroll, { passive: true });
    window.addEventListener("resize", scheduleDynamicScan, { passive: true });
  }

  async function stopIntent(clearStored = false) {
    activeTask = "";
    activeMatches.clear();
    processedSignatures.clear();
    pendingScan = false;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    clearTimeout(scanTimer);
    window.removeEventListener("scroll", handleDynamicScroll);
    window.removeEventListener("resize", scheduleDynamicScan);
    window.asterickFinder?.clearAll();
    if (clearStored) {
      try { await chrome.runtime.sendMessage({ type: "ASTERICK_CLEAR_ACTIVE_INTENT" }); } catch {}
    }
    report("Find & Focus stopped. Highlights and dimming have been cleared.", "success");
  }

  /* ========================================================
     ACCESSIBILITY CONTROLS
     ======================================================== */

  function hasDirectText(element) {
    return Array.from(element.childNodes).some(node =>
      node.nodeType === Node.TEXT_NODE && cleanText(node.nodeValue)
    );
  }

  function getTextTargets() {
    return Array.from(document.body?.querySelectorAll("*") || []).filter(element => {
      if (element.closest("#asterick-host")) return false;
      if (["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "PATH", "META", "LINK"].includes(element.tagName)) return false;
      if (!hasDirectText(element)) return false;
      const style = getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden";
    });
  }

  function saveTypography(element) {
    if (originalTypography.has(element)) return originalTypography.get(element);
    const style = element.style;
    const computed = getComputedStyle(element);
    const saved = {
      size: style.getPropertyValue("font-size"),
      sizePriority: style.getPropertyPriority("font-size"),
      family: style.getPropertyValue("font-family"),
      familyPriority: style.getPropertyPriority("font-family"),
      base: parseFloat(computed.fontSize) || 16
    };
    originalTypography.set(element, saved);
    return saved;
  }

  function restoreProperty(element, property, value, priority) {
    if (value) element.style.setProperty(property, value, priority);
    else element.style.removeProperty(property);
  }

  function setFontSize(percent) {
    const scale = Math.max(0.8, Math.min(1.5, Number(percent) / 100));
    for (const element of getTextTargets()) {
      const saved = saveTypography(element);
      element.style.setProperty("font-size", `${saved.base * scale}px`, "important");
    }
  }

  function setFontFamily(fontFamily) {
    for (const element of getTextTargets()) {
      const saved = saveTypography(element);
      if (fontFamily) element.style.setProperty("font-family", fontFamily, "important");
      else restoreProperty(element, "font-family", saved.family, saved.familyPriority);
    }
  }

  function resetTypography() {
    for (const [element, saved] of originalTypography) {
      if (!element.isConnected) continue;
      restoreProperty(element, "font-size", saved.size, saved.sizePriority);
      restoreProperty(element, "font-family", saved.family, saved.familyPriority);
    }
    originalTypography.clear();
  }

  function calmVisuals(enabled) {
    document.documentElement.classList.toggle("asterick-focus", Boolean(enabled));
    if (!enabled) {
      document.querySelectorAll(".asterick-focus-muted").forEach(element => {
        element.classList.remove("asterick-focus-muted");
      });
      return;
    }

    const elements = Array.from(document.body.querySelectorAll("img, [style*='background'], [class*='banner' i], [class*='promo' i], [class*='ad-' i], [id*='ad-' i]")).slice(0, 2500);
    for (const element of elements) {
      if (element.closest("#asterick-host, nav, header, footer, [role='navigation']")) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width < 100 || rect.height < 50) continue;
      const alt = cleanText(`${element.alt || ""} ${element.title || ""} ${element.innerText || ""}`).slice(0, 280);
      const area = rect.width * rect.height;
      const visualTag = element.matches("img, [style*='background']");
      const promoLabel = /advertisement|sponsored|limited time|flash sale|mega sale|exclusive offer|buy now|shop now|coupon|hurry/i.test(alt);
      const largeVisual = visualTag && rect.width > window.innerWidth * 0.42 && rect.width / Math.max(1, rect.height) > 1.7;
      if ((promoLabel || largeVisual || /banner|promo|advert/i.test(element.className?.toString() || "")) && area < window.innerWidth * window.innerHeight * 0.7) {
        element.classList.add("asterick-focus-muted");
      }
    }
  }

  function setFocusMode(enabled) {
    focusModeEnabled = Boolean(enabled);
    calmVisuals(focusModeEnabled);
    if (focusModeEnabled && activeMatches.size) {
      window.asterickFinder.applyIntentResults([...activeMatches.values()], true, false);
    }
  }

  function setHighContrast(enabled) {
    document.documentElement.classList.toggle("asterick-contrast", Boolean(enabled));
  }

  /* ========================================================
     FLOATING WIDGET
     ======================================================== */

  function createWidget() {
    if (!document.body || document.getElementById("asterick-host")) return;
    host = document.createElement("div");
    host.id = "asterick-host";
    shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host { all: initial; }
      * { box-sizing: border-box; }
      .wrapper { position: fixed; z-index: 2147483647; right: 24px; bottom: 24px; color: #111827; font-family: system-ui, sans-serif; }
      .asterick-button { width: 48px; height: 48px; border: 0; border-radius: 50%; padding: 0; background: #111827; color: white; font: 800 30px/48px system-ui; cursor: grab; box-shadow: 0 8px 25px rgba(0,0,0,.25); }
      .panel { display: none; position: absolute; right: 0; bottom: 60px; width: 300px; padding: 15px; background: #fff; color: #111827; border: 1px solid #e5e7eb; border-radius: 16px; box-shadow: 0 15px 40px rgba(0,0,0,.2); font: 13px/1.45 system-ui; max-height: min(72vh,560px); overflow: auto; }
      .panel.open { display: block; }
      .title { font-size: 17px; font-weight: 800; margin-bottom: 3px; }
      .subtitle { color: #6b7280; font-size: 11px; margin-bottom: 12px; }
      .section { font-size: 12px; font-weight: 750; margin-top: 11px; }
      .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 0; }
      .label { font-size: 12px; font-weight: 650; }
      .desc { color: #6b7280; font-size: 10px; margin-top: 2px; }
      .slider { width: 120px; accent-color: #111827; }
      .select { max-width: 145px; border: 1px solid #d1d5db; border-radius: 7px; padding: 5px; font-size: 11px; }
      .toggle { width: 17px; height: 17px; accent-color: #111827; }
      .btn { width: 100%; border: 1px solid #d1d5db; border-radius: 8px; padding: 8px; margin-top: 8px; background: #f9fafb; color: #111827; font: 650 11px system-ui; cursor: pointer; }
      .note { margin-top: 10px; padding: 8px; border-radius: 8px; background: #f3f4f6; color: #4b5563; font-size: 10px; }
      .toast { display: none; position: fixed; z-index: 2147483647; top: 12px; left: 50%; transform: translateX(-50%); max-width: min(700px,90vw); padding: 10px 14px; border-radius: 10px; color: white; background: #111827; font: 12px/1.45 system-ui; box-shadow: 0 8px 28px rgba(0,0,0,.18); }
      .toast.visible { display: block; }
      .toast.warning { background: #854d0e; }
      .toast.error { background: #991b1b; }
      .toast.success { background: #065f46; }
    `;
    shadow.appendChild(style);

    const wrapper = document.createElement("div");
    wrapper.className = "wrapper";
    button = document.createElement("button");
    button.type = "button";
    button.className = "asterick-button";
    button.textContent = "*";
    button.title = "Open Asterick Find & Focus";

    panel = document.createElement("div");
    panel.className = "panel";
    panel.innerHTML = `
      <div class="title">Asterick</div>
      <div class="subtitle">Find & Focus · intent-driven navigation</div>
      <div class="section">Current objective</div>
      <div id="ast-task" class="desc">Use the extension toolbar to enter an objective.</div>
      <button id="ast-clear" class="btn" type="button">Clear highlights and dimming</button>
      <div class="section">Text appearance</div>
      <div class="row"><span class="label">Text size</span><div><input id="ast-size" class="slider" type="range" min="80" max="150" step="5" value="100"><span id="ast-size-value">100%</span></div></div>
      <div class="row"><span class="label">Font style</span><select id="ast-font" class="select"><option value="">Website default</option><option value="Arial, sans-serif">Arial</option><option value="Verdana, sans-serif">Verdana</option><option value="Tahoma, sans-serif">Tahoma</option><option value="Georgia, serif">Georgia</option><option value="Trebuchet MS, sans-serif">Trebuchet MS</option><option value="OpenDyslexic, Arial, sans-serif">OpenDyslexic fallback</option></select></div>
      <div class="section">Visual accessibility</div>
      <div class="row"><div><div class="label">Focus Mode</div><div class="desc">Reduce motion and mute promotional surfaces.</div></div><input id="ast-focus" class="toggle" type="checkbox"></div>
      <div class="row"><div><div class="label">High Contrast</div><div class="desc">Keep the existing contrast effect.</div></div><input id="ast-contrast" class="toggle" type="checkbox"></div>
      <div class="note">Find & Focus highlights matching results and gently dims unrelated cards. It does not remove page content.</div>
    `;
    statusToast = document.createElement("div");
    statusToast.className = "toast";
    wrapper.appendChild(panel);
    wrapper.appendChild(button);
    shadow.appendChild(wrapper);
    shadow.appendChild(statusToast);
    document.body.appendChild(host);

    button.addEventListener("click", () => {
      if (isDragging || dragMoved) { dragMoved = false; return; }
      isOpen = !isOpen;
      panel.classList.toggle("open", isOpen);
    });
    button.addEventListener("mousedown", startDrag);

    shadow.getElementById("ast-size").addEventListener("input", event => {
      const value = Number(event.target.value);
      shadow.getElementById("ast-size-value").textContent = value + "%";
      setFontSize(value);
    });
    shadow.getElementById("ast-font").addEventListener("change", event => setFontFamily(event.target.value));
    shadow.getElementById("ast-focus").addEventListener("change", event => setFocusMode(event.target.checked));
    shadow.getElementById("ast-contrast").addEventListener("change", event => setHighContrast(event.target.checked));
    shadow.getElementById("ast-clear").addEventListener("click", () => {
      activeMatches.clear();
      window.asterickFinder.clearAll();
      report("Highlights and dimming cleared. The current objective remains active.", "success");
    });
  }

  function startDrag(event) {
    if (event.button !== 0) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const rect = button.getBoundingClientRect();
    dragOffsetX = event.clientX - rect.left;
    dragOffsetY = event.clientY - rect.top;
    dragMoved = false;

    const move = e => {
      if (Math.abs(e.clientX - startX) > 3 || Math.abs(e.clientY - startY) > 3) {
        isDragging = true;
        dragMoved = true;
      }
      if (!isDragging) return;
      const wrapper = button.parentElement;
      wrapper.style.left = Math.max(8, Math.min(window.innerWidth - 56, e.clientX - dragOffsetX)) + "px";
      wrapper.style.top = Math.max(8, Math.min(window.innerHeight - 56, e.clientY - dragOffsetY)) + "px";
      wrapper.style.right = "auto";
      wrapper.style.bottom = "auto";
    };
    const stop = () => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", stop);
      isDragging = false;
      setTimeout(() => { dragMoved = false; }, 80);
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", stop);
  }

  /* ========================================================
     EXTENSION MESSAGE HANDLERS
     ======================================================== */

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message) return false;
    try {
      switch (message.type) {
        case "ASTERICK_PING":
          sendResponse({ success: true, version: "0.4.1" });
          return false;

        case "ASTERICK_BEGIN_INTENT":
          sendResponse({ success: true, started: true });
          void (async () => {
            try {
              const stored = await chrome.runtime.sendMessage({ type: "ASTERICK_GET_ACTIVE_INTENT" });
              if (stored?.success && stored.intent) activeIntent = stored.intent;
            } catch {}
            await runIntent(message.task || "");
          })();
          return false;

        case "ASTERICK_STOP_INTENT":
          sendResponse({ success: true });
          void stopIntent(false);
          return false;

        case "ASTERICK_CLEAR_HIGHLIGHTS":
        case "ASTERICK_CLEAR_AI_HIGHLIGHTS":
          activeMatches.clear();
          window.asterickFinder.clearAll();
          sendResponse({ success: true });
          return false;

        case "ASTERICK_SET_FOCUS_MODE":
          setFocusMode(Boolean(message.value));
          sendResponse({ success: true });
          return false;

        case "FONT_SIZE":
          setFontSize(message.value || 100);
          sendResponse({ success: true });
          return false;

        case "FONT":
          setFontFamily(message.value || "");
          sendResponse({ success: true });
          return false;

        case "FOCUS":
          setFocusMode(Boolean(message.value));
          sendResponse({ success: true });
          return false;

        case "HIGH_CONTRAST":
          setHighContrast(Boolean(message.value));
          sendResponse({ success: true });
          return false;

        case "MASTER":
          if (!message.value) {
            setFocusMode(false);
            setHighContrast(false);
            activeMatches.clear();
            window.asterickFinder.clearAll();
            resetTypography();
          }
          sendResponse({ success: true });
          return false;

        default:
          return false;
      }
    } catch (error) {
      sendResponse({ success: false, error: { name: error?.name || "Error", message: error?.message || String(error) } });
      return false;
    }
  });

  /* ========================================================
     RESTORE TASK AFTER SAME-TAB SITE NAVIGATION
     ======================================================== */

  async function restoreActiveIntent() {
    try {
      const response = await chrome.runtime.sendMessage({ type: "ASTERICK_GET_ACTIVE_INTENT" });
      if (!response?.success || !response.intent?.task) return;
      if (Date.now() - Number(response.intent.startedAt || 0) > 45 * 60 * 1000) return;
      activeIntent = response.intent;
      activeTask = response.intent.task;
      if (shadow) shadow.getElementById("ast-task").textContent = activeTask;
      await sleep(250);
      await runIntent(activeTask, { restored: true });
    } catch (error) {
      console.debug("Asterick did not restore an intent:", errorInfo(error));
    }
  }

  function start() {
    if (!document.body) {
      requestAnimationFrame(start);
      return;
    }
    createWidget();
    void restoreActiveIntent();
  }

  start();
})();
