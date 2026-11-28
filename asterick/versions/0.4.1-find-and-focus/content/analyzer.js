/* ==========================================================
   ASTERICK — INTENT RETRIEVAL, TARGETING, AND DIMMING ENGINE
   ========================================================== */
(() => {
  "use strict";

  if (window.__ASTERICK_FINDER_VERSION__ === "0.4.1") return;
  window.__ASTERICK_FINDER_VERSION__ = "0.4.1";

  const registry = new Map();
  const idsByElement = new WeakMap();
  const activeTextHighlights = new Map();
  const dimmedElements = new Set();
  const targetElements = new Set();
  let nextId = 1;

  const MAX_DOM_NODES = 12000;
  const MAX_RESULTS = 8;
  const CARD_SELECTOR = [
    "[data-asin]",
    "[data-component-type='s-search-result']",
    ".s-result-item",
    "[data-testid*='product' i]",
    "[class*='product-card' i]",
    "[class*='productCard' i]",
    "[class*='search-result' i]",
    "article",
    "[role='article']",
    "[role='listitem']",
    "tr",
    "li"
  ].join(",");

  const LEAF_SELECTOR = [
    "h1", "h2", "h3", "h4", "h5", "h6",
    "p", "a[href]", "button", "[role='button']",
    "[role='link']", "label", "input", "textarea", "select",
    "summary", "figcaption", "img[alt]", "img[title]",
    "[aria-label]"
  ].join(",");

  const SKIP_TAGS = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "META", "LINK", "HEAD",
    "TITLE", "TEMPLATE", "SVG", "PATH", "OPTION"
  ]);

  const STOP_WORDS = new Set([
    "find", "show", "take", "go", "navigate", "open", "focus",
    "search", "get", "me", "please", "the", "and", "for", "with",
    "from", "this", "that", "what", "are", "you", "want", "need",
    "where", "how", "can", "about", "to", "of", "in", "on", "a",
    "an", "is", "under", "below", "less", "than", "within", "up",
    "maximum", "max", "price", "budget", "for", "show", "all"
  ]);

  const SYNONYMS = {
    shoes: ["shoe", "sneaker", "footwear", "trainers"],
    shoe: ["shoes", "sneaker", "footwear", "trainers"],
    phones: ["phone", "smartphone", "mobile"],
    phone: ["phones", "smartphone", "mobile"],
    question: ["questions", "qp"],
    papers: ["paper", "questionpaper", "questionpapers"],
    paper: ["papers", "questionpaper", "questionpapers"],
    news: ["story", "article", "report"],
    death: ["died", "dead", "passed", "demise"]
  };

  function cleanText(value) {
    return String(value || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  }

  function getId(element) {
    let id = idsByElement.get(element);
    if (!id) {
      id = "ast_item_" + nextId++;
      idsByElement.set(element, id);
    }
    return id;
  }

  function isVisible(element) {
    if (!(element instanceof Element)) return false;
    if (element.closest("#asterick-host")) return false;
    if (SKIP_TAGS.has(element.tagName)) return false;
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function inNavigation(element) {
    return Boolean(element.closest("nav, header, footer, [role='navigation'], [role='banner'], [role='contentinfo']"));
  }

  function directText(element) {
    let result = "";
    for (const node of element.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) result += " " + node.nodeValue;
    }
    return cleanText(result);
  }

  function compactUrl(raw) {
    try {
      const url = new URL(raw, document.baseURI);
      if (!/^https?:$/.test(url.protocol)) return "";
      return url.href;
    } catch {
      return "";
    }
  }

  function getImageUrl(element) {
    if (!(element instanceof Element)) return "";
    if (element instanceof HTMLImageElement) {
      return compactUrl(element.currentSrc || element.src || element.getAttribute("data-src") || element.getAttribute("data-lazy-src") || "");
    }
    const style = getComputedStyle(element);
    const match = String(style.backgroundImage || "").match(/url\(["']?(.*?)["']?\)/i);
    return match ? compactUrl(match[1]) : "";
  }

  function getRole(element, isCard = false) {
    if (isCard) return "card";
    const explicit = element.getAttribute("role");
    if (explicit) return explicit;
    const tag = element.tagName.toLowerCase();
    if (/^h[1-6]$/.test(tag)) return "heading";
    if (tag === "p") return "paragraph";
    if (tag === "a") return "link";
    if (tag === "button") return "button";
    if (tag === "img") return "image";
    if (["input", "textarea", "select"].includes(tag)) return "form-control";
    if (tag === "label") return "label";
    if (tag === "td" || tag === "th") return "table-cell";
    return "content";
  }

  function getContext(element) {
    let current = element.parentElement;
    for (let depth = 0; depth < 5 && current; depth++) {
      if (current.matches("article, main, section, nav, aside, form, [role='article']")) {
        const heading = current.querySelector("h1, h2, h3");
        if (heading && heading !== element) return cleanText(heading.innerText).slice(0, 100);
      }
      current = current.parentElement;
    }
    return cleanText(document.title).slice(0, 100);
  }

  function textWithImageLabels(element) {
    let text = cleanText(element.innerText || element.textContent || "");
    const imageLabels = Array.from(element.querySelectorAll("img[alt], img[title]"))
      .slice(0, 4)
      .map(img => cleanText(img.alt || img.title || ""))
      .filter(Boolean);
    if (imageLabels.length) text += " Image labels: " + imageLabels.join("; ");
    const metadata = Array.from(element.querySelectorAll("[aria-label], [title], [itemprop='price'], [data-price], [data-testid*='price' i]"))
      .slice(0, 12)
      .map(item => cleanText([
        item.getAttribute("aria-label"), item.getAttribute("title"),
        item.getAttribute("content"), item.getAttribute("data-price")
      ].filter(Boolean).join(" ")))
      .filter(Boolean);
    if (metadata.length) text += " Attributes: " + metadata.join("; ");
    return cleanText(text);
  }

  function getPrimaryLink(element, queryTokens) {
    const links = Array.from(element.querySelectorAll("a[href]"))
      .filter(anchor => isVisible(anchor) && !anchor.closest("#asterick-host"))
      .slice(0, 15);
    if (!links.length) return "";

    let best = links[0];
    let bestScore = -1;
    for (const anchor of links) {
      const text = cleanText(anchor.innerText || anchor.getAttribute("aria-label") || anchor.title || "").toLowerCase();
      const href = compactUrl(anchor.href);
      let score = 0;
      for (const token of queryTokens) if (text.includes(token) || href.toLowerCase().includes(token)) score += 1;
      if (anchor.querySelector("h1,h2,h3,h4")) score += 1;
      if (score > bestScore) {
        best = anchor;
        bestScore = score;
      }
    }
    return compactUrl(best.href);
  }

  function outlineable(element, text) {
    if (!element?.isConnected) return false;
    if (inNavigation(element)) return false;
    const rect = element.getBoundingClientRect();
    const viewportArea = Math.max(1, window.innerWidth * window.innerHeight);
    if (rect.width < 100 || rect.height < 45) return false;
    if (rect.width * rect.height > viewportArea * 0.68) return false;
    if (rect.height > window.innerHeight * 1.8) return false;
    if (String(text || "").length > 1800) return false;
    return true;
  }

  function makeCandidate(element, type, queryTokens, targetElement = element, isUnit = false) {
    const id = getId(element);
    const rect = element.getBoundingClientRect();
    const computed = getComputedStyle(element);
    const text = type === "image"
      ? cleanText(element.alt || element.title || element.getAttribute("aria-label") || "[Image without accessible text]")
      : textWithImageLabels(element);

    if (!text || text.length < 2 || text.length > 2200) return null;
    if (rect.width <= 0 || rect.height <= 0) return null;

    const href = element instanceof HTMLAnchorElement
      ? compactUrl(element.href)
      : getPrimaryLink(element, queryTokens);

    const imageSource = element.querySelector?.("img, [style*='background']");
    const image = getImageUrl(element) || getImageUrl(imageSource);
    const layout = {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      documentY: Math.round(rect.top + window.scrollY),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      inViewport: rect.bottom > 0 && rect.top < window.innerHeight
    };

    const candidate = {
      id,
      type,
      tag: element.tagName.toLowerCase(),
      text: text.slice(0, 800),
      context: getContext(element),
      href,
      alt: cleanText(element.getAttribute("alt") || "").slice(0, 120),
      imageUrl: image,
      layout,
      isUnit,
      canOutline: outlineable(targetElement, text),
      localScore: 0,
      priceText: "",
      hasBudgetMatch: true
    };

    registry.set(id, {
      ...candidate,
      element,
      targetElement,
      isUnit,
      canOutline: outlineable(targetElement, text)
    });
    return candidate;
  }

  function tokenize(text) {
    const words = cleanText(text).toLowerCase().match(/[a-z0-9]+/g) || [];
    const normalized = [];
    for (let word of words) {
      if (word.length > 4 && word.endsWith("ies")) word = word.slice(0, -3) + "y";
      else if (word.length > 4 && word.endsWith("s") && !word.endsWith("ss")) word = word.slice(0, -1);
      if (!STOP_WORDS.has(word) && word.length > 1 && !normalized.includes(word)) normalized.push(word);
    }
    return normalized.slice(0, 24);
  }

  function queryAliases(token) {
    return [token, ...(SYNONYMS[token] || [])];
  }

  function taskConstraints(task, intent = null) {
    const text = String(task || "").toLowerCase();
    const match = text.match(/\b(?:under|below|less than|no more than|maximum|max|up to|within)\s*(?:₹|rs\.?\s*|inr\s*|\$\s*)?([\d,]+(?:\.\d+)?)/i);
    let maxPrice = null;
    const broadMatch = text.match(/\b(?:under|below|less than|no more than|maximum|max|up to|within)\s*[^\w\d]{0,4}([\d,]+(?:\.\d+)?)/i);
    if (broadMatch) {
      const value = Number(broadMatch[1].replace(/,/g, ""));
      if (Number.isFinite(value) && value > 0) maxPrice = value;
    }
    const minimumMatch = text.match(/\b(?:over|above|at least|minimum|min)\s*[^\w\d]{0,4}([\d,]+(?:\.\d+)?)/i);
    const parsedMin = minimumMatch ? Number(minimumMatch[1].replace(/,/g, "")) : null;
    const minPrice = Number.isFinite(parsedMin) && parsedMin > 0 ? parsedMin : null;
    if (match) {
      const parsed = Number(match[1].replace(/,/g, ""));
      if (Number.isFinite(parsed) && parsed > 0) maxPrice = parsed;
    }
    const shopping = /\b(shoes?|sneakers?|footwear|phones?|smartphones?|laptops?|headphones?|products?|buy|under\s*[₹$\d])/i.test(text);
    const documentTask = /\b(question papers?|pdf|documents?|download|exam forms?|results?)\b/i.test(text);
    const newsTask = /\b(news|article|story|death|died|report|latest|who is|what happened)\b/i.test(text);
    const structuredMax = Number(intent?.constraints?.maxPrice);
    const structuredMin = Number(intent?.constraints?.minPrice);
    if (Number.isFinite(structuredMax) && structuredMax > 0) maxPrice = structuredMax;
    return {
      maxPrice,
      minPrice: Number.isFinite(structuredMin) && structuredMin > 0 ? structuredMin : minPrice,
      currency: intent?.constraints?.currency || (/\u20b9|\b(?:inr|rs\.?)\b/i.test(text) ? "INR" : /\$|\busd\b/i.test(text) ? "USD" : /\u20ac|\beur\b/i.test(text) ? "EUR" : /\u00a3|\bgbp\b/i.test(text) ? "GBP" : "unknown"),
      shopping: shopping || intent?.intent === "product_search",
      documentTask: documentTask || intent?.intent === "document_search",
      newsTask: newsTask || intent?.intent === "news_search",
      intent: intent?.intent || ""
    };
  }

  function extractPrices(text) {
    const values = [];
    const patterns = [
      /(?:\u20b9|rs\.?\s*|inr\s*)([\d,]+(?:\.\d+)?)/gi,
      /(?:\u20ac|eur\s*)([\d,]+(?:\.\d+)?)/gi,
      /(?:\u00a3|gbp\s*)([\d,]+(?:\.\d+)?)/gi,
      /(?:₹|rs\.?\s*|inr\s*)([\d,]+(?:\.\d+)?)/gi,
      /\$\s*([\d,]+(?:\.\d+)?)/g
    ];
    for (const regex of patterns) {
      let match;
      while ((match = regex.exec(text)) && values.length < 10) {
        const num = Number(match[1].replace(/,/g, ""));
        if (Number.isFinite(num) && num > 0) values.push(num);
      }
    }
    return values;
  }

  function currencyMatches(text, currency) {
    if (!currency || currency === "unknown") return true;
    const value = String(text || "");
    const patterns = {
      INR: /\u20b9|\bINR\b|\bRs\.?\s*\d/i,
      USD: /\$|\bUSD\b/i,
      EUR: /\u20ac|\bEUR\b/i,
      GBP: /\u00a3|\bGBP\b/i
    };
    return Boolean(patterns[currency]?.test(value));
  }

  function localScore(candidate, task, tokens, constraints) {
    const intentTerms = [candidate.text, candidate.context, candidate.href, candidate.alt].join(" ").toLowerCase();
    const haystack = `${intentTerms} ${candidate.priceText || ""}`;
    let matched = 0;
    const hitTokens = [];
    for (const token of tokens) {
      const aliases = queryAliases(token);
      if (aliases.some(alias => haystack.includes(alias))) {
        matched++;
        hitTokens.push(token);
      }
    }

    let coverage = tokens.length ? matched / tokens.length : 0;
    let score = Math.round(coverage * 80);
    if (candidate.type === "card") score += 6;
    if (candidate.type === "heading" || candidate.type === "link") score += 5;
    if (candidate.layout.inViewport) score += 2;

    let hasBudgetMatch = true;
    if ((constraints.maxPrice !== null || constraints.minPrice !== null) && constraints.shopping) {
      const prices = extractPrices(candidate.text);
      if (prices.length && currencyMatches(candidate.text, constraints.currency)) {
        hasBudgetMatch = prices.some(price =>
          (constraints.maxPrice === null || price < constraints.maxPrice) &&
          (constraints.minPrice === null || price >= constraints.minPrice)
        );
        score += hasBudgetMatch ? 15 : -50;
      } else {
        /* Unknown prices cannot satisfy a numeric product constraint. */
        hasBudgetMatch = false;
        score -= 12;
      }
    }

    candidate.priceText = extractPrices(candidate.text).join(", ");
    candidate.localScore = Math.max(0, Math.min(100, score));
    candidate.hasBudgetMatch = hasBudgetMatch;
    candidate.tokenCoverage = coverage;
    candidate.hitTokens = hitTokens;
    return candidate;
  }

  function isCardNode(element) {
    if (inNavigation(element)) return false;
    const tag = element.tagName.toLowerCase();
    const classAndId = `${element.className || ""} ${element.id || ""}`.toString();
    if (element.hasAttribute("data-asin") || element.matches("[data-component-type='s-search-result'], .s-result-item, [role='article'], [role='listitem'], [class*='product-card' i], [class*='productCard' i], [class*='search-result' i]")) return true;
    if (tag === "article") return true;
    if (tag === "tr") return true;
    if (tag === "li" && !element.closest("nav, header, footer")) return true;
    return /product.?card|search.?result|story.?card|news.?card/i.test(classAndId);
  }

  function findCardAncestor(element, cardCandidates) {
    let current = element.parentElement;
    for (let depth = 0; depth < 7 && current; depth++, current = current.parentElement) {
      if (cardCandidates.has(current)) return current;
    }
    return null;
  }

  function scanPage(task = "", intent = null) {
    if (!document.body) return { page: {}, totalCandidates: 0, candidates: [] };
    registry.clear();
    const constraints = taskConstraints(task, intent);
    let tokens = tokenize([task, intent?.category, intent?.brand, intent?.color, intent?.documentType].filter(Boolean).join(" "));
    if (constraints.maxPrice !== null && constraints.shopping) {
      tokens = tokens.filter(token => !/^\d+$/.test(token));
    }
    const allElements = Array.from(document.body.querySelectorAll("*")).slice(0, MAX_DOM_NODES).filter(isVisible);

    const cardElements = new Set();
    for (const element of allElements) {
      if (!isCardNode(element)) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width < 130 || rect.height < 48) continue;
      if (rect.width * rect.height > window.innerWidth * window.innerHeight * 1.2) continue;
      const text = textWithImageLabels(element);
      if (text.length < 15 || text.length > 1800) continue;
      cardElements.add(element);
    }
    for (const element of [...cardElements]) {
      if (!element.matches("li, article, tr")) continue;
      const nestedSpecific = element.querySelector(
        "[data-asin], [data-component-type='s-search-result'], .s-result-item, [data-testid*='product' i], [class*='product-card' i], [class*='productCard' i], [class*='search-result' i]"
      );
      if (nestedSpecific && nestedSpecific !== element && cardElements.has(nestedSpecific)) {
        cardElements.delete(element);
      }
    }

    const candidates = [];

    /* First treat product/story/result cards as retrievable units. */
    for (const element of cardElements) {
      const candidate = makeCandidate(element, "card", tokens, element, true);
      if (!candidate) continue;
      candidates.push(localScore(candidate, task, tokens, constraints));
    }

    /* Then add leaf content outside card units, e.g. article body text. */
    const leaves = allElements.filter(element => element.matches(LEAF_SELECTOR));
    for (const element of leaves) {
      if (inNavigation(element)) continue;
      const cardAncestor = findCardAncestor(element, cardElements);
      if (cardAncestor) continue;
      const tag = element.tagName.toLowerCase();
      const type = tag === "img" ? "image" : getRole(element, false);
      const target = element;
      const candidate = makeCandidate(element, type, tokens, target, false);
      if (!candidate) continue;
      if (candidate.text.length > 900) candidate.text = candidate.text.slice(0, 900);
      candidates.push(localScore(candidate, task, tokens, constraints));
    }

    /* Keep registry-backed objects stable while exposing JSON-safe summaries. */
    /* Capture large CSS-background banners that expose no useful DOM text. */
    for (const element of allElements) {
      if (inNavigation(element) || cardElements.has(element)) continue;
      const style = getComputedStyle(element);
      if (!style.backgroundImage || style.backgroundImage === "none") continue;
      const rect = element.getBoundingClientRect();
      const visualArea = rect.width * rect.height;
      if (rect.width < 180 || rect.height < 65 || visualArea > window.innerWidth * window.innerHeight * 0.9) continue;
      if (findCardAncestor(element, cardElements)) continue;
      const id = getId(element);
      const imageUrl = getImageUrl(element);
      const text = textWithImageLabels(element) || "[Visual banner; inspect image pixels]";
      if (!imageUrl && text.length < 6) continue;
      const candidate = {
        id,
        type: "visual-region",
        tag: element.tagName.toLowerCase(),
        text: (text || "[Visual banner; inspect image pixels]").slice(0, 400),
        context: getContext(element),
        href: getPrimaryLink(element, tokens),
        alt: "",
        imageUrl,
        layout: {
          x: Math.round(rect.left),
          y: Math.round(rect.top),
          documentY: Math.round(rect.top + window.scrollY),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          inViewport: rect.bottom > 0 && rect.top < window.innerHeight
        },
        isUnit: true,
        canOutline: outlineable(element, text),
        localScore: 0,
        priceText: "",
        hasBudgetMatch: true
      };
      registry.set(id, { ...candidate, element, targetElement: element });
      candidates.push(localScore(candidate, task, tokens, constraints));
    }

    const clean = candidates.map(candidate => ({
      id: candidate.id,
      type: candidate.type,
      tag: candidate.tag,
      text: candidate.text.slice(0, 650),
      context: candidate.context,
      href: candidate.href,
      alt: candidate.alt,
      imageUrl: candidate.imageUrl,
      layout: candidate.layout,
      isUnit: candidate.isUnit,
      canOutline: candidate.canOutline,
      localScore: candidate.localScore,
      tokenCoverage: candidate.tokenCoverage,
      hitTokens: candidate.hitTokens,
      priceText: candidate.priceText,
      hasBudgetMatch: candidate.hasBudgetMatch
    }));

    console.log("ASTERICK INTENT SCAN", {
      title: document.title,
      hostname: location.hostname,
      nodesExamined: allElements.length,
      cards: cardElements.size,
      candidates: clean.length,
      task
    });

    return {
      page: {
        title: cleanText(document.title).slice(0, 140),
        hostname: location.hostname,
        url: location.origin + location.pathname,
        language: document.documentElement.lang || "unknown"
      },
      totalCandidates: clean.length,
      pageHeight: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
      candidates: clean
    };
  }

  function findSearchInput() {
    const selectors = [
      "input[type='search']",
      "input[name*='search' i]",
      "input[name='q' i]",
      "input[name='query' i]",
      "input[name='k' i]",
      "input[placeholder*='search' i]",
      "input[aria-label*='search' i]",
      "input[id*='search' i]",
      "[role='search'] input:not([type='hidden']), [role='search'] textarea",
      "[contenteditable='true'][role='searchbox'], [role='searchbox']",
      "input:not([type='hidden']), textarea"
    ];
    const elements = Array.from(document.querySelectorAll(selectors.join(",")));
    return elements.find(element => {
      if (!isVisible(element) || element.closest("#asterick-host")) return false;
      const rect = element.getBoundingClientRect();
      const labelled = element.labels?.length || element.getAttribute("aria-label") || element.getAttribute("placeholder") || element.getAttribute("name") || element.getAttribute("role");
      const searchSemantics = /search|find|query|keyword/i.test([
        ...(Array.from(element.labels || []).map(label => label.innerText)),
        element.getAttribute("aria-label"), element.getAttribute("placeholder"),
        element.getAttribute("name"), element.id, element.getAttribute("role")
      ].filter(Boolean).join(" ")) || element.matches("input[type='search'], input[name='q' i], input[name='query' i], input[name='k' i]");
      return rect.width >= 80 && !element.disabled && !element.readOnly && labelled && searchSemantics;
    }) || null;
  }

  function cleanSearchQuery(task) {
    let query = String(task || "").split(/[;\n]/)[0].trim();
    query = query.replace(/^(please\s+)?(find|search for|show me|take me to|navigate to|go to|open|locate)\s+/i, "");
    query = query.replace(/^(news|an article|article|story|information)\s+(?:and\s+important\s+information\s+)?(?:about|on)\s+/i, "");
    query = query.replace(/^(news and important information about|important information about|information about)\s+/i, "");
    query = query.replace(/\s+(?:and\s+)?(?:highlight|prioritize|ignore unrelated|make everything|then highlight).*$/i, "");
    return cleanText(query).slice(0, 240) || cleanText(task).slice(0, 240);
  }

  async function attemptSiteSearch(task, beforeSubmit) {
    let input = findSearchInput();

    if (!input) {
      /* Some sites keep the search field behind a search-icon button. */
      const triggers = Array.from(document.querySelectorAll(
        "button[aria-label*='search' i], button[title*='search' i], [role='button'][aria-label*='search' i], a[aria-label*='search' i]"
      )).filter(element => isVisible(element) && !element.closest("#asterick-host"));
      const trigger = triggers[0];
      if (trigger) {
        try {
          trigger.click();
          await new Promise(resolve => setTimeout(resolve, 250));
          input = findSearchInput();
        } catch (error) {
          console.debug("Could not open the site's search interface:", error?.message || error);
        }
      }
    }

    if (!input) return { success: false, reason: "No visible site search field was found (even after checking for a labelled search button)." };

    const form = input.form || input.closest("form");

    try {
      input.focus();
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
      const searchQuery = cleanSearchQuery(task);
      if (input.isContentEditable) input.textContent = searchQuery;
      else if (setter) setter.call(input, searchQuery);
      else input.value = searchQuery;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));

      if (typeof beforeSubmit === "function") {
        await beforeSubmit();
      }

      const scope = form || input.closest("[role='search'], [role='searchbox'], header, [class*='search' i], [id*='search' i]") || input.parentElement;
      const submit = scope?.querySelector(
        "button[type='submit'], input[type='submit'], button:not([type]), [aria-label*='search' i]"
      );
      const validSubmitter = submit?.matches("button[type='submit'], input[type='submit'], button:not([type])") ? submit : undefined;
      if (form && typeof form.requestSubmit === "function") form.requestSubmit(validSubmitter);
      else if (submit && !submit.disabled) submit.click();
      else {
        const keyboardTarget = input.isContentEditable ? input : input;
        keyboardTarget.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
        keyboardTarget.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true }));
        if (form) form.submit();
      }

      return { success: true };
    } catch (error) {
      return { success: false, reason: error?.message || String(error) };
    }
  }

  function clearStyles() {
    for (const element of dimmedElements) {
      try { element.classList.remove("asterick-unrelated-dimmed"); } catch {}
    }
    dimmedElements.clear();

    for (const element of targetElements) {
      try { element.classList.remove("asterick-intent-target"); } catch {}
    }
    targetElements.clear();

    for (const element of document.querySelectorAll(".asterick-ai-element-highlight")) {
      element.classList.remove("asterick-ai-element-highlight");
    }

    if (typeof CSS !== "undefined" && CSS.highlights) {
      CSS.highlights.delete("asterick-ai-highlight");
    }
    activeTextHighlights.clear();
  }

  function textRange(root, phrase) {
    if (!root || !phrase || !root.isConnected) return null;
    const target = cleanText(phrase).toLowerCase().replace(/\s+/g, " ");
    if (!target || target.length > 140) return null;

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !cleanText(node.nodeValue)) return NodeFilter.FILTER_REJECT;
        if (node.parentElement?.closest("#asterick-host, script, style, noscript")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const chunks = [];
    let combined = "";
    let node;
    while ((node = walker.nextNode())) {
      const text = node.nodeValue || "";
      const start = combined.length;
      combined += text;
      chunks.push({ node, start, end: combined.length });
      combined += " ";
    }

    const normalized = combined.replace(/\s+/g, " ").toLowerCase();
    const index = normalized.indexOf(target);
    if (index < 0) return null;

    /* Normalize the original text for phrase-position mapping. */
    const actualWalker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let actual = "";
    const positions = [];
    while ((node = actualWalker.nextNode())) {
      if (!node.nodeValue || node.parentElement?.closest("#asterick-host, script, style, noscript")) continue;
      for (let i = 0; i < node.nodeValue.length; i++) {
        const ch = node.nodeValue[i];
        if (/\s/.test(ch)) {
          if (actual && actual[actual.length - 1] !== " ") {
            actual += " ";
            positions.push({ node, start: i, end: i + 1 });
          }
        } else {
          actual += ch.toLowerCase();
          positions.push({ node, start: i, end: i + 1 });
        }
      }
    }
    const at = actual.indexOf(target);
    if (at < 0) return null;
    const startPos = positions[at];
    const endPos = positions[at + target.length - 1];
    if (!startPos || !endPos) return null;
    try {
      const range = document.createRange();
      range.setStart(startPos.node, startPos.start);
      range.setEnd(endPos.node, endPos.end);
      return range;
    } catch {
      return null;
    }
  }

  function isAncestorOfAny(element, matches) {
    for (const match of matches) {
      if (element === match || element.contains(match) || match.contains(element)) return true;
    }
    return false;
  }

  function applyIntentResults(results, focusOthers = true, shouldScroll = true) {
    clearStyles();
    if (!Array.isArray(results)) return { highlighted: 0, dimmed: 0 };

    const usable = results
      .filter(result => Number(result.relevance || 0) >= 45)
      .sort((a, b) => Number(b.relevance || 0) - Number(a.relevance || 0))
      .slice(0, MAX_RESULTS);

    const matchUnits = [];
    const ranges = typeof Highlight !== "undefined" && typeof CSS !== "undefined" && CSS.highlights ? new Highlight() : null;
    let highlighted = 0;

    for (const result of usable) {
      const candidate = registry.get(result.id);
      if (!candidate || !candidate.element.isConnected) continue;
      const root = candidate.element;
      const target = candidate.targetElement || root;
      const phrase = cleanText(result.evidence || "");
      const range = phrase ? textRange(root, phrase) : null;

      if (range && ranges) {
        ranges.add(range);
        highlighted++;
      } else if (candidate.type === "image" || candidate.type === "card" || candidate.type === "link" || candidate.type === "button") {
        /* Image-only or non-text results get an outline rather than a fake text highlight. */
        if (candidate.canOutline) {
          target.classList.add("asterick-ai-element-highlight");
          highlighted++;
        }
      }

      if ((candidate.isUnit || candidate.type === "card") && candidate.canOutline && target.isConnected) {
        target.classList.add("asterick-intent-target");
        targetElements.add(target);
      }
      if (target?.isConnected && !matchUnits.includes(target)) {
        matchUnits.push(target);
      }
    }

    if (ranges && ranges.size > 0) CSS.highlights.set("asterick-ai-highlight", ranges);

    let dimmed = 0;
    if (focusOthers && matchUnits.length) {
      for (const candidate of registry.values()) {
        if (!candidate.isUnit || !candidate.canOutline) continue;
        const target = candidate.targetElement || candidate.element;
        if (!target?.isConnected) continue;
        if (isAncestorOfAny(target, matchUnits)) continue;
        if (inNavigation(target)) continue;
        if (matchUnits.some(match => match === target || target.contains(match) || match.contains(target))) continue;
        if (/\b(deadline|warning|error|exam|examination|notice|urgent|alert|payment|confirm|security|password|result)\b/i.test(candidate.text || "")) continue;
        target.classList.add("asterick-unrelated-dimmed");
        dimmedElements.add(target);
        dimmed++;
      }
    }

    if (shouldScroll && usable.length) {
      const best = registry.get(usable[0].id);
      const target = best?.targetElement || best?.element;
      if (target?.isConnected) {
        target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
      }
    }

    return { highlighted, dimmed, selected: usable.length };
  }

  function getRegistryItem(id) {
    return registry.get(id) || null;
  }

  function clearAll() {
    clearStyles();
    registry.clear();
  }

  window.asterickFinder = {
    scanPage,
    getRegistryItem,
    applyIntentResults,
    clearAll,
    attemptSiteSearch,
    cleanSearchQuery,
    taskConstraints,
    tokenize,
    localScore,
    extractPrices
  };
})();
