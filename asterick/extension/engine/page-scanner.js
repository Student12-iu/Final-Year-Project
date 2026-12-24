/* ==========================================================
   ASTERICK PAGE SCANNER — DEVELOPMENT MILESTONE 0.5.1
   Passive DOM inspection and heuristic component extraction.
   This module never styles, hides, blurs, or changes the page.
   ========================================================== */
(() => {
    "use strict";

    if (window.__ASTERICK_PAGE_SCANNER__) return;

    const VERSION = "0.5.1";
    const MAX_CANDIDATES = 1600;
    const MAX_COMPONENTS = 240;
    const MAX_CARDS = 100;
    const MAX_CARD_CANDIDATES = 400;
    const MAX_PAGE_CONTROLS = 60;
    const MAX_TEXT = 260;
    const MAX_ACTIONS_PER_CARD = 8;
    const MAX_IMAGES_PER_CARD = 6;
    const MAX_TITLE_NODES = 4;
    const MAX_TITLE_LINKS = MAX_ACTIONS_PER_CARD * 2;
    const MAX_ARTICLES = 4;
    const MAX_ARTICLE_PARAGRAPHS = 80;
    const MAX_ARTICLE_TEXT = 30000;
    const MAX_ARTICLE_CANDIDATES = 80;
    const ARTICLE_BODY_SELECTOR = "article, [role='article'], [itemprop='articleBody'], [data-articlebody='1'], [class*='article-body' i], [class*='story-body' i], [class*='news-body' i], [class*='article-content' i], [class*='story-content' i], [class*='innerbody' i]";
    const DOCUMENT_LINK_SELECTOR = "a[href$='.pdf' i], a[href*='.pdf?' i], a[href*='.pdf#' i], a[href*='/Forms/AllItems.aspx' i]";
    // Exclude drafts even when collecting an ancestor, a label or a table cell.
    const PRIVATE_TEXT = "textarea, select, option, output, [contenteditable], [role=textbox], [role=listbox], [role=option], [data-asterick-owned], #movie_player, ytd-player, ytd-video-preview";
    const sensitivePath = /(?:^|[./?&#=_-])(?:accounts?|myaccount|login|logon|sign[-_]?in|auth|oauth|passengers?|booking|reservation|payment|pay|checkout|orders?|profile|password|reset|captcha|otp|token|session|secret|confirmation|verify)(?:[./?&#=_-]|$)/i;
    const rail = /(^|\.)irctc\.co\.in$/.test(location.hostname);
    // This check must also run during scanner-only recovery, before any DOM reads.
    const youtube = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtubekids\.com)$/.test(location.hostname);
    function suspended() {
        if (youtube || rail || sensitivePath.test(location.hostname)) return true;
        try {
            if (sensitivePath.test(decodeURIComponent(location.pathname + location.search + location.hash))) return true;
        } catch { return true; }
        return !!document.querySelector('input[type=password], input[autocomplete="one-time-code"], input[autocomplete^="cc-"], input[name*="otp" i], iframe[src*="captcha" i]');
    }
    const IGNORE_SELECTOR = PRIVATE_TEXT + ", #asterick-host, script, style, noscript, template, svg, path";

    const CARD_SELECTOR = "[data-component-type='s-search-result'], [data-asin]:not([data-asin=''])";
    const AMAZON_PAGE_CANDIDATE_SELECTORS = [
        "#nav-search, #navbar, #nav-belt, #nav-main, #s-refinements, #s-ads-container",
        "[data-component-type*='sponsored'], [data-ad-details], .a-price, [class*='a-price']",
        "input[name='field-keywords'], #twotabsearchtextbox"
    ];
    const GENERIC_PAGE_CANDIDATE_SELECTORS = [
        DOCUMENT_LINK_SELECTOR,
        "nav, [role='navigation'], [role='search'], main, [role='main'], article, [role='article'], aside, form",
        "form[role='search'], form:has(input[type='search']), input[type='search'], [aria-label*='search' i]",
        "[data-ad], [data-ad-details], [aria-label*='advertisement' i], [aria-label*='sponsored' i], [class*='advert' i], [id*='advert' i], [class*='sponsored' i], [id*='sponsored' i], [role='alert']",
        "[data-cy*='filter'], [data-cy*='refinement'], [id*='filter' i], [class*='filter' i], [aria-label*='filter' i], [aria-label*='refinement' i]",
        "[class*='banner' i], [class*='promo' i], [class*='deal' i], [class*='hero' i]",
        "button, [role='button'], input:not([type='hidden']), select, textarea, article a[href], [role='article'] a[href], [class*='story' i] a[href], [class*='news' i] a[href], [class*='article' i] a[href], a[aria-label][href]",
        "h1, h2, h3, [itemprop='headline'], [class*='headline' i], [class*='article-title' i], [class*='story-title' i]",
        "article img, [role='article'] img, [itemprop='image'], figure img",
        "main, [role='main'], article, [role='article'], section, aside, [role='region']",
        "form, [itemprop='articleBody'], [class*='article-body' i], [class*='story-body' i], [class*='news-body' i], [class*='article-content' i], [class*='story-content' i], [class*='innerbody' i], [class*='announcement' i], [class*='notice' i], [role='status'], [aria-live]",
        "figure figcaption, [itemprop='caption'], [class*='caption' i]"
    ];

    const elementIds = new WeakMap();
    let nextElementId = 1;
    let scanTimer = null;
    let scanMaxTimer = null;
    let observer = null;
    let pendingMutationRoots = new Set();
    let resolveScannerInitialization;
    const scannerInitialization = new Promise(resolve => { resolveScannerInitialization = resolve; });
    let scannerInitializationResolved = false;
    const OBSERVER_DEBOUNCE_MS = 1400;
    const OBSERVER_MAX_WAIT_MS = 6000;
    const MAX_PENDING_ROOTS = 64;
    let observerScanCount = 0;
    let observerMutationBatchCount = 0;
    let ignoredMutationCount = 0;
    let lastDynamicDurationMs = 0;

    function clean(value, limit = MAX_TEXT) {
        return String(value || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim().slice(0, limit);
    }

    function elementId(element) {
        if (!elementIds.has(element)) elementIds.set(element, `e${nextElementId++}`);
        return elementIds.get(element);
    }

    function safeQuery(root, selector) {
        try { return Array.from(root.querySelectorAll(selector)); }
        catch (_) { return []; }
    }

    function queryIncludingRoot(root, selector) {
        const results = safeQuery(root, selector);
        if (root instanceof Element) {
            try { if (root.matches(selector)) results.unshift(root); } catch (_) { /* invalid selector handled by safeQuery */ }
        }
        return results;
    }

    function isIgnored(element) {
        return !(element instanceof Element) || Boolean(element.closest(IGNORE_SELECTOR));
    }

    function isVisible(element) {
        const style = getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
        const rect = element.getBoundingClientRect();
        return rect.width > 2 && rect.height > 2;
    }

    function textOf(element, limit = MAX_TEXT) {
        if (!element || isIgnored(element) || element.matches("input")) return "";
        if (!element.querySelector(PRIVATE_TEXT)) return clean(element.innerText || "", limit);
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let result = "";
        while (result.length < limit && walker.nextNode()) {
            const node = walker.currentNode;
            if (!isIgnored(node.parentElement) && !node.parentElement.closest('[hidden], [aria-hidden=true]')) {
                result += node.nodeValue.slice(0, limit) + " ";
            }
        }
        return clean(result, limit);
    }

    function accessibleName(element, fallbackText = "") {
        const labelledBy = clean(element.getAttribute("aria-labelledby"), 180)
            .split(" ").filter(Boolean)
            .map(id => textOf(document.getElementById(id), 180))
            .join(" ");
        return clean([
            element.getAttribute("aria-label"),
            labelledBy,
            element.getAttribute("title"),
            element.getAttribute("alt"),
            Array.from(element.labels || [], label => textOf(label, 180)).join(" "),
            fallbackText
        ].filter(Boolean).join(" "), 180);
    }

    function nativeRole(element) {
        const explicit = clean(element.getAttribute("role"), 60);
        if (explicit) return explicit.split(" ")[0];
        const tag = element.tagName.toLowerCase();
        if (tag === "a" && element.hasAttribute("href")) return "link";
        if (tag === "button") return "button";
        if (tag === "nav") return "navigation";
        if (tag === "main") return "main";
        if (/^h[1-6]$/.test(tag)) return "heading";
        if (tag === "input") return element.type === "search" ? "searchbox" : "textbox";
        if (tag === "select") return "combobox";
        if (tag === "textarea") return "textbox";
        return "";
    }

    function geometryOf(element) {
        const rect = element.getBoundingClientRect();
        return {
            x: Math.round(rect.left + window.scrollX),
            y: Math.round(rect.top + window.scrollY),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            inViewport: rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth
        };
    }

    function describeElement(element, includeText = true) {
        const style = getComputedStyle(element);
        const geometry = geometryOf(element);
        const usesTextName = element.matches("a[href], button, input, select, textarea, [role='button'], [role='link'], [role='heading'], h1, h2, h3, h4, h5, h6");
        const text = includeText || usesTextName ? textOf(element) : "";
        return {
            elementId: elementId(element),
            tag: element.tagName.toLowerCase(),
            domId: clean(element.id, 80),
            classes: clean(typeof element.className === "string" ? element.className : "", 120),
            role: nativeRole(element),
            ariaLabel: clean(element.getAttribute("aria-label"), 140),
            accessibleName: accessibleName(element, usesTextName ? text : ""),
            title: clean(element.getAttribute("title"), 120),
            text: includeText ? text : "",
            href: element.matches("a[href]") ? safeHref(element.href) : "",
            geometry,
            visual: {
                foreground: style.color,
                background: style.backgroundColor,
                borderColor: style.borderColor,
                borderRadius: style.borderRadius,
                hasBoxShadow: style.boxShadow !== "none",
                position: style.position
            }
        };
    }

    function safeHref(value) {
        try {
            if (!value) return "";
            const url = new URL(value, location.href);
            if (!/^https?:$/.test(url.protocol) || url.username || url.password ||
                sensitivePath.test(decodeURIComponent(url.pathname)) || /[a-z0-9_-]{48,}/i.test(url.pathname)) return "";
            return `${url.origin}${url.pathname}`.slice(0, 260);
        } catch (_) { return ""; }
    }

    function isAmazon() {
        return /^(www\.)?amazon\.(in|com)$/i.test(location.hostname);
    }

    function isCardLike(element) {
        const asin = clean(element.getAttribute("data-asin"), 20);
        const componentType = clean(element.getAttribute("data-component-type"), 60);
        if (!asin && componentType !== "s-search-result") return false;
        return element.querySelector("h2 a, h2, .a-price, img.s-image, [data-cy='title-recipe']") !== null;
    }

    function getProductCards(root) {
        if (!isAmazon()) return { cards: [], truncated: false };
        const rawCandidates = queryIncludingRoot(root, CARD_SELECTOR);
        const truncatedCandidates = rawCandidates.length > MAX_CARD_CANDIDATES;
        const matches = rawCandidates.slice(0, MAX_CARD_CANDIDATES)
            .filter(element => !isIgnored(element) && isCardLike(element));
        const cards = [];
        let truncated = truncatedCandidates;
        for (const element of matches) {
            // Prefer the outer validated product boundary. Nested data-asin wrappers and
            // nested search-result markers remain part of that card's extracted metadata.
            const nestedInProduct = cards.some(parent => parent !== element && parent.contains(element));
            if (nestedInProduct) continue;
            if (cards.length >= MAX_CARDS) {
                truncated = true;
                break;
            }
            cards.push(element);
        }
        return { cards, truncated };
    }

    function firstText(element, selectors) {
        for (const selector of selectors) {
            const node = element.querySelector(selector);
            if (node) {
                const value = textOf(node, 220);
                if (value) return value;
            }
        }
        return "";
    }

    function normalizeAmazonTitle(value) {
        return clean(value, 220)
            .replace(/^(?:(?:sponsored(?:\s+ad)?|ad)\b\s*(?:[-:|–—]\s*|\s+))+/i, "")
            .replace(/\s*[|•·-]\s*(?:sponsored|advertisement|add to cart|buy now|see options|learn more)\s*$/i, "")
            .replace(/\s+/g, " ")
            .trim();
    }

    function titleTokens(value) {
        return normalizeAmazonTitle(value).toLowerCase()
            .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
            .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
            .match(/[a-z0-9]+/g) || [];
    }

    function hasBrandSemantic(node) {
        return node instanceof Element && Boolean(node.closest("[class*='brand' i], [data-cy*='brand' i], [data-component-type*='brand' i]"));
    }

    function titleCandidateRejection(value, source, node) {
        const normalized = normalizeAmazonTitle(value);
        if (!normalized) return "empty-after-label-normalization";
        if (/^(sponsored(?:\s+ad)?|advertisement|ad|add to cart|buy now|see options|compare|shop now|learn more|visit the store|customer reviews?)$/i.test(normalized)) {
            return "generic-label-or-action";
        }
        if (/^(?:let us know|feedback|report(?:\s+(?:a|an|this))?\b|tell us what you think)$/i.test(normalized)) {
            return "feedback-or-report-control";
        }
        if (/^\+\s*\d+\s+(?:(?:other|more)\s+)?(?:colors?|colours?|patterns?|styles?|sizes?)\b/i.test(normalized)) {
            return "variant-or-navigation-count";
        }
        if (/^(?:\d+(?:\.\d+)?\s+out of\s+5\b|\d[\d,]*\s+ratings?\b|ratings?\s*\(?\d[\d,]*\)?\b|\d+(?:\.\d+)?\s*\/\s*5\b)/i.test(normalized)) {
            return "rating-or-review-count";
        }
        if (/[\u20b9$€£]|\b(?:mrp|price|save)\b/i.test(normalized)) return "price-or-savings-metadata";
        if (/\b(?:delivery|delivered|arrives?|ships?|sold by|in stock|out of stock|get it by|free shipping)\b/i.test(normalized)) {
            return "delivery-or-availability-metadata";
        }
        if (/\b(?:rating details|review details|see all reviews|customer reviews?)\b/i.test(normalized)) return "review-metadata";

        const tokens = titleTokens(normalized);
        const brandSemantic = hasBrandSemantic(node);
        if (source !== "product-title-descendant" && (tokens.length === 1 || (brandSemantic && tokens.length <= 2))) return "brand-only-or-too-short";
        if (source !== "product-title-descendant" && tokens.length < 3) return "short-non-heading-label";
        return "";
    }

    function isBrandOnlyPrefixCandidate(candidate, longerGroup) {
        if (candidate.source !== "product-title-descendant") return false;
        const shortTokens = titleTokens(candidate.normalizedValue);
        const longTokens = titleTokens(longerGroup.representative.normalizedValue);
        if (!shortTokens.length || longTokens.length < 4 || shortTokens.length > 2) return false;
        if (shortTokens.length === 1) return longTokens.slice(0, 2).includes(shortTokens[0]);
        return candidate.brandSemantic && shortTokens.every((token, index) => longTokens[index] === token);
    }

    function groupHasIndependentCorroboration(group) {
        const sourceKinds = new Set(group.candidates.map(candidate => candidate.source));
        const sourceElements = new Set(group.candidates.map(candidate => candidate.sourceElementId).filter(Boolean));
        return sourceKinds.size >= 2 && sourceElements.size >= 2;
    }

    function isSemanticProductLink(link, titleNodes, cardIdentity) {
        if (titleNodes.includes(link) || link.closest("h2, [data-cy*='title' i], [data-testid*='title' i], [class*='product-title' i], [class*='title-recipe' i]")) return true;
        if (!cardIdentity.asin) return false;
        try {
            const pathname = new URL(link.href, location.href).pathname;
            const match = pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/i);
            return Boolean(match && match[1].toUpperCase() === cardIdentity.asin);
        } catch (_) { return false; }
    }

    function titlesCorroborate(left, right) {
        const a = new Set(titleTokens(left));
        const b = new Set(titleTokens(right));
        if (!a.size || !b.size) return false;
        if (a.size === b.size && Array.from(a).every(token => b.has(token))) return true;
        const smaller = a.size <= b.size ? a : b;
        const larger = a.size <= b.size ? b : a;
        if (smaller.size < 3) return false;
        const shared = Array.from(smaller).filter(token => larger.has(token)).length;
        return shared / smaller.size >= 0.8;
    }

    function amazonCardIdentity(element) {
        const ownAsin = clean(element.getAttribute("data-asin"), 32);
        const nestedNodes = queryIncludingRoot(element, "[data-asin]:not([data-asin=''])")
            .filter(node => node !== element)
            .slice(0, 65);
        const nestedOverflow = nestedNodes.length > 64;
        const nestedValues = nestedNodes.slice(0, 64).map(node => clean(node.getAttribute("data-asin"), 32)).filter(Boolean);
        const validAsin = value => /^[A-Z0-9]{10}$/i.test(value);
        let asin = "";
        let source = "";
        let status = "missing";

        if (ownAsin) {
            if (validAsin(ownAsin)) {
                asin = ownAsin.toUpperCase();
                source = "card data-asin";
                status = "validated-card-asin";
            } else {
                status = "invalid-card-asin";
            }
        } else if (element.getAttribute("data-component-type") === "s-search-result" && !nestedOverflow && nestedValues.length) {
            const uniqueNested = Array.from(new Set(nestedValues));
            const allValid = nestedValues.every(validAsin);
            if (allValid && uniqueNested.length === 1) {
                asin = uniqueNested[0].toUpperCase();
                source = "single unique nested ASIN in search-result card";
                status = "validated-unique-nested-asin";
            } else {
                status = "ambiguous-nested-asin";
            }
        } else if (nestedOverflow || nestedValues.length) {
            status = "ambiguous-nested-asin";
        }

        return {
            asin,
            source,
            status,
            url: asin ? `${location.origin}/dp/${asin}` : "",
            evidence: source ? [source, "ASIN matches the 10-character Amazon format"] : [status]
        };
    }

    function resolveAmazonTitle(element, titleNodes, imageNodes, cardIdentity, titleEvidenceTruncated = false) {
        const candidates = [];
        const addCandidate = (source, sourceElement, rawValue, href = "", semanticProductLink = false) => {
            if (!rawValue) return;
            const raw = clean(rawValue, 220);
            const normalized = normalizeAmazonTitle(raw);
            const rejectionReason = titleCandidateRejection(normalized, source, sourceElement);
            const needsLinkCorroboration = source === "product-link-text" && !semanticProductLink && !rejectionReason;
            candidates.push({
                source,
                sourceElementId: sourceElement ? elementId(sourceElement) : "",
                rawValue: raw,
                normalizedValue: normalized,
                href: href ? safeHref(href) : "",
                brandSemantic: hasBrandSemantic(sourceElement),
                eligible: !rejectionReason && !needsLinkCorroboration,
                resolution: rejectionReason ? "rejected-candidate" : needsLinkCorroboration ? "awaiting-title-corroboration" : "candidate",
                reason: rejectionReason || (needsLinkCorroboration ? "generic-link-needs-title-corroboration" : semanticProductLink ? "semantic-product-title-link" : "")
            });
        };

        for (const titleNode of titleNodes) addCandidate("product-title-descendant", titleNode, textOf(titleNode, 220));
        const allTitleLinks = safeQuery(element, "a[href]");
        const titleLinks = allTitleLinks.slice(0, MAX_TITLE_LINKS);
        if (allTitleLinks.length > titleLinks.length) titleEvidenceTruncated = true;
        for (const link of titleLinks) {
            const name = clean(link.getAttribute("aria-label") || link.getAttribute("title") || textOf(link, 180), 180);
            if (name) addCandidate("product-link-text", link, name, link.href, isSemanticProductLink(link, titleNodes, cardIdentity));
        }
        for (const image of imageNodes) {
            const alt = clean(image.getAttribute("alt"), 180);
            if (alt) addCandidate("product-image-alt", image, alt);
        }

        const initialEvidence = candidates.filter(candidate => candidate.eligible);
        for (const candidate of candidates) {
            if (candidate.resolution !== "awaiting-title-corroboration") continue;
            const corroborated = initialEvidence.some(other => other !== candidate && titlesCorroborate(candidate.normalizedValue, other.normalizedValue));
            if (corroborated) {
                candidate.eligible = true;
                candidate.resolution = "corroborated-product-link";
                candidate.reason = "product-link-text-agrees-with-title-source";
            } else {
                candidate.resolution = "rejected-candidate";
                candidate.reason = "generic-link-not-corroborated-as-product-title";
            }
        }

        const eligible = candidates.filter(candidate => candidate.eligible);
        const groups = [];
        for (const candidate of eligible) {
            let group = groups.find(item => titlesCorroborate(item.representative.normalizedValue, candidate.normalizedValue));
            if (!group) {
                group = { representative: candidate, candidates: [] };
                groups.push(group);
            }
            group.candidates.push(candidate);
            const rank = { "product-title-descendant": 4, "product-link-text": 3, "product-image-alt": 2 }[candidate.source] || 0;
            const previousRank = { "product-title-descendant": 4, "product-link-text": 3, "product-image-alt": 2 }[group.representative.source] || 0;
            if (rank > previousRank) group.representative = candidate;
        }

        const brandRelatedGroups = new Map();
        for (const shortGroup of groups) {
            for (const candidate of [...shortGroup.candidates]) {
                const longerGroup = groups.find(group => group !== shortGroup &&
                    groupHasIndependentCorroboration(group) && isBrandOnlyPrefixCandidate(candidate, group));
                if (!longerGroup) continue;

                candidate.eligible = false;
                candidate.resolution = "rejected-brand-metadata";
                candidate.reason = "short heading matches the leading brand token(s) of a longer independently corroborated product title";
                candidate.relatedTitle = longerGroup.representative.normalizedValue;
                shortGroup.candidates = shortGroup.candidates.filter(item => item !== candidate);
                brandRelatedGroups.set(candidate, longerGroup);
            }
        }
        const sourceRank = { "product-title-descendant": 4, "product-link-text": 3, "product-image-alt": 2 };
        for (const group of groups) {
            const remaining = group.candidates.filter(candidate => candidate.eligible);
            if (remaining.length) {
                group.representative = remaining.reduce((best, candidate) =>
                    (sourceRank[candidate.source] || 0) > (sourceRank[best.source] || 0) ? candidate : best
                );
            }
        }
        const titleGroups = groups.filter(group => group.candidates.some(candidate => candidate.eligible));

        const titleLinkMatchesAsin = candidate => {
            if (!cardIdentity.asin || !candidate.href) return false;
            try {
                const pathname = new URL(candidate.href, location.href).pathname;
                const match = pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/i);
                return Boolean(match && match[1].toUpperCase() === cardIdentity.asin);
            } catch (_) { return false; }
        };

        const ranked = titleGroups.map(group => {
            const uniqueElements = new Set(group.candidates.map(candidate => candidate.sourceElementId).filter(Boolean));
            const hasHeading = group.candidates.some(candidate => candidate.source === "product-title-descendant");
            const directAsinLink = group.candidates.some(candidate => candidate.source === "product-link-text" && titleLinkMatchesAsin(candidate));
            return { ...group, uniqueElementCount: uniqueElements.size, hasHeading, directAsinLink };
        }).sort((a, b) => {
            const score = group => (group.hasHeading ? 4 : 0) + (group.directAsinLink ? 3 : 0) + Math.min(group.uniqueElementCount, 3);
            return score(b) - score(a);
        });
        const groupIds = new Map(titleGroups.map((group, index) => [group, `title-${index + 1}`]));
        for (let index = 0; index < titleGroups.length; index++) {
            for (const candidate of titleGroups[index].candidates) candidate.candidateGroupId = `title-${index + 1}`;
        }
        for (const [candidate, relatedGroup] of brandRelatedGroups) {
            candidate.relatedCandidateGroupId = groupIds.get(relatedGroup) || "";
        }

        let title = "";
        let titleStatus = "unresolved";
        let titleConfidence = "none";
        let winner = null;
        if (ranked.length > 1) {
            titleStatus = "conflict";
            titleConfidence = "low";
        } else if (ranked.length === 1) {
            const candidateGroup = ranked[0];
            const enoughEvidence = candidateGroup.hasHeading || candidateGroup.directAsinLink || candidateGroup.uniqueElementCount >= 2;
            if (enoughEvidence) {
                winner = candidateGroup;
                title = candidateGroup.representative.normalizedValue;
                titleStatus = "resolved";
                titleConfidence = "high";
            } else {
                titleStatus = "unresolved";
                titleConfidence = "low";
            }
        }

        for (const candidate of candidates) {
            if (!candidate.eligible) continue;
            if (titleStatus === "conflict") {
                candidate.resolution = "conflicting-candidate";
                candidate.conflictReason = "distinct plausible title groups remain; no candidate was selected";
            }
            else if (winner?.candidates.includes(candidate)) candidate.resolution = "supports-selected-title";
            else if (winner) candidate.resolution = "conflicts-with-selected-title";
            else candidate.resolution = "unresolved-candidate";
        }

        return { title, titleStatus, titleConfidence, titleEvidence: candidates, titleEvidenceTruncated };
    }

    function productCardRecord(element, index) {
        const titleNode = element.querySelector("h2 a, [data-cy='title-recipe'] a, h2");
        const titleCandidates = safeQuery(element, "h2 a, [data-cy='title-recipe'] a, h2");
        const allImageNodes = safeQuery(element, "img");
        const imageNodes = allImageNodes.slice(0, MAX_IMAGES_PER_CARD);
        const productImage = element.querySelector("img.s-image");
        // Amazon can place the brand in a separate h2. Keep the visible linked
        // heading for presentation even if inference flags conflicting metadata.
        const linkedHeading = element.querySelector("a[href] h2, h2 a[href]");
        const imageUrl = productImage?.currentSrc || productImage?.getAttribute("src");
        const titleEvidenceTruncated = titleCandidates.length > MAX_TITLE_NODES || allImageNodes.length > MAX_IMAGES_PER_CARD;
        const images = imageNodes.map(image => ({
            alt: clean(image.getAttribute("alt"), 160),
            title: clean(image.getAttribute("title"), 100),
            loaded: Boolean(image.complete && image.naturalWidth > 0),
            naturalWidth: image.naturalWidth || 0,
            naturalHeight: image.naturalHeight || 0,
            renderedWidth: Math.round(image.getBoundingClientRect().width),
            renderedHeight: Math.round(image.getBoundingClientRect().height),
            hasTextMetadata: Boolean(clean(image.getAttribute("alt") || image.getAttribute("title")))
        }));
        const actions = safeQuery(element, "a[href], button, [role='button'], input[type='button'], input[type='submit']")
            .filter(action => !isIgnored(action) && isVisible(action))
            .slice(0, MAX_ACTIONS_PER_CARD)
            .map(action => ({
                elementId: elementId(action),
                role: nativeRole(action),
                name: accessibleName(action, textOf(action, 180)),
                href: action.matches("a[href]") ? safeHref(action.href) : ""
            }));
        const cardIdentity = amazonCardIdentity(element);
        const titleResolution = resolveAmazonTitle(
            element,
            titleCandidates.slice(0, MAX_TITLE_NODES),
            imageNodes,
            cardIdentity,
            titleEvidenceTruncated
        );
        const markerSelector = "[data-component-type*='sponsored' i], [data-ad-details], [aria-label*='sponsored' i], [class*='sponsored' i], [id*='sponsored' i], .puis-sponsored-label-text, .s-sponsored-label-text";
        const markers = queryIncludingRoot(element, markerSelector);
        const sponsoredEvidence = [];
        const strongSponsoredMarker = markers.some(marker =>
            marker.getAttribute("data-component-type")?.toLowerCase().includes("sponsored") ||
            marker.hasAttribute("data-ad-details") || /sponsored/i.test(`${marker.getAttribute("aria-label") || ""} ${marker.className} ${marker.id}`)
        );
        if (strongSponsoredMarker) sponsoredEvidence.push("Amazon sponsored marker attribute, label, or class");
        if (element.getAttribute("data-component-type")?.toLowerCase().includes("sponsored")) {
            sponsoredEvidence.push("card data-component-type indicates sponsored placement");
        }
        const cardText = textOf(element, 900);
        const hasTextCue = /\bsponsored\b|\badvertisement\b/i.test(cardText);
        const redirectEvidence = actions.some(action => /(?:\/sspa\/click|sponsored-ads|\/clk\/)/i.test(action.href));
        if (redirectEvidence) sponsoredEvidence.push("product action uses an Amazon advertising redirect; signal is not conclusive alone");
        const corroboratedSignals = Number(hasTextCue) + Number(redirectEvidence);
        const sponsored = strongSponsoredMarker || corroboratedSignals >= 2;
        const sponsoredStatus = sponsored ? "sponsored" : (hasTextCue || redirectEvidence) ? "uncertain" : "not-detected";
        const nestedAsins = queryIncludingRoot(element, "[data-asin]:not([data-asin=''])")
            .filter(node => node !== element)
            .map(node => clean(node.getAttribute("data-asin"), 20)).filter(Boolean).slice(0, 4);
        if (!sponsored && hasTextCue) sponsoredEvidence.push("sponsored wording in card text; may be product copy");
        const record = describeElement(element, false);
        const componentEvidence = [];
        if (element.getAttribute("data-component-type") === "s-search-result") componentEvidence.push("data-component-type=s-search-result");
        else componentEvidence.push("data-asin with product descendants");
        if (element.querySelector("[data-component-type='s-search-result']")) componentEvidence.push("nested search-result marker");
        if (titleNode) componentEvidence.push("product title descendant");
        if (element.querySelector(".a-price")) componentEvidence.push("price descendant");
        return {
            ...record,
            componentId: `product-card-${elementId(element)}`,
            role: "product-card",
            componentType: "product-card",
            evidence: componentEvidence,
            heuristic: true,
            heuristicConfidence: element.getAttribute("data-component-type") === "s-search-result" ? "high" : "medium",
            confidenceBasis: element.getAttribute("data-component-type") === "s-search-result"
                ? "Amazon result marker plus product descendants"
                : "ASIN marker plus product descendants",
            signals: sponsored ? ["sponsored-product"] : hasTextCue ? ["possible-sponsored-cue"] : [],
            sponsoredStatus,
            sponsoredConfidence: sponsored ? "high" : hasTextCue ? "low" : "none",
            sponsoredEvidence,
            amazon: {
                // Keep the compatibility ASIN field aligned with validated ownership.
                // Ambiguous nested ASINs remain available as evidence only.
                asin: cardIdentity.asin,
                nestedAsins,
                title: titleResolution.title,
                displayTitle: textOf(linkedHeading, 300) || titleResolution.title,
                titleStatus: titleResolution.titleStatus,
                titleConfidence: titleResolution.titleConfidence,
                titleEvidence: titleResolution.titleEvidence,
                titleEvidenceTruncated: titleResolution.titleEvidenceTruncated,
                titleHref: titleNode?.closest("a[href]") ? safeHref(titleNode.closest("a[href]").href) : "",
                canonicalProductUrl: cardIdentity.url,
                canonicalProductUrlStatus: cardIdentity.status,
                canonicalProductUrlEvidence: cardIdentity.evidence,
                imageUrl: imageUrl && /^https:\/\//i.test(imageUrl) ? safeHref(imageUrl) : "",
                reviewCountText: firstText(element, ["a[href*='customerReviews'] .s-underline-text", "[data-cy='reviews-block'] .s-underline-text"]),
                priceText: firstText(element, [".a-price .a-offscreen", ".a-price"]),
                ratingText: firstText(element, ["[aria-label*='out of 5' i]", ".a-icon-alt"]),
                sponsored,
                sponsoredStatus
            },
            images,
            actions,
            cardIndex: index
        };
    }

    function hasInteractiveDescendant(element) {
        return element.matches("button, input, select, textarea, [role='checkbox'], [role='radio']") ||
            element.querySelector("button, input, select, textarea, [role='checkbox'], [role='radio']") !== null;
    }

    function articleContext(element) {
        return element.closest("article, [role='article'], [itemtype*='Article' i], [class*='article-card' i], [class*='story-card' i], [class*='news-card' i], [class*='article-item' i], [class*='story-item' i]");
    }

    function hasArticleHeadline(element) {
        return Boolean(element.querySelector("h1, h2, h3, [itemprop='headline'], [class*='headline' i], [class*='article-title' i], [class*='story-title' i]"));
    }

    function isMeaningfulImage(element) {
        if (!element.matches("img") || isIgnored(element)) return false;
        const metadata = clean(element.getAttribute("alt") || element.getAttribute("aria-label") || element.getAttribute("title"), 180);
        return Boolean(metadata || element.hasAttribute("itemprop") || element.closest("figure, article, [role='article']"));
    }

    function articleBodyLength(element) {
        return textOf(element, 2400).length;
    }

    function excludedArticleSubtree(element) {
        const clue = `${element.id || ""} ${typeof element.className === "string" ? element.className : ""} ${element.getAttribute("role") || ""}`;
        return /advert|sponsor|recommend|related|trending|popular|comment|footer|navigation|breadcrumb|social|share/i.test(clue);
    }

    function excludedArticlePath(element, boundary) {
        let current = element;
        while (current) {
            if (excludedArticleSubtree(current) || current.matches?.("nav, aside, footer, [role='navigation']")) return true;
            if (current === boundary) break;
            current = current.parentElement;
        }
        return false;
    }

    // TOI interleaves inline story text, paragraph breaks and embedded widgets
    // inside its explicitly marked body. Keep inline links in the sentence.
    function markedArticleParagraphs(body) {
        const paragraphs = [];
        let paragraph = "";
        function flush() {
            const text = clean(paragraph, 2400);
            if (text && paragraphs.length < MAX_ARTICLE_PARAGRAPHS) paragraphs.push(text);
            paragraph = "";
        }
        function visit(node) {
            if (paragraphs.length >= MAX_ARTICLE_PARAGRAPHS) return;
            if (node.nodeType === Node.TEXT_NODE) {
                paragraph += node.nodeValue.slice(0, Math.max(0, 4800 - paragraph.length));
                return;
            }
            if (!(node instanceof Element) || isIgnored(node) || excludedArticleSubtree(node)) return;
            if (node.matches("br, .id-r-component.br")) { flush(); return; }
            if (node.matches("script, style, template, nav, aside, footer, figure, button, [hidden], [aria-hidden='true'], [data-ad], [id^='div-gpt-ad'], .vdo_embedd, .leadmedia, .js_tbl_readmore_btn")) return;
            if (node.matches(".cdatainfo") && /^(?:you can also check|also read)\s*:/i.test(textOf(node))) return;
            const block = node.matches("p, div, section");
            if (block) flush();
            for (const child of node.childNodes) visit(child);
            if (block) flush();
        }
        visit(body);
        flush();
        return paragraphs;
    }

    function articleParagraphs(body) {
        if (body.matches("[data-articlebody='1']")) return markedArticleParagraphs(body);
        const paragraphs = [];
        const nodes = safeQuery(body, "p, [itemprop='articleBody'] p, [class*='para' i], [class*='paragraph' i]");
        for (const node of nodes.slice(0, MAX_ARTICLE_PARAGRAPHS * 3)) {
            if (excludedArticlePath(node, body)) continue;
            const text = textOf(node, 2400);
            if (text.length >= 45 && !paragraphs.includes(text)) paragraphs.push(text);
            if (paragraphs.length >= MAX_ARTICLE_PARAGRAPHS) break;
        }
        // Some publishers (including known TOI layouts) render story paragraphs in
        // neutral DIVs. Use only direct block-like children and reject nested repeats.
        if (paragraphs.join("\n\n").length < 120) {
            for (const node of Array.from(body.children).slice(0, MAX_ARTICLE_PARAGRAPHS)) {
                if (excludedArticlePath(node, body) || node.matches("h1, h2, h3, nav, aside, footer, figure")) continue;
                const text = textOf(node, 2400);
                if (text.length >= 90 && !paragraphs.includes(text)) paragraphs.push(text);
            }
        }
        if (paragraphs.join("\n\n").length < 120) {
            const text = textOf(body, MAX_ARTICLE_TEXT);
            for (const line of text.split(/\n+/).map(value => clean(value, 2400)).filter(value => value.length >= 90).slice(0, MAX_ARTICLE_PARAGRAPHS)) {
                if (!excludedArticlePath(body, body) && !paragraphs.includes(line)) paragraphs.push(line);
            }
        }
        return paragraphs;
    }

    function extractArticles(root) {
        const model = window.AsterickPageModel;
        if (!model?.createArticleRecord) return { articles: [], components: [], truncated: false };
        const allBodies = queryIncludingRoot(root, ARTICLE_BODY_SELECTOR);
        const bodies = allBodies.slice(0, MAX_ARTICLE_CANDIDATES);
        const truncated = allBodies.length > bodies.length;
        const articles = [];
        const components = [];
        const seen = new Set();
        for (const body of bodies) {
            if (isIgnored(body) || !isVisible(body) || excludedArticleSubtree(body)) continue;
            if (bodies.some(other => other !== body && body.contains(other) && articleBodyLength(other) >= 120)) continue;
            const paragraphs = articleParagraphs(body);
            const articleText = paragraphs.join("\n\n");
            if (articleText.length < 120) continue;
            let shell = body;
            for (let depth = 0; depth < 6 && shell.parentElement; depth++) {
                const parent = shell.parentElement;
                if (parent.matches("main, [role='main'], article, [role='article'], [itemtype*='Article' i], #toi-article-container") || /article|story|news/i.test(`${parent.id} ${typeof parent.className === "string" ? parent.className : ""}`)) {
                    shell = parent;
                    if (parent.matches("main, [role='main']")) break;
                }
            }
            if (body.matches("[data-articlebody='1']")) {
                shell = body.closest("[id^='toi-article-container'], article, .innerbody") || shell;
            }
            if (seen.has(body) || articles.length >= MAX_ARTICLES) continue;
            seen.add(body);
            const headlineNode = safeQuery(shell, "h1, [itemprop='headline'], [class*='headline' i], [class*='article-title' i], [class*='story-title' i]")
                .find(node => textOf(node, 300));
            if (!headlineNode) continue;
            const headline = textOf(headlineNode, 300);
            if (articles.some(article => article.headline.toLowerCase() === headline.toLowerCase() ||
                (article.articleText.length > 240 && article.articleText.startsWith(articleText.slice(0, 240))))) continue;
            const headlineRecord = pageRecord(headlineNode) || {
                ...describeElement(headlineNode), componentId: `article-headline-${elementId(headlineNode)}`,
                role: "article-headline", componentType: "article-headline", evidence: ["headline associated with substantial article body"],
                heuristic: true, heuristicConfidence: "medium", confidenceBasis: "headline and article body share a structural ancestor"
            };
            headlineRecord.role = "article-headline";
            headlineRecord.componentType = "article-headline";
            headlineRecord.evidence = [...new Set([...(headlineRecord.evidence || []), "headline associated with substantial article body"])];
            headlineRecord.heuristicConfidence = "high";
            headlineRecord.confidenceBasis = headlineRecord.evidence.join("; ");
            components.push(headlineRecord);

            const bodyRecord = {
                ...describeElement(body), componentId: `article-content-${elementId(body)}`,
                text: clean(articleText),
                role: "article-content", componentType: "article-content", evidence: ["bounded paragraph text within article-body candidate", "headline shares article/story ancestor"],
                heuristic: true, heuristicConfidence: "medium", confidenceBasis: "article body selector and associated headline",
                articleMetadata: { headline, text: articleText.slice(0, MAX_ARTICLE_TEXT), paragraphCount: paragraphs.length }
            };
            components.push(bodyRecord);

            const images = safeQuery(body, "img").filter(isMeaningfulImage).slice(0, 20).map(image => {
                const figure = image.closest("figure");
                const caption = figure?.querySelector("figcaption") || image.parentElement?.querySelector("figcaption, [class*='caption' i]");
                const imageRecord = pageRecord(image);
                if (imageRecord) components.push(imageRecord);
                return {
                    componentId: imageRecord?.componentId || "",
                    alt: clean(image.getAttribute("alt"), 240),
                    title: clean(image.getAttribute("title"), 180),
                    src: safeHref(image.currentSrc || image.src || ""),
                    width: image.naturalWidth || 0,
                    height: image.naturalHeight || 0,
                    caption: textOf(caption, 500),
                    evidence: ["image element in article-body candidate", image.hasAttribute("alt") ? "alt attribute present" : "no alt text"]
                };
            });
            const captions = images.map(image => image.caption).filter(Boolean);
            const author = textOf(shell.querySelector("[rel='author'], [itemprop='author'], [class*='author' i]"), 240) || null;
            const publishedAt = clean(shell.querySelector("time[datetime], [itemprop='datePublished'], [property='article:published_time']")?.getAttribute("datetime") || textOf(shell.querySelector("time, [itemprop='datePublished']"), 100) || "", 100) || null;
            const articleId = `article-${elementId(body)}`;
            const article = model.createArticleRecord({
                articleId, headline, headlineComponentId: headlineRecord.componentId, articleText,
                paragraphs, contentComponentId: bodyRecord.componentId, images, captions, author,
                publishedAt, sourceUrl: safeHref(location.href), confidence: "medium",
                evidence: ["article body selector matched", "headline in nearby article/story shell", `${paragraphs.length} bounded paragraph blocks extracted`]
            });
            if (article) articles.push(article);
        }
        return { articles, components, truncated };
    }

    function pageCandidateSelector() {
        const selectors = isAmazon()
            ? [...AMAZON_PAGE_CANDIDATE_SELECTORS, ...GENERIC_PAGE_CANDIDATE_SELECTORS]
            : GENERIC_PAGE_CANDIDATE_SELECTORS;
        return selectors.join(",");
    }

    function pageRole(element) {
        const idClass = `${element.id || ""} ${typeof element.className === "string" ? element.className : ""}`;
        const role = nativeRole(element);
        const amazon = isAmazon();
        const searchInput = element.matches("input[type='search'], [role='searchbox'], input[aria-label*='search' i], form[aria-label*='search' i]") ||
            (amazon && element.matches("input[name='field-keywords'], #twotabsearchtextbox"));
        const selector = searchInput || element.matches("[role='search']") ||
            element.matches("form") && element.querySelector(amazon
                ? "input[type='search'], input[name='field-keywords'], #twotabsearchtextbox"
                : "input[type='search'], [role='searchbox']");
        if (selector) return { role: "search", confidence: "high", evidence: ["search input or search form"] };
        if (element.matches("form") && hasInteractiveDescendant(element)) {
            return { role: "form", confidence: "medium", evidence: ["form element containing interactive controls"] };
        }
        if (element.matches("nav, [role='navigation']") || (amazon && element.matches("#navbar, #nav-belt, #nav-main"))) {
            return { role: "navigation", confidence: "high", evidence: [amazon && element.matches("#navbar, #nav-belt, #nav-main") ? "navigation landmark or Amazon navigation id" : "semantic navigation landmark"] };
        }
        if (/filter|refinement|department|customer review|price range/i.test(`${idClass} ${element.getAttribute("aria-label") || ""}`) && hasInteractiveDescendant(element)) {
            return { role: "filter-group", confidence: "medium", evidence: ["filter or refinement clue", "interactive descendant"] };
        }
        const adClue = element.hasAttribute("data-ad") || element.hasAttribute("data-ad-details") ||
            /sponsored|advertisement|promoted|(^|[\s_-])ads?($|[\s_-])|advert/i.test(`${idClass} ${element.getAttribute("aria-label") || ""}`);
        if (adClue && element.children.length < 45) {
            return { role: "advertisement", confidence: "medium", evidence: ["advertisement/sponsored attribute, class, id, or label clue"] };
        }
        if (/banner|promo|deal|hero/i.test(idClass) && /limited time|deal of the day|shop now|great indian festival|mega sale|special offer|save up to/i.test(textOf(element, 380)) && element.children.length < 35) {
            return { role: "promotional-banner", confidence: "medium", evidence: ["promotion class/id and text clues"] };
        }
        if ((amazon && element.matches(".a-price, [class*='a-price']")) || element.matches("[aria-label*='price' i]")) {
            return { role: "price", confidence: "high", evidence: [amazon && element.matches(".a-price, [class*='a-price']") ? "Amazon price class" : "price aria-label"] };
        }
        if (element.matches("button, [role='button'], input:not([type='hidden']), select, textarea")) {
            return { role: "interactive-control", confidence: "high", evidence: ["native or ARIA interactive element"], nativeRole: role };
        }
        if (element.matches("a[href]") && accessibleName(element, textOf(element, 180))) {
            return { role: "link", confidence: element.hasAttribute("aria-label") || element.closest("h1, h2, h3, [itemprop='headline']") ? "high" : "medium", evidence: [element.hasAttribute("role") ? "explicit ARIA link/button semantics" : "native link with accessible name"], nativeRole: role };
        }
        if (element.matches("[role='alert'], [role='status'], [aria-live]") && textOf(element, 240)) {
            return { role: "notification", confidence: element.matches("[role='alert']") ? "high" : "medium", evidence: [element.matches("[role='alert']") ? "ARIA alert role" : "live status region with text"] };
        }
        if (element.matches("h1, h2, h3, [itemprop='headline'], [class*='headline' i], [class*='article-title' i], [class*='story-title' i]")) {
            const context = articleContext(element);
            const explicitHeadline = element.matches("[itemprop='headline'], [class*='headline' i], [class*='article-title' i], [class*='story-title' i]");
            if (context || explicitHeadline) return { role: "article-headline", confidence: explicitHeadline ? "high" : "medium", evidence: [context ? "heading inside article/story structure" : "explicit headline semantics or class"] };
            return { role: "heading", confidence: element.matches("h1") ? "high" : "medium", evidence: ["semantic heading outside a detected article structure"] };
        }
        if (element.matches("img") && isMeaningfulImage(element)) {
            return { role: "image", confidence: element.hasAttribute("alt") && clean(element.getAttribute("alt"), 180) ? "high" : "low", evidence: ["image element with available DOM metadata"] };
        }
        const articleLike = element.matches("article, [role='article'], [itemtype*='Article' i]") || /(?:article|story|news)[-_ ]?(?:card|item|content|body)/i.test(idClass);
        if (articleLike && hasArticleHeadline(element)) {
            const bodyLength = articleBodyLength(element);
            if (bodyLength >= 240 || element.querySelectorAll("p").length >= 2) {
                return { role: "article-content", confidence: "high", evidence: ["article structure with headline and substantial text content"] };
            }
            return { role: "news-card", confidence: "medium", evidence: ["article/story structure with headline"] };
        }
        if (element.matches("[class*='announcement' i], [class*='notice' i]") && textOf(element, 240)) {
            return { role: "notification", confidence: "medium", evidence: ["notice or announcement class with readable text"] };
        }
        if (element.matches("main, [role='main'], section, aside")) {
            if (element.matches("section") && !element.hasAttribute("aria-label") && !element.hasAttribute("aria-labelledby") && !/content|article|story|news/i.test(idClass)) return null;
            return { role: "content-region", confidence: "high", evidence: ["landmark or content section element"] };
        }
        if (element.matches("[role='region']") && accessibleName(element)) {
            return { role: "content-region", confidence: "high", evidence: ["named ARIA region"] };
        }
        return null;
    }

    function collectPageCandidates(root, cards) {
        const cardSet = new Set(cards);
        const found = new Set();
        const selector = pageCandidateSelector();
        let truncated = false;
        for (const element of queryIncludingRoot(root, selector)) {
            if (isIgnored(element) || !isVisible(element)) continue;
            if (isAmazon()) {
                const cardAncestor = element.closest(CARD_SELECTOR);
                if (cardAncestor && (cardSet.has(cardAncestor) || isCardLike(cardAncestor))) continue;
            }
            if (found.size >= MAX_CANDIDATES) { truncated = true; break; }
            found.add(element);
        }
        return { candidates: Array.from(found), truncated };
    }

    function pageRecord(element) {
        const detection = pageRole(element);
        if (!detection) return null;
        const textRoles = ["navigation", "advertisement", "notification", "promotional-banner", "price", "search", "form", "heading", "filter-group", "content-region", "article-headline", "article-content", "news-card", "link"].includes(detection.role);
        const record = describeElement(element, textRoles);
        if (detection.role === "link" && element.matches(DOCUMENT_LINK_SELECTOR)) {
            // A row can contain several identically named sets across subjects.
            // Keep its shared label separate from the visible anchor text.
            const cell = element.closest("td, th");
            const firstLink = cell?.querySelector("a[href]");
            if (firstLink && !cell.querySelector(PRIVATE_TEXT)) {
                const prefix = document.createRange();
                prefix.selectNodeContents(cell);
                prefix.setEndBefore(firstLink);
                const label = clean(prefix.toString(), 180).replace(/:\s*$/, "");
                if (label) record.linkContext = label;
            }
        }
        if (detection.role === "image") {
            record.imageMetadata = {
                alt: clean(element.getAttribute("alt"), 180),
                title: clean(element.getAttribute("title"), 120),
                src: safeHref(element.currentSrc || element.src || ""),
                width: Number(element.naturalWidth) || 0,
                height: Number(element.naturalHeight) || 0
            };
        }
        if (detection.role === "article-content" || detection.role === "news-card") {
            record.articleMetadata = {
                headline: textOf(element.querySelector("h1, h2, h3, [itemprop='headline'], [class*='headline' i], [class*='article-title' i], [class*='story-title' i]"), 220),
                text: textOf(element, 1200),
                linkCount: element.querySelectorAll("a[href]").length,
                imageCount: element.querySelectorAll("img").length
            };
        }
        return {
            ...record,
            componentId: `${detection.role}-${elementId(element)}`,
            role: detection.role,
            componentType: detection.role,
            evidence: detection.evidence,
            heuristic: true,
            heuristicConfidence: detection.confidence || "low",
            confidenceBasis: detection.evidence.join("; ")
        };
    }

    function inspectLatestReport() {
        const report = window.__ASTERICK_PAGE_SCANNER__?.lastReport;
        if (!report) {
            console.warn("[Asterick Scanner] No scan report is available yet.");
            return null;
        }
        const productCards = report.components.filter(component => component.role === "product-card");
        console.group(`[Asterick Scanner ${report.scannerVersion}] Full report — ${report.page.hostname}`);
        console.log("Report summary:", {
            page: report.page,
            reason: report.reason,
            scannedAt: report.scannedAt,
            classification: report.classification,
            imageInterpretation: report.imageInterpretation,
            metrics: report.metrics
        });
        console.log("All component records:", report.components);
        console.log("Product-card records:", productCards);
        console.log("Copy JSON: copy(JSON.stringify(window.__ASTERICK_PAGE_SCANNER__.getLastReport(), null, 2))");
        console.groupEnd();
        return report;
    }

    function logInitialSummary(report) {
        console.groupCollapsed(`[Asterick Scanner ${VERSION}] ${report.page.hostname} — ${report.metrics.classifiedComponents} components`);
        console.log("Initial scan summary:", report.metrics);
        console.info("Inspect full component and product-card records with: window.__ASTERICK_PAGE_SCANNER__.inspect()");
        console.groupEnd();
    }

    function isNestedDuplicate(element, role, accepted) {
        let parent = element.parentElement;
        while (parent) {
            const parentRole = accepted.get(parent);
            if (parentRole && parentRole === role) return true;
            if (role === "interactive-control" && ["navigation", "content-region", "advertisement", "promotional-banner", "news-card", "article-content"].includes(parentRole)) return true;
            if (role === "content-region" && parent.matches("main, [role='main'], article, [role='article'], section, aside, [role='region']")) return true;
            if (role === "interactive-control" && parent.matches("button, [role='button'], a[role='button']")) return true;
            parent = parent.parentElement;
        }
        return false;
    }

    function scan(options = {}) {
        const started = performance.now();
        // Keep the report schema without reading the sensitive page.
        const blocked = suspended();
        const root = blocked ? document.createDocumentFragment() : options.root || document;
        const cardResult = getProductCards(root);
        const cards = cardResult.cards;
        const cardRecords = cards.map(productCardRecord);
        const candidateResult = collectPageCandidates(root, cards);
        const candidates = candidateResult.candidates;
        const articleExtraction = extractArticles(root);
        const pageComponents = [];
        const accepted = new Map();
        let pageControls = 0;
        let pageControlsTruncated = false;
        let ignored = 0;
        for (const element of candidates) {
            const record = pageRecord(element);
            if (!record) { ignored++; continue; }
            if (isNestedDuplicate(element, record.role, accepted)) { ignored++; continue; }
            if (record.role === "interactive-control" && ++pageControls > MAX_PAGE_CONTROLS) {
                pageControlsTruncated = true;
                ignored++;
                continue;
            }
            accepted.set(element, record.role);
            pageComponents.push(record);
        }
        const mergedComponents = [...cardRecords, ...pageComponents, ...articleExtraction.components];
        const uniqueComponents = Array.from(new Map(mergedComponents.map(component => [component.componentId, component])).values());
        const preLimitCount = uniqueComponents.length;
        const components = uniqueComponents
            .sort((a, b) => (a.geometry.y - b.geometry.y) || (a.geometry.x - b.geometry.x))
            .slice(0, MAX_COMPONENTS);
        const roleCounts = Object.create(null);
        for (const component of components) roleCounts[component.role] = (roleCounts[component.role] || 0) + 1;
        const durationMs = Math.round((performance.now() - started) * 10) / 10;
        if (options.reason === "dynamic-content-update") lastDynamicDurationMs = durationMs;
        const pageRepresentation = window.AsterickPageModel?.buildPageRepresentation(
            { url: location.origin, hostname: location.hostname, siteFamily: isAmazon() ? "amazon" : "generic" },
            components,
            articleExtraction.articles
        ) || null;

        const report = {
            scannerVersion: VERSION,
            classification: "heuristic; no AI model used",
            imageInterpretation: "Image fields are DOM metadata only; no visual image understanding or OCR is performed.",
            page: {
                url: location.origin,
                hostname: location.hostname,
                siteFamily: isAmazon() ? "amazon" : "generic"
            },
            reason: clean(options.reason || "manual", 80),
            scannedAt: new Date().toISOString(),
            metrics: {
                productCards: cardRecords.length,
                pageCandidates: candidates.length,
                classifiedComponents: components.length,
                ignoredCandidates: ignored,
                observerDirtyRootCount: Number(options.observerDirtyRootCount) || 0,
                observerScanCount,
                observerMutationBatchCount,
                ignoredMutationCount,
                lastDynamicDurationMs: Math.round(lastDynamicDurationMs * 10) / 10,
                duplicateComponentCount: mergedComponents.length - uniqueComponents.length,
                duplicateProductCount: pageRepresentation?.products?.reduce((count, product) => count + Math.max(0, product.occurrenceCount - 1), 0) || 0,
                articleCount: articleExtraction.articles.length,
                truncated: {
                    productCards: cardResult.truncated,
                    pageCandidates: candidateResult.truncated,
                    pageControls: pageControlsTruncated,
                    components: preLimitCount > MAX_COMPONENTS,
                    articles: articleExtraction.truncated || articleExtraction.articles.length >= MAX_ARTICLES
                },
                roleCounts,
                durationMs,
                scrollY: Math.round(window.scrollY),
                viewport: { width: window.innerWidth, height: window.innerHeight }
            },
            components,
            articles: articleExtraction.articles,
            pageRepresentation
        };
        window.__ASTERICK_PAGE_SCANNER__.lastReport = report;
        if (blocked) return report;
        if (options.logSummary) logInitialSummary(report);
        window.dispatchEvent(new CustomEvent("asterick:page-scan-complete", { detail: report }));
        return report;
    }

    function isAsterickGenerated(element) {
        if (!(element instanceof Element)) return false;
        return Boolean(element.closest("#asterick-host, [data-asterick-owned]"));
    }

    function mutationMayAffectReport(mutation) {
        const target = mutation.target.nodeType === Node.ELEMENT_NODE ? mutation.target : mutation.target.parentElement;
        if (!target || isIgnored(target) || isAsterickGenerated(target)) return false;
        if (mutation.type === "attributes") {
            const target = mutation.target;
            const inCard = target.matches(CARD_SELECTOR) || target.closest(CARD_SELECTOR);
            if (mutation.attributeName === "href") return target.matches("a");
            if (mutation.attributeName === "class") {
                const oldTokens = new Set(String(mutation.oldValue || "").split(/\s+/).filter(token => token && !/^asterick-/i.test(token)));
                const newTokens = new Set(String(target.getAttribute("class") || "").split(/\s+/).filter(token => token && !/^asterick-/i.test(token)));
                const changedTokens = [...oldTokens].filter(token => !newTokens.has(token)).concat([...newTokens].filter(token => !oldTokens.has(token)));
                return changedTokens.some(token => /filter|refin|sponsor|advert|banner|promo|deal|hero|price|search-result|nav|article|story|headline|news/i.test(token));
            }
            if (mutation.attributeName === "data-asin") return Boolean(inCard);
            if (mutation.attributeName === "data-component-type") {
                return Boolean(inCard || /sponsored|s-search-result|banner/i.test(target.getAttribute("data-component-type") || ""));
            }
            if (["data-ad", "data-ad-details"].includes(mutation.attributeName)) {
                return Boolean(inCard || target.hasAttribute(mutation.attributeName) || mutation.oldValue !== null);
            }
            if (["alt", "src", "title"].includes(mutation.attributeName)) {
                return Boolean(inCard || target.matches("img") && (articleContext(target) || target.closest("figure")));
            }
            if (mutation.attributeName === "aria-label") {
                const label = `${mutation.oldValue || ""} ${target.getAttribute("aria-label") || ""}`;
                return Boolean(inCard || target.matches("input, button, select, textarea, [role], nav, main") || /filter|refinement|sponsored|advert|price|search|navigation|banner/i.test(label));
            }
            return Boolean(inCard);
        }
        if (mutation.type === "characterData") {
            const target = mutation.target.parentElement;
            if (!target || isAsterickGenerated(target)) return false;
            if (target.closest(DOCUMENT_LINK_SELECTOR) || target.closest("td, th")?.querySelector(DOCUMENT_LINK_SELECTOR)) return true;
            return Boolean(target.closest(CARD_SELECTOR) || target.closest(ARTICLE_BODY_SELECTOR) || target.closest("[role='alert'], [role='region'], [role='search'], [role='navigation'], main, nav, article, section, aside, [class*='banner'], [class*='promo'], [class*='deal'], [class*='hero']"));
        }
        if (mutation.type === "childList") {
            const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
            if (target?.closest(DOCUMENT_LINK_SELECTOR) || target?.closest("td, th")?.querySelector(DOCUMENT_LINK_SELECTOR)) return true;
            for (const node of [...mutation.addedNodes, ...mutation.removedNodes]) {
                if (node instanceof Element && !isAsterickGenerated(node) &&
                    (node.matches(DOCUMENT_LINK_SELECTOR) || node.querySelector(DOCUMENT_LINK_SELECTOR))) return true;
            }
            if (target && (target.matches(CARD_SELECTOR) || target.closest(CARD_SELECTOR))) return true;
            if (target?.closest?.(ARTICLE_BODY_SELECTOR)) return true;
            if (target && target.matches("[role='alert'], [role='status'], [aria-live], [role='region'], [role='search'], [role='navigation'], main, nav, article, section, aside, form, [class*='announcement' i], [class*='notice' i], [class*='banner'], [class*='promo'], [class*='deal'], [class*='hero']")) return true;
            for (const node of mutation.addedNodes || []) {
                if (!(node instanceof Element) || isAsterickGenerated(node)) continue;
                if (node.matches(CARD_SELECTOR) || safeQuery(node, CARD_SELECTOR).length) return true;
                if (node.matches("main, [role='main'], nav, [role='navigation'], article, [role='article'], section, aside, form, [role='region'], [role='status'], [aria-live], [class*='announcement' i], [class*='notice' i], h1, h2, h3, [itemprop='headline'], [class*='headline' i], [class*='story' i], [class*='news' i], figure, img, input, button, select, textarea, [role='button'], [aria-label], [data-ad], [data-component-type*='sponsored']")) return true;
                if (safeQuery(node, "main, [role='main'], nav, [role='navigation'], article, [role='article'], section, aside, form, [role='region'], [role='status'], [aria-live], [class*='announcement' i], [class*='notice' i], h1, h2, h3, [itemprop='headline'], [class*='headline' i], [class*='story' i], [class*='news' i], figure, [data-ad], [data-component-type*='sponsored']").length) return true;
            }
        }
        return false;
    }

    function rememberDirtyRoot(mutation) {
        const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
        if (!target || isAsterickGenerated(target) || pendingMutationRoots.size >= MAX_PENDING_ROOTS) return;
        const card = target.closest(CARD_SELECTOR);
        const structural = target.closest(`${ARTICLE_BODY_SELECTOR}, main, [role='main'], nav, [role='navigation'], article, section, aside, form, [role='region']`);
        pendingMutationRoots.add(card || structural || target);
    }

    function flushObservedScan() {
        clearTimeout(scanTimer);
        clearTimeout(scanMaxTimer);
        scanTimer = null;
        scanMaxTimer = null;
        const dirtyRootCount = pendingMutationRoots.size;
        pendingMutationRoots = new Set();
        // Full snapshots remain the safe behavior for this milestone. The bounded set
        // of affected roots is retained as a clean seam for a later incremental scanner.
        observerScanCount++;
        observerMutationBatchCount++;
        scan({ reason: "dynamic-content-update", observerDirtyRootCount: dirtyRootCount });
    }

    function scheduleObservedScan(mutations) {
        for (const mutation of mutations) rememberDirtyRoot(mutation);
        clearTimeout(scanTimer);
        scanTimer = setTimeout(flushObservedScan, OBSERVER_DEBOUNCE_MS);
        if (!scanMaxTimer) scanMaxTimer = setTimeout(flushObservedScan, OBSERVER_MAX_WAIT_MS);
    }

    function start() {
        if (!document.body) return requestAnimationFrame(start);
        try {
            scan({ reason: "initial-page-load", logSummary: true });
        } catch (error) {
            console.error("Asterick page scanner initial scan failed:", error);
        }
        try {
            observer?.disconnect();
            if (rail || youtube) return;
            observer = new MutationObserver(mutations => {
                const relevant = mutations.filter(mutationMayAffectReport);
                if (relevant.length) scheduleObservedScan(relevant);
            });
            observer.observe(document.body, {
                childList: true,
                subtree: true,
                characterData: true,
                attributes: true,
                attributeFilter: ["alt", "aria-label", "class", "data-ad", "data-ad-details", "data-asin", "data-component-type", "href", "src", "title"],
                attributeOldValue: true
            });
        } catch (error) {
            console.error("Asterick page scanner observer setup failed:", error);
        } finally {
            if (!scannerInitializationResolved) {
                scannerInitializationResolved = true;
                resolveScannerInitialization();
            }
        }
    }

    let cachedReport = null;
    window.__ASTERICK_PAGE_SCANNER__ = {
        version: VERSION,
        suspended,
        scan,
        inspect: inspectLatestReport,
        ready: scannerInitialization,
        getLastReport: () => window.__ASTERICK_PAGE_SCANNER__.lastReport || null,
        stop: () => { clearTimeout(scanTimer); clearTimeout(scanMaxTimer); pendingMutationRoots.clear(); observer?.disconnect(); observer = null; },
        get lastReport() { return suspended() ? null : cachedReport; },
        set lastReport(report) { cachedReport = report; }
    };

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (message?.type !== "ASTERICK_RUN_PAGE_SCAN" && message?.type !== "ASTERICK_GET_PAGE_SCAN") return false;

        scannerInitialization.then(() => {
            try {
                if (message.type === "ASTERICK_RUN_PAGE_SCAN") {
                    sendResponse({ success: true, report: scan({ reason: "extension-request" }) });
                } else {
                    sendResponse({ success: true, report: window.__ASTERICK_PAGE_SCANNER__.getLastReport() || scan() });
                }
            } catch (error) {
                sendResponse({ success: false, error: error?.message || String(error) });
            }
        });
        return true;
    });

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
    else start();
})();
