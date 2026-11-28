/* ==========================================================
   ASTERICK ACCESSIBILITY ASSISTANT 0.7.0 — GLASS FOCUS
   Dynamic rule-based surface neutralization.

   Note: This is a visual simplification engine, not an AI
   classifier. It uses DOM structure, computed colors, geometry
   and text clues to calm flashy interface surfaces.
   ========================================================== */

(() => {
    "use strict";

    if (window.__ASTERICK_ACCESSIBILITY_060__) return;
    window.__ASTERICK_ACCESSIBILITY_060__ = true;

    const MAX_ELEMENTS_PER_SCAN = 6500;
    const SCAN_CHUNK_SIZE = 220;
    const PROMO_RE = /\b(sale|festival|flash sale|limited time|mega deal|special offer|exclusive offer|sponsored|advertisement|adchoices|coupon|hurry|shop now|buy now|save\s*\d+\s*%|trending deals|great indian festival|under\s*[₹$]|under\s*rs\.?\s*\d+|big billion|live now|deal of the day)\b/i;
    const AD_RE = /\b(advertisement|sponsored|sponsored products|promoted|adchoices|advertising)\b/i;
    const IMPORTANT_RE = /\b(deadline|exam|examination|question paper|results?|warning|error|success|price|total|checkout|add to cart|submit|apply|sign in|continue|delivery|out of stock|available|notice|notification|urgent|due date|meeting|appointment)\b/i;
    const PROMO_CLASS_RE = /(^|[-_\s])(ad|ads|advert|advertisement|sponsor|sponsored|promo|promotion|banner|carousel|hero)([-_\s]|$)/i;
    const SEMANTIC_SURFACE_SELECTOR = [
        "div", "section", "article", "aside", "main", "header", "nav",
        "footer", "li", "a", "button", "figure", "picture", "img",
        "iframe", "[role]", "[aria-label]"
    ].join(",");

    let focusActive = false;
    let focusStrength = "balanced";
    let focusTreatment = "pastel";
    let scanTimer = null;
    let scanRunning = false;
    let scanQueued = false;
    let mutationObserver = null;
    let host = null;
    let shadow = null;
    let toggleInput = null;
    let strengthInput = null;
    let statusNode = null;
    let dragStarted = false;
    let pointerMoved = false;
    let dragX = 0;
    let dragY = 0;
    let lastPointerX = 0;
    let lastPointerY = 0;

    const touchedElements = new Set();
    const typographyOriginals = new Map();

    function normalizeText(value) {
        return String(value || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
    }

    function isAsterickNode(element) {
        return !element || element.closest?.("#asterick-host");
    }

    function getTextSample(element) {
        const direct = [];
        for (const node of element.childNodes) {
            if (node.nodeType === Node.TEXT_NODE && normalizeText(node.nodeValue)) {
                direct.push(normalizeText(node.nodeValue));
            }
        }
        let text = direct.join(" ");

        if (!text && element.children.length <= 20) {
            text = normalizeText(element.innerText || element.textContent || "");
        }

        return normalizeText([
            text,
            element.getAttribute("aria-label"),
            element.getAttribute("title"),
            element.getAttribute("alt")
        ].filter(Boolean).join(" ")).slice(0, 550);
    }

    function parseColor(color) {
        const match = String(color || "").match(/rgba?\(([^)]+)\)/i);
        if (!match) return null;
        const parts = match[1].split(/[\s,\/]+/).filter(Boolean).map(Number);
        if (parts.length < 3 || parts.slice(0, 3).some(n => !Number.isFinite(n))) return null;
        const [r, g, b] = parts;
        const max = Math.max(r, g, b) / 255;
        const min = Math.min(r, g, b) / 255;
        const delta = max - min;
        return {
            saturation: max <= 0 ? 0 : delta / max,
            brightness: max,
            alpha: parts.length >= 4 ? parts[3] : 1
        };
    }

    function getStrengthSettings() {
        /* Never default to grayscale. Calm means soften, not erase colour. */
        if (focusStrength === "strong") {
            return {
                saturationThreshold: 0.34,
                adOpacity: 0.64,
                posterSaturation: 0.72,
                adSaturation: 0.66,
                pastelLightness: 0.91,
                pastelSaturation: 0.50
            };
        }
        if (focusStrength === "gentle") {
            return {
                saturationThreshold: 0.66,
                adOpacity: 0.86,
                posterSaturation: 0.90,
                adSaturation: 0.86,
                pastelLightness: 0.96,
                pastelSaturation: 0.34
            };
        }
        return {
            saturationThreshold: 0.48,
            adOpacity: 0.76,
            posterSaturation: 0.82,
            adSaturation: 0.76,
            pastelLightness: 0.94,
            pastelSaturation: 0.44
        };
    }

    function hslParts(color) {
        const match = String(color || "").match(/rgba?\(([^)]+)\)/i);
        if (!match) return null;
        const numbers = match[1].split(/[\s,\/]+/).filter(Boolean).map(Number);
        if (numbers.length < 3 || numbers.slice(0, 3).some(n => !Number.isFinite(n))) return null;
        let [r, g, b] = numbers.slice(0, 3).map(n => n / 255);
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const delta = max - min;
        let h = 0;
        const l = (max + min) / 2;
        let sat = 0;
        if (delta !== 0) {
            sat = delta / (1 - Math.abs(2 * l - 1));
            if (max === r) h = 60 * (((g - b) / delta) % 6);
            else if (max === g) h = 60 * ((b - r) / delta + 2);
            else h = 60 * ((r - g) / delta + 4);
        }
        if (h < 0) h += 360;
        return { h, s: sat, l };
    }

    function pastelColors(sourceColor) {
        const settings = getStrengthSettings();
        const parsed = hslParts(sourceColor);
        if (focusTreatment === "muted") {
            return {
                background: "hsla(212 30% 94% / 0.76)",
                border: "hsla(213 34% 83% / 0.76)"
            };
        }
        if (!parsed) {
            return {
                background: "hsla(38 62% 93% / 0.76)",
                border: "hsla(36 32% 82% / 0.78)"
            };
        }
        const saturation = Math.min(
            settings.pastelSaturation,
            Math.max(0.22, parsed.s * 0.72)
        );
        const lightness = settings.pastelLightness;
        const borderLightness = Math.max(0.78, lightness - 0.10);
        return {
            background: `hsla(${parsed.h.toFixed(1)} ${Math.round(saturation * 100)}% ${Math.round(lightness * 100)}% / 0.74)`,
            border: `hsla(${parsed.h.toFixed(1)} ${Math.round(Math.min(0.38, saturation * 0.8) * 100)}% ${Math.round(borderLightness * 100)}% / 0.78)`
        };
    }

    function measure(element) {
        const rect = element.getBoundingClientRect();
        return {
            rect,
            area: Math.max(0, rect.width * rect.height),
            isLarge: rect.width >= 135 && rect.height >= 45 && rect.width * rect.height >= 7500
        };
    }

    function hasImportantContent(text) {
        return IMPORTANT_RE.test(text || "");
    }

    function isPageRoot(element) {
        return ["HTML", "BODY", "MAIN"].includes(element.tagName) || element.id === "asterick-host";
    }

    function addClass(element, className) {
        if (!element.classList.contains(className)) {
            element.classList.add(className);
        }
        touchedElements.add(element);
    }

    function classifyAndStyle(element) {
        if (!(element instanceof Element) || isAsterickNode(element) || isPageRoot(element)) return;
        if (["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "PATH", "META", "LINK", "HEAD"].includes(element.tagName)) return;

        const measured = measure(element);
        if (measured.rect.width <= 0 || measured.rect.height <= 0) return;

        const tag = element.tagName.toLowerCase();
        const style = getComputedStyle(element);
        const settings = getStrengthSettings();
        const bgColor = parseColor(style.backgroundColor);
        const backgroundImage = style.backgroundImage || "none";
        const isGradient = /gradient\(/i.test(backgroundImage);
        const hasImageBackground = /url\(/i.test(backgroundImage);

        const classAndId = normalizeText([
            typeof element.className === "string" ? element.className : "",
            element.id,
            element.getAttribute("role")
        ].join(" ")).slice(0, 200);

        let text = getTextSample(element);
        if (measured.isLarge && element.children.length <= 35) {
            text = normalizeText((element.innerText || text).slice(0, 550));
        }

        const promoText = PROMO_RE.test(text);
        const adText = AD_RE.test(text) || AD_RE.test(classAndId) || PROMO_CLASS_RE.test(classAndId) && /ad|sponsor|advert/i.test(classAndId);
        const promoClass = PROMO_CLASS_RE.test(classAndId);
        const importantContent = hasImportantContent(text);
        const saturatedBackground = Boolean(
            bgColor && bgColor.alpha > 0.18 &&
            bgColor.saturation >= settings.saturationThreshold &&
            bgColor.brightness > 0.2 && measured.isLarge
        );

        const gradientSurface = isGradient && measured.isLarge;
        const promotionalSurface = (promoText || promoClass) && measured.isLarge;

        if (adText && measured.area >= 6000) {
            element.style.setProperty("--asterick-ad-opacity", String(settings.adOpacity));
            element.style.setProperty("--asterick-ad-saturation", String(settings.adSaturation));
            addClass(element, "asterick-calm-ad");
        }

        /* Pastelize highly saturated DOM surfaces while preserving
           their original hue (orange becomes peach, green becomes mint,
           pink becomes pale rose). Do not force the whole page grayscale. */
        if ((saturatedBackground || (gradientSurface && !hasImageBackground) || promotionalSurface && !hasImageBackground && !["img", "picture"].includes(tag)) && !["img", "picture", "video", "iframe"].includes(tag)) {
            const colorSource = bgColor && bgColor.alpha > 0.18
                ? style.backgroundColor
                : (isGradient ? backgroundImage : "");
            const pastel = pastelColors(colorSource);
            element.style.setProperty("--asterick-calm-bg", pastel.background);
            element.style.setProperty("--asterick-calm-border", pastel.border);
            addClass(element, "asterick-calm-surface");
            if (!hasImageBackground) addClass(element, "asterick-calm-simple");
        }

        /* Flattened posters cannot be separated into background and
           lettering generically, so mute the artwork rather than erase it. */
        if ((hasImageBackground && promotionalSurface) || (tag === "img" && (promoText || adText || promoClass || element.closest(".asterick-calm-ad, .asterick-calm-surface")))) {
            element.style.setProperty("--asterick-poster-saturation", String(settings.posterSaturation));
            addClass(element, "asterick-calm-poster");
        }

        /* Some sites use inline animation effects on an ordinary
           wrapper even when the wrapper has a neutral color. */
        const hasAnimation = style.animationName && style.animationName !== "none";
        const flashyShadow = style.boxShadow && style.boxShadow !== "none";
        if (measured.isLarge && (promoText || promoClass) && (hasAnimation || flashyShadow || isGradient)) {
            addClass(element, "asterick-calm-simple");
        }

        /* Important information is never muted merely because it
           lives inside a colourful card. Surface colour may still be
           neutralized, but only explicitly detected ad regions dim. */
        if (importantContent && !adText) {
            element.classList.remove("asterick-calm-ad");
        }
    }

    async function scanPage() {
        if (!focusActive || !document.body) return;
        if (scanRunning) {
            scanQueued = true;
            return;
        }

        scanRunning = true;
        scanQueued = false;

        try {
            const elements = Array.from(document.body.querySelectorAll(SEMANTIC_SURFACE_SELECTOR))
                .slice(0, MAX_ELEMENTS_PER_SCAN);

            for (let start = 0; start < elements.length; start += SCAN_CHUNK_SIZE) {
                if (!focusActive) break;
                const end = Math.min(start + SCAN_CHUNK_SIZE, elements.length);
                for (let index = start; index < end; index++) {
                    try {
                        classifyAndStyle(elements[index]);
                    } catch (error) {
                        console.debug("Asterick skipped a visual surface", error);
                    }
                }
                if (end < elements.length) {
                    await new Promise(resolve => setTimeout(resolve, 0));
                }
            }

            if (statusNode && focusActive) {
                const surfaces = document.querySelectorAll(
                    ".asterick-calm-surface, .asterick-calm-poster, .asterick-calm-ad"
                ).length;
                statusNode.textContent = `Calm Focus is on · ${surfaces} visual areas tuned. New content is monitored.`;
            }
        } finally {
            scanRunning = false;
            if (scanQueued && focusActive) scheduleScan(80);
        }
    }

    function scheduleScan(delay = 320) {
        if (!focusActive) return;
        if (scanTimer) clearTimeout(scanTimer);
        scanTimer = setTimeout(() => {
            scanTimer = null;
            scanPage();
        }, delay);
    }

    function startDynamicMonitoring() {
        if (mutationObserver) mutationObserver.disconnect();

        mutationObserver = new MutationObserver(mutations => {
            if (!focusActive) return;
            const hasAddedNodes = mutations.some(mutation => mutation.addedNodes.length > 0);
            if (hasAddedNodes) scheduleScan(250);
        });

        mutationObserver.observe(document.body, {
            childList: true,
            subtree: true
        });

        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onResize, { passive: true });
    }

    function stopDynamicMonitoring() {
        if (mutationObserver) {
            mutationObserver.disconnect();
            mutationObserver = null;
        }
        window.removeEventListener("scroll", onScroll);
        window.removeEventListener("resize", onResize);
        if (scanTimer) {
            clearTimeout(scanTimer);
            scanTimer = null;
        }
    }

    function onScroll() {
        /* Most scroll-loaded websites add DOM nodes; this delayed scan
           also catches widgets which reveal or restyle existing nodes. */
        scheduleScan(650);
    }

    function onResize() {
        scheduleScan(300);
    }

    function clearCalmClasses() {
        for (const element of touchedElements) {
            if (!element?.classList) continue;
            element.classList.remove(
                "asterick-calm-surface",
                "asterick-calm-poster",
                "asterick-calm-ad",
                "asterick-calm-simple"
            );
            element.style.removeProperty("--asterick-ad-opacity");
            element.style.removeProperty("--asterick-ad-saturation");
            element.style.removeProperty("--asterick-poster-saturation");
            element.style.removeProperty("--asterick-calm-bg");
            element.style.removeProperty("--asterick-calm-border");
        }
        touchedElements.clear();
    }

    function setFocusMode(enabled, strength = focusStrength, save = true, treatment = focusTreatment) {
        const wasActive = focusActive;
        const previousStrength = focusStrength;
        const previousTreatment = focusTreatment;
        focusActive = Boolean(enabled);
        focusStrength = ["gentle", "balanced", "strong"].includes(strength) ? strength : "balanced";
        focusTreatment = ["pastel", "muted"].includes(treatment) ? treatment : "pastel";

        if (focusActive && wasActive && (
            previousStrength !== focusStrength ||
            previousTreatment !== focusTreatment
        )) {
            clearCalmClasses();
        }

        document.documentElement.classList.toggle("asterick-calm-mode", focusActive);

        if (shadow) {
            if (toggleInput) toggleInput.checked = focusActive;
            if (strengthInput) strengthInput.value = focusStrength;
            if (statusNode) statusNode.textContent = focusActive
                ? "Calm Focus is starting…"
                : "Calm Focus is off. The original page styling is restored.";
        }

        if (focusActive) {
            const settings = getStrengthSettings();
            document.documentElement.style.setProperty(
                "--asterick-poster-saturation",
                String(settings.posterSaturation)
            );
            document.documentElement.style.setProperty(
                "--asterick-ad-opacity",
                String(settings.adOpacity)
            );
            startDynamicMonitoring();
            scheduleScan(0);
        } else {
            stopDynamicMonitoring();
            document.documentElement.style.removeProperty("--asterick-poster-saturation");
            document.documentElement.style.removeProperty("--asterick-ad-opacity");
            clearCalmClasses();
        }

        if (save && chrome?.storage?.local) {
            chrome.storage.local.set({
                asterickFocusMode: focusActive,
                asterickFocusStrength: focusStrength,
                asterickColorTreatment: focusTreatment
            }).catch(error => console.debug("Asterick preference save failed", error));
        }
    }

    function getTextTargets() {
        if (!document.body) return [];
        return Array.from(document.body.querySelectorAll("*" )).filter(element => {
            if (isAsterickNode(element)) return false;
            if (["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "PATH", "META", "LINK"].includes(element.tagName)) return false;
            return Array.from(element.childNodes).some(node => node.nodeType === Node.TEXT_NODE && normalizeText(node.nodeValue));
        });
    }

    function rememberType(element) {
        if (typographyOriginals.has(element)) return typographyOriginals.get(element);
        const style = element.style;
        const computed = getComputedStyle(element);
        const stored = {
            fontSize: style.getPropertyValue("font-size"),
            fontSizePriority: style.getPropertyPriority("font-size"),
            fontFamily: style.getPropertyValue("font-family"),
            fontFamilyPriority: style.getPropertyPriority("font-family"),
            lineHeight: style.getPropertyValue("line-height"),
            lineHeightPriority: style.getPropertyPriority("line-height"),
            letterSpacing: style.getPropertyValue("letter-spacing"),
            letterSpacingPriority: style.getPropertyPriority("letter-spacing"),
            baseSize: parseFloat(computed.fontSize) || 16
        };
        typographyOriginals.set(element, stored);
        return stored;
    }

    function setFontSize(value) {
        const scale = Math.min(1.5, Math.max(0.8, Number(value) / 100));
        for (const element of getTextTargets()) {
            const original = rememberType(element);
            element.style.setProperty("font-size", `${original.baseSize * scale}px`, "important");
        }
    }

    function setFontFamily(fontFamily) {
        for (const element of getTextTargets()) {
            const original = rememberType(element);
            if (fontFamily) {
                element.style.setProperty("font-family", fontFamily, "important");
            } else if (original.fontFamily) {
                element.style.setProperty("font-family", original.fontFamily, original.fontFamilyPriority);
            } else {
                element.style.removeProperty("font-family");
            }
        }
    }

    function setLineSpacing(value) {
        const amount = Math.max(1.0, Math.min(1.9, Number(value) || 1.4));
        for (const element of getTextTargets()) {
            rememberType(element);
            element.style.setProperty("line-height", String(amount), "important");
        }
    }

    function setLetterSpacing(value) {
        const amount = Math.max(0, Math.min(1.5, Number(value) || 0));
        for (const element of getTextTargets()) {
            const original = rememberType(element);
            if (amount === 0) {
                if (original.letterSpacing) element.style.setProperty("letter-spacing", original.letterSpacing, original.letterSpacingPriority);
                else element.style.removeProperty("letter-spacing");
            } else {
                element.style.setProperty("letter-spacing", `${amount}px`, "important");
            }
        }
    }

    function resetTypography() {
        for (const [element, original] of typographyOriginals) {
            if (!element.isConnected) continue;
            if (original.fontSize) element.style.setProperty("font-size", original.fontSize, original.fontSizePriority);
            else element.style.removeProperty("font-size");
            if (original.fontFamily) element.style.setProperty("font-family", original.fontFamily, original.fontFamilyPriority);
            else element.style.removeProperty("font-family");
            if (original.lineHeight) element.style.setProperty("line-height", original.lineHeight, original.lineHeightPriority);
            else element.style.removeProperty("line-height");
            if (original.letterSpacing) element.style.setProperty("letter-spacing", original.letterSpacing, original.letterSpacingPriority);
            else element.style.removeProperty("letter-spacing");
        }
        typographyOriginals.clear();
        if (shadow?.getElementById("af-size")) {
            shadow.getElementById("af-size").value = 100;
            shadow.getElementById("af-size-value").textContent = "100%";
        }
        if (shadow?.getElementById("af-font")) shadow.getElementById("af-font").value = "";
        if (shadow?.getElementById("af-line")) {
            shadow.getElementById("af-line").value = 1.4;
            shadow.getElementById("af-line-value").textContent = "1.4";
        }
        if (shadow?.getElementById("af-letter")) {
            shadow.getElementById("af-letter").value = 0;
            shadow.getElementById("af-letter-value").textContent = "0 px";
        }
    }

    function setContrast(enabled) {
        document.documentElement.classList.toggle("asterick-contrast", Boolean(enabled));
    }

    function createFloatingWidget() {
        if (!document.body || document.getElementById("asterick-host")) return;

        host = document.createElement("div");
        host.id = "asterick-host";
        shadow = host.attachShadow({ mode: "open" });

        const style = document.createElement("style");
        style.textContent = `
            :host { all: initial; }
            * { box-sizing: border-box; }
            .wrapper { position: fixed; z-index: 2147483647; right: 24px; bottom: 24px; font-family: Inter,system-ui,-apple-system,"Segoe UI",sans-serif; color:#253247; }
            .fab { width:48px;height:48px;border:1px solid rgba(255,255,255,.92);border-radius:50%;background:linear-gradient(145deg,rgba(255,255,255,.88),rgba(221,234,250,.62));color:#26374d;font:800 30px/46px system-ui,sans-serif;text-align:center;cursor:grab;box-shadow:0 9px 28px rgba(35,55,85,.16),inset 0 1px 0 rgba(255,255,255,.95);backdrop-filter:blur(20px) saturate(145%);-webkit-backdrop-filter:blur(20px) saturate(145%); }
            .panel { display:none;position:absolute;right:0;bottom:60px;width:310px;max-height:75vh;overflow:auto;padding:16px;border:1px solid rgba(255,255,255,.9);border-radius:20px;background:linear-gradient(145deg,rgba(255,255,255,.84),rgba(241,247,255,.68));color:#253247;box-shadow:0 18px 44px rgba(35,55,85,.16),inset 0 1px 0 rgba(255,255,255,.9);backdrop-filter:blur(24px) saturate(145%);-webkit-backdrop-filter:blur(24px) saturate(145%);font:13px/1.45 system-ui,sans-serif; }
            .panel.open { display:block; }
            .title { font-size:18px;font-weight:800;margin-bottom:3px;letter-spacing:-.3px; }
            .sub { color:#63748d;font-size:11px;margin-bottom:14px; }
            .row { display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 0; }
            .label { font-size:12px;font-weight:700; }
            .small { color:#6b7b91;font-size:10px;margin-top:2px; }
            .select { max-width:152px;padding:6px;border:1px solid rgba(198,211,229,.9);border-radius:10px;background:rgba(255,255,255,.68);color:#27364b;font-size:11px; }
            .slider { width:120px;accent-color:#6986b3; }
            .toggle { width:17px;height:17px;accent-color:#6986b3; }
            .status { margin-top:10px;padding:9px;border:1px solid rgba(255,255,255,.8);border-radius:11px;background:rgba(234,241,250,.66);color:#4b5d74;font-size:10px;line-height:1.5; }
            .divider { height:1px;background:rgba(202,214,230,.7);margin:10px 0; }
        `;
        shadow.appendChild(style);

        const wrapper = document.createElement("div");
        wrapper.className = "wrapper";
        const fab = document.createElement("button");
        fab.type = "button";
        fab.className = "fab";
        fab.textContent = "*";
        fab.title = "Open Asterick";
        const panel = document.createElement("section");
        panel.className = "panel";
        panel.innerHTML = `
            <div class="title">Asterick</div>
            <div class="sub">Accessibility · calmer colours, fonts and spacing</div>
            <div class="row"><div><div class="label">Calm Focus</div><div class="small">Turn bright panels into soft, translucent glass surfaces.</div></div><input class="toggle" id="af-toggle" type="checkbox"></div>
            <div class="row"><label class="label" for="af-strength">Intensity</label><select class="select" id="af-strength"><option value="gentle">Gentle</option><option value="balanced" selected>Balanced</option><option value="strong">Strong</option></select></div>
            <div class="row"><label class="label" for="af-treatment">Colour style</label><select class="select" id="af-treatment"><option value="pastel" selected>Glass pastels (preserve hue)</option><option value="muted">Cool frosted glass</option></select></div>
            <div class="divider"></div>
            <div class="row"><label class="label" for="af-size">Text size</label><div><input class="slider" id="af-size" type="range" min="80" max="150" step="5" value="100"><span id="af-size-value">100%</span></div></div>
            <div class="row"><label class="label" for="af-font">Font</label><select class="select" id="af-font"><option value="">Website default</option><option value="Arial, sans-serif">Arial</option><option value="Verdana, sans-serif">Verdana</option><option value="Tahoma, sans-serif">Tahoma</option><option value="Georgia, serif">Georgia</option><option value="Trebuchet MS, sans-serif">Trebuchet MS</option></select></div>
            <div class="row"><label class="label" for="af-line">Line spacing</label><div><input class="slider" id="af-line" type="range" min="1.0" max="1.9" step="0.1" value="1.4"><span id="af-line-value">1.4</span></div></div>
            <div class="row"><label class="label" for="af-letter">Letter spacing</label><div><input class="slider" id="af-letter" type="range" min="0" max="1.5" step="0.1" value="0"><span id="af-letter-value">0 px</span></div></div>
            <div class="row"><label class="label" for="af-contrast">High Contrast</label><input class="toggle" id="af-contrast" type="checkbox"></div>
            <div class="status" id="af-status">Calm Focus is off.</div>
        `;
        wrapper.append(panel, fab);
        shadow.appendChild(wrapper);
        document.body.appendChild(host);

        toggleInput = shadow.getElementById("af-toggle");
        strengthInput = shadow.getElementById("af-strength");
        statusNode = shadow.getElementById("af-status");

        fab.addEventListener("click", () => {
            if (pointerMoved) { pointerMoved = false; return; }
            panel.classList.toggle("open");
        });

        fab.addEventListener("mousedown", event => {
            if (event.button !== 0) return;
            dragStarted = true;
            pointerMoved = false;
            const rect = fab.getBoundingClientRect();
            dragX = event.clientX - rect.left;
            dragY = event.clientY - rect.top;
            lastPointerX = event.clientX;
            lastPointerY = event.clientY;
        });

        document.addEventListener("mousemove", event => {
            if (!dragStarted) return;
            const dx = event.clientX - lastPointerX;
            const dy = event.clientY - lastPointerY;
            if (Math.abs(dx) > 2 || Math.abs(dy) > 2) pointerMoved = true;
            if (!pointerMoved) return;
            const left = Math.max(8, Math.min(window.innerWidth - 56, event.clientX - dragX));
            const top = Math.max(8, Math.min(window.innerHeight - 56, event.clientY - dragY));
            wrapper.style.left = `${left}px`;
            wrapper.style.top = `${top}px`;
            wrapper.style.right = "auto";
            wrapper.style.bottom = "auto";
        });

        document.addEventListener("mouseup", () => {
            if (!dragStarted) return;
            dragStarted = false;
            setTimeout(() => { pointerMoved = false; }, 80);
        });

        toggleInput.addEventListener("change", () => setFocusMode(toggleInput.checked));
        strengthInput.addEventListener("change", () => setFocusMode(focusActive, strengthInput.value));

        const treatment = shadow.getElementById("af-treatment");
        treatment.addEventListener("change", () => {
            focusTreatment = treatment.value;
            setFocusMode(focusActive, focusStrength, true, focusTreatment);
        });

        const line = shadow.getElementById("af-line");
        line.addEventListener("input", () => {
            shadow.getElementById("af-line-value").textContent = line.value;
            setLineSpacing(line.value);
            chrome.storage.local.set({ asterickLineSpacing: Number(line.value) });
        });

        const letter = shadow.getElementById("af-letter");
        letter.addEventListener("input", () => {
            shadow.getElementById("af-letter-value").textContent = `${letter.value} px`;
            setLetterSpacing(letter.value);
            chrome.storage.local.set({ asterickLetterSpacing: Number(letter.value) });
        });

        const size = shadow.getElementById("af-size");
        size.addEventListener("input", () => {
            shadow.getElementById("af-size-value").textContent = `${size.value}%`;
            setFontSize(size.value);
            chrome.storage.local.set({ asterickFontSize: Number(size.value) });
        });

        const font = shadow.getElementById("af-font");
        font.addEventListener("change", () => {
            setFontFamily(font.value);
            chrome.storage.local.set({ asterickFont: font.value });
        });

        const contrast = shadow.getElementById("af-contrast");
        contrast.addEventListener("change", () => {
            setContrast(contrast.checked);
            chrome.storage.local.set({ asterickContrast: contrast.checked });
        });
    }

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        try {
            if (!message) return false;

            switch (message.type) {
                case "ASTERICK_PING":
                    sendResponse({ success: true, version: "0.6.0" });
                    return false;

                case "FOCUS":
                case "ASTERICK_SET_FOCUS":
                    setFocusMode(Boolean(message.value), message.strength || focusStrength, true, message.treatment || focusTreatment);
                    sendResponse({ success: true, enabled: focusActive, strength: focusStrength });
                    return false;

                case "FOCUS_STRENGTH":
                    setFocusMode(focusActive, message.value || "balanced", true, focusTreatment);
                    sendResponse({ success: true, strength: focusStrength });
                    return false;

                case "ASTERICK_COLOR_TREATMENT":
                    setFocusMode(focusActive, focusStrength, true, message.value || "pastel");
                    sendResponse({ success: true, treatment: focusTreatment });
                    return false;

                case "LINE_SPACING":
                    setLineSpacing(message.value);
                    sendResponse({ success: true });
                    return false;

                case "LETTER_SPACING":
                    setLetterSpacing(message.value);
                    sendResponse({ success: true });
                    return false;

                case "HIGH_CONTRAST":
                    setContrast(Boolean(message.value));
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

                case "MASTER":
                    if (!message.value) {
                        setFocusMode(false);
                        setContrast(false);
                        resetTypography();
                    }
                    sendResponse({ success: true });
                    return false;

                case "ASTERICK_GET_FOCUS_STATE":
                    sendResponse({ success: true, enabled: focusActive, strength: focusStrength, treatment: focusTreatment });
                    return false;

                default:
                    return false;
            }
        } catch (error) {
            console.error("Asterick content-script error:", error);
            sendResponse({ success: false, error: error?.message || String(error) });
            return false;
        }
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== "local") return;
        if (changes.asterickFocusMode || changes.asterickFocusStrength || changes.asterickColorTreatment) {
            const enabled = changes.asterickFocusMode
                ? Boolean(changes.asterickFocusMode.newValue)
                : focusActive;
            const strength = changes.asterickFocusStrength
                ? changes.asterickFocusStrength.newValue
                : focusStrength;
            const treatment = changes.asterickColorTreatment
                ? changes.asterickColorTreatment.newValue
                : focusTreatment;
            setFocusMode(enabled, strength, false, treatment);
        }
        if (changes.asterickContrast) setContrast(Boolean(changes.asterickContrast.newValue));
        if (changes.asterickFontSize && changes.asterickFontSize.newValue) setFontSize(changes.asterickFontSize.newValue);
        if (changes.asterickFont) setFontFamily(changes.asterickFont.newValue || "");
        if (changes.asterickLineSpacing && changes.asterickLineSpacing.newValue) setLineSpacing(changes.asterickLineSpacing.newValue);
        if (changes.asterickLetterSpacing) setLetterSpacing(changes.asterickLetterSpacing.newValue || 0);
    });

    function start() {
        if (!document.body) {
            requestAnimationFrame(start);
            return;
        }

        createFloatingWidget();

        chrome.storage.local.get([
            "asterickFocusMode",
            "asterickFocusStrength",
            "asterickColorTreatment",
            "asterickContrast",
            "asterickFontSize",
            "asterickFont",
            "asterickLineSpacing",
            "asterickLetterSpacing"
        ]).then(prefs => {
            setFocusMode(
                Boolean(prefs.asterickFocusMode),
                prefs.asterickFocusStrength || "balanced",
                false,
                prefs.asterickColorTreatment || "pastel"
            );

            setContrast(Boolean(prefs.asterickContrast));

            if (prefs.asterickFontSize && Number(prefs.asterickFontSize) !== 100) {
                setFontSize(prefs.asterickFontSize);
                if (shadow?.getElementById("af-size")) {
                    shadow.getElementById("af-size").value = prefs.asterickFontSize;
                    shadow.getElementById("af-size-value").textContent = `${prefs.asterickFontSize}%`;
                }
            }

            if (prefs.asterickFont) {
                setFontFamily(prefs.asterickFont);
                if (shadow?.getElementById("af-font")) shadow.getElementById("af-font").value = prefs.asterickFont;
            }
            if (prefs.asterickLineSpacing) {
                setLineSpacing(prefs.asterickLineSpacing);
                if (shadow?.getElementById("af-line")) {
                    shadow.getElementById("af-line").value = prefs.asterickLineSpacing;
                    shadow.getElementById("af-line-value").textContent = prefs.asterickLineSpacing;
                }
            }
            if (prefs.asterickLetterSpacing !== undefined) {
                setLetterSpacing(prefs.asterickLetterSpacing);
                if (shadow?.getElementById("af-letter")) {
                    shadow.getElementById("af-letter").value = prefs.asterickLetterSpacing;
                    shadow.getElementById("af-letter-value").textContent = `${prefs.asterickLetterSpacing} px`;
                }
            }
            if (shadow?.getElementById("af-treatment")) {
                shadow.getElementById("af-treatment").value = prefs.asterickColorTreatment || "pastel";
            }

            if (shadow?.getElementById("af-contrast")) {
                shadow.getElementById("af-contrast").checked = Boolean(prefs.asterickContrast);
            }
        }).catch(error => console.debug("Asterick preference load failed", error));
    }

    start();
})();
