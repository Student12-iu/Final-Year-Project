
/* ==========================================================
   ASTERICK — WHOLE-PAGE SEMANTIC + VISUAL EXTRACTOR
   ========================================================== */

(() => {
    "use strict";

    const registry = new Map();
    const idsByElement = new WeakMap();

    const MAX_DOM_NODES = 8000;
    const MAX_TEXT_BLOCKS = 26;
    const MAX_VISUAL_BLOCKS = 12;
    const MAX_VISIBLE_BLOCKS = 10;

    let nextId = 1;

    const SEMANTIC_TAGS = new Set([
        "h1", "h2", "h3", "h4", "h5", "h6",
        "p", "a", "button", "li", "td", "th",
        "label", "input", "textarea", "select",
        "summary", "figcaption", "article"
    ]);

    const IGNORE_TAGS = new Set([
        "SCRIPT", "STYLE", "NOSCRIPT", "META",
        "LINK", "HEAD", "TITLE", "TEMPLATE",
        "PATH"
    ]);


    function cleanText(value) {
        return String(value || "")
            .replace(/\u00a0/g, " ")
            .replace(/\s+/g, " ")
            .trim();
    }


    function getId(element) {
        let id = idsByElement.get(element);

        if (!id) {
            id = "ast_" + nextId++;
            idsByElement.set(element, id);
        }

        return id;
    }


    function directText(element) {
        let result = "";

        for (const node of element.childNodes) {
            if (node.nodeType === Node.TEXT_NODE) {
                result += " " + node.nodeValue;
            }
        }

        return cleanText(result);
    }


    function isVisible(element) {
        if (!(element instanceof Element)) return false;
        if (element.closest("#asterick-host")) return false;

        const style = getComputedStyle(element);

        if (
            style.display === "none" ||
            style.visibility === "hidden" ||
            Number(style.opacity) === 0
        ) {
            return false;
        }

        const rect = element.getBoundingClientRect();

        return rect.width > 0 && rect.height > 0;
    }


    function getRole(element, style, rect) {
        const tag = element.tagName.toLowerCase();

        if (
            tag === "img" ||
            tag === "picture" ||
            element.getAttribute("role") === "img"
        ) {
            return "image";
        }

        if (
            style.backgroundImage &&
            style.backgroundImage !== "none" &&
            rect.width >= 180 &&
            rect.height >= 70 &&
            rect.width * rect.height <
                window.innerWidth * window.innerHeight * 1.5
        ) {
            return "visual-region";
        }

        const role = element.getAttribute("role");

        if (role) return role;

        if (/^h[1-6]$/.test(tag)) return "heading";
        if (tag === "p") return "paragraph";
        if (tag === "a") return "link";
        if (tag === "button") return "button";
        if (tag === "li") return "list-item";

        if (tag === "td" || tag === "th") {
            return "table-cell";
        }

        if (
            tag === "input" ||
            tag === "textarea" ||
            tag === "select"
        ) {
            return "form-control";
        }

        if (tag === "label") return "label";
        if (tag === "article") return "article";

        return "text-block";
    }


    function getContext(element) {
        let current = element.parentElement;

        for (let depth = 0; depth < 5 && current; depth++) {
            if (
                current.matches(
                    "article, main, section, nav, aside, form"
                )
            ) {
                const heading =
                    current.querySelector("h1, h2, h3");

                if (heading && heading !== element) {
                    return cleanText(heading.innerText)
                        .slice(0, 100);
                }
            }

            current = current.parentElement;
        }

        return cleanText(document.title).slice(0, 100);
    }


    function getElementText(element, role) {
        const tag = element.tagName.toLowerCase();

        if (tag === "img") {
            return cleanText(
                element.getAttribute("alt") ||
                element.getAttribute("aria-label") ||
                element.getAttribute("title") ||
                ""
            ) || "[Image; inspect screenshot for visual content]";
        }

        if (
            tag === "input" ||
            tag === "textarea" ||
            tag === "select"
        ) {
            return cleanText(
                element.getAttribute("aria-label") ||
                element.getAttribute("placeholder") ||
                element.getAttribute("title") ||
                element.value ||
                ""
            );
        }

        if (tag === "div" || tag === "span") {
            return directText(element);
        }

        const text = cleanText(
            element.innerText ||
            element.textContent ||
            element.getAttribute("aria-label") ||
            element.getAttribute("title") ||
            ""
        );

        if (text) return text;

        if (role === "visual-region") {
            return "[Background image or visual banner]";
        }

        return "";
    }


    function getSafeHref(element) {
        if (!(element instanceof HTMLAnchorElement)) {
            return "";
        }

        try {
            const url = new URL(element.href);
            return url.origin + url.pathname;
        } catch {
            return "";
        }
    }


    function getPageCoordinates(rect) {
        return {
            x: Math.round(rect.left),
            y: Math.round(rect.top),
            documentY: Math.round(rect.top + window.scrollY),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            inViewport:
                rect.bottom > 0 &&
                rect.right > 0 &&
                rect.top < window.innerHeight &&
                rect.left < window.innerWidth
        };
    }


    function isUsefulCandidate(element, role, text, rect) {
        const tag = element.tagName.toLowerCase();

        if (IGNORE_TAGS.has(element.tagName)) return false;
        if (element.closest("#asterick-host")) return false;
        if (!text) return false;

        if (role === "image" || role === "visual-region") {
            return (
                rect.width >= 65 &&
                rect.height >= 45 &&
                rect.width * rect.height <
                    window.innerWidth *
                    window.innerHeight * 2
            );
        }

        if (
            tag === "div" ||
            tag === "span"
        ) {
            return text.length >= 8 && text.length <= 350;
        }

        if (
            role === "button" ||
            role === "link" ||
            role === "form-control"
        ) {
            return text.length <= 500;
        }

        return text.length >= 2 && text.length <= 1400;
    }


    function refreshRegistry() {
        if (!document.body) return [];

        const nodes = Array.from(
            document.body.querySelectorAll("*")
        ).slice(0, MAX_DOM_NODES);

        const candidates = [];

        for (const element of nodes) {
            try {
                if (!isVisible(element)) continue;

                const style = getComputedStyle(element);
                const rect = element.getBoundingClientRect();

                /*
                 * Avoid scanning every decorative wrapper.
                 * Semantic nodes, labelled nodes, images and
                 * meaningful background-image regions are kept.
                 */
                const tag = element.tagName.toLowerCase();

                const isPotentialVisualRegion =
                    style.backgroundImage &&
                    style.backgroundImage !== "none" &&
                    rect.width >= 180 &&
                    rect.height >= 70 &&
                    rect.width * rect.height <
                        window.innerWidth *
                        window.innerHeight * 1.5;

                const isPotentialTextContainer =
                    (tag === "div" || tag === "span") &&
                    directText(element).length >= 8;

                const isSemantic =
                    SEMANTIC_TAGS.has(tag) ||
                    element.hasAttribute("aria-label") ||
                    element.hasAttribute("role") ||
                    element.hasAttribute("alt");

                if (
                    !isPotentialVisualRegion &&
                    !isPotentialTextContainer &&
                    !isSemantic
                ) {
                    continue;
                }

                const role = getRole(element, style, rect);
                const text = getElementText(element, role);

                if (
                    !isUsefulCandidate(element, role, text, rect)
                ) {
                    continue;
                }

                const id = getId(element);

                const candidate = {
                    id,
                    element,
                    type: role,
                    tag,
                    text: text.slice(0, 700),
                    context: getContext(element),
                    href: getSafeHref(element),
                    ariaLabel: cleanText(
                        element.getAttribute("aria-label") || ""
                    ).slice(0, 100),
                    alt: cleanText(
                        element.getAttribute("alt") || ""
                    ).slice(0, 120),
                    layout: getPageCoordinates(rect)
                };

                registry.set(id, candidate);
                candidates.push(candidate);
            } catch (error) {
                console.debug(
                    "Asterick skipped a page element:",
                    error
                );
            }
        }

        return candidates;
    }


    function getTaskTokens(task) {
        const ignored = new Set([
            "the", "and", "for", "with", "from",
            "this", "that", "find", "show", "please",
            "what", "are", "you", "want", "need",
            "where", "how", "can", "get", "about",
            "to", "of", "in", "on", "a", "an", "is"
        ]);

        return cleanText(task)
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter(token =>
                token.length >= 2 &&
                !ignored.has(token)
            )
            .slice(0, 18);
    }


    function candidateScore(candidate, tokens) {
        const searchable = (
            candidate.text + " " +
            candidate.context + " " +
            candidate.href + " " +
            candidate.alt
        ).toLowerCase();

        let score = 0;

        for (const token of tokens) {
            if (searchable.includes(token)) {
                score += 12;
            }
        }

        const bonuses = {
            heading: 6,
            button: 5,
            link: 5,
            "form-control": 5,
            article: 4,
            paragraph: 3,
            "table-cell": 3,
            image: 2,
            "visual-region": 2
        };

        score += bonuses[candidate.type] || 1;

        if (candidate.layout.inViewport) {
            score += 3;
        }

        return score;
    }


    function evenlySpread(items, limit) {
        if (items.length <= limit) return items;

        const sorted = [...items].sort(
            (a, b) =>
                a.layout.documentY - b.layout.documentY
        );

        const result = [];
        const used = new Set();

        for (let i = 0; i < limit; i++) {
            const index = Math.round(
                i * (sorted.length - 1) /
                Math.max(1, limit - 1)
            );

            const item = sorted[index];

            if (item && !used.has(item.id)) {
                used.add(item.id);
                result.push(item);
            }
        }

        return result;
    }


    function toModelCandidate(candidate) {
        return {
            id: candidate.id,
            type: candidate.type,
            text: candidate.text.slice(0, 230),
            context: candidate.context,
            href: candidate.href,
            ariaLabel: candidate.ariaLabel,
            alt: candidate.alt,
            layout: candidate.layout
        };
    }


    function extractPage(task = "") {
        const all = refreshRegistry();
        const tokens = getTaskTokens(task);

        const textItems = all.filter(item =>
            item.type !== "image" &&
            item.type !== "visual-region"
        );

        const visualItems = all.filter(item =>
            item.type === "image" ||
            item.type === "visual-region"
        );

        const chosenText = textItems
            .map(item => ({
                item,
                score: candidateScore(item, tokens)
            }))
            .sort((a, b) => b.score - a.score)
            .slice(0, MAX_TEXT_BLOCKS)
            .map(entry => entry.item);

        /*
         * Visual candidates are selected from across the page,
         * not only from the current viewport.
         */
        const chosenVisual = evenlySpread(
            visualItems,
            MAX_VISUAL_BLOCKS
        );

        const candidates = [
            ...chosenText,
            ...chosenVisual
        ].map(toModelCandidate);

        const page = {
            title: cleanText(document.title).slice(0, 160),
            url: location.origin + location.pathname,
            hostname: location.hostname,
            language:
                document.documentElement.lang || "unknown",
            description: cleanText(
                document.querySelector(
                    'meta[name="description"]'
                )?.content || ""
            ).slice(0, 200)
        };

        const pageHeight = Math.max(
            document.documentElement.scrollHeight,
            document.body?.scrollHeight || 0
        );

        const result = {
            page,
            pageHeight,
            viewportHeight: window.innerHeight,
            viewportWidth: window.innerWidth,
            scrollY: window.scrollY,
            totalCandidates: all.length,
            candidates
        };

        console.log("ASTERICK WHOLE-PAGE EXTRACTION", {
            page: page.title,
            totalCandidates: all.length,
            modelCandidates: candidates.length,
            pageHeight,
            viewportHeight: window.innerHeight
        });

        return result;
    }


    function getPageInfo() {
        return {
            pageHeight: Math.max(
                document.documentElement.scrollHeight,
                document.body?.scrollHeight || 0
            ),
            viewportHeight: window.innerHeight,
            viewportWidth: window.innerWidth,
            scrollY: window.scrollY,
            maxScroll: Math.max(
                0,
                Math.max(
                    document.documentElement.scrollHeight,
                    document.body?.scrollHeight || 0
                ) - window.innerHeight
            )
        };
    }


    function getVisibleCandidates() {
        const all = refreshRegistry();

        const visible = all
            .filter(candidate => {
                const element = candidate.element;
                if (!element.isConnected) return false;

                const rect = element.getBoundingClientRect();

                return (
                    rect.bottom > 0 &&
                    rect.right > 0 &&
                    rect.top < window.innerHeight &&
                    rect.left < window.innerWidth
                );
            })
            .map(candidate => {
                const rect =
                    candidate.element.getBoundingClientRect();

                return {
                    ...toModelCandidate(candidate),
                    layout: {
                        x: Math.round(rect.left),
                        y: Math.round(rect.top),
                        width: Math.round(rect.width),
                        height: Math.round(rect.height),
                        xPercent: Math.round(
                            rect.left / window.innerWidth * 100
                        ),
                        yPercent: Math.round(
                            rect.top / window.innerHeight * 100
                        ),
                        documentY: Math.round(
                            rect.top + window.scrollY
                        )
                    }
                };
            });

        const visual = visible.filter(item =>
            item.type === "image" ||
            item.type === "visual-region"
        );

        const text = visible.filter(item =>
            item.type !== "image" &&
            item.type !== "visual-region"
        );

        return [
            ...text.slice(0, 6),
            ...visual.slice(0, 4)
        ].slice(0, MAX_VISIBLE_BLOCKS);
    }


    function buildTextMap(root) {
        const walker = document.createTreeWalker(
            root,
            NodeFilter.SHOW_TEXT
        );

        let normalized = "";
        const positions = [];

        let node;

        while ((node = walker.nextNode())) {
            const text = node.nodeValue || "";

            for (let i = 0; i < text.length; i++) {
                const character = text[i];

                if (/\s/.test(character)) {
                    if (
                        normalized.length &&
                        normalized[normalized.length - 1] !== " "
                    ) {
                        normalized += " ";
                        positions.push({
                            node,
                            start: i,
                            end: i + 1
                        });
                    }

                    continue;
                }

                normalized += character.toLowerCase();

                positions.push({
                    node,
                    start: i,
                    end: i + 1
                });
            }
        }

        return {
            normalized,
            positions
        };
    }


    function findTextRange(root, phrase) {
        if (!root || !phrase || !root.isConnected) {
            return null;
        }

        const target = cleanText(phrase)
            .toLowerCase()
            .replace(/\s+/g, " ");

        if (!target) return null;

        const map = buildTextMap(root);
        const index = map.normalized.indexOf(target);

        if (index < 0) return null;

        const start = map.positions[index];
        const end = map.positions[
            index + target.length - 1
        ];

        if (!start || !end) return null;

        try {
            const range = document.createRange();

            range.setStart(start.node, start.start);
            range.setEnd(end.node, end.end);

            return range;
        } catch {
            return null;
        }
    }


    function removeHighlights() {
        if (
            typeof CSS !== "undefined" &&
            CSS.highlights
        ) {
            CSS.highlights.delete(
                "asterick-ai-highlight"
            );
        }

        document
            .querySelectorAll(
                ".asterick-ai-element-highlight"
            )
            .forEach(element => {
                element.classList.remove(
                    "asterick-ai-element-highlight"
                );
            });
    }


    function applyAIResults(importantBlocks = []) {
        removeHighlights();

        if (!Array.isArray(importantBlocks)) {
            return {
                highlighted: 0,
                skipped: 0
            };
        }

        const selected = importantBlocks
            .filter(item =>
                Number(item.importance || 0) >= 50 ||
                Number(item.relevance || 0) >= 60
            )
            .sort((a, b) =>
                Math.max(
                    Number(b.relevance || 0),
                    Number(b.importance || 0)
                ) -
                Math.max(
                    Number(a.relevance || 0),
                    Number(a.importance || 0)
                )
            )
            .slice(0, 12);

        const canHighlightText =
            typeof CSS !== "undefined" &&
            CSS.highlights &&
            typeof Highlight !== "undefined";

        const highlight = canHighlightText
            ? new Highlight()
            : null;

        let highlighted = 0;
        let skipped = 0;

        for (const item of selected) {
            const candidate = registry.get(item.id);

            if (
                !candidate ||
                !candidate.element.isConnected
            ) {
                skipped++;
                continue;
            }

            const phrase = cleanText(item.evidence || "");

            /*
             * The exact phrase is highlighted when it exists
             * in DOM text. An image-only text target instead
             * receives an outline around the image/banner.
             */
            const range = phrase
                ? findTextRange(candidate.element, phrase)
                : null;

            if (range && highlight) {
                highlight.add(range);
                highlighted++;
                continue;
            }

            if (
                candidate.type === "image" ||
                candidate.type === "visual-region" ||
                candidate.type === "button" ||
                candidate.type === "link" ||
                candidate.type === "form-control"
            ) {
                candidate.element.classList.add(
                    "asterick-ai-element-highlight"
                );

                highlighted++;
            } else {
                skipped++;
            }
        }

        if (highlight && highlight.size > 0) {
            CSS.highlights.set(
                HIGHLIGHT_NAME,
                highlight
            );
        }

        const result = {
            highlighted,
            skipped,
            selected: selected.length
        };

        console.log("ASTERICK HIGHLIGHT RESULT", result);

        return result;
    }


    window.asterickAnalyzer = {
        extractPage,
        getPageInfo,
        getVisibleCandidates,
        applyAIResults,
        removeHighlights
    };
})();