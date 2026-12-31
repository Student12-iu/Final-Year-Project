/* ==========================================================
   ASTERICK ACCESSIBILITY ASSISTANT 0.8.0 — VISUAL ADJUSTMENTS
   Dynamic rule-based surface neutralization.

   Note: This is a visual simplification engine, not an AI
   classifier. It uses DOM structure, computed colors, geometry
   and text clues to calm flashy interface surfaces.
   ========================================================== */

(() => {
    "use strict";

    // Keep the message bridge independent from the UI initialization guard so a
    // reinjection can restore messaging without duplicating the floating widget.
    if (!window.__ASTERICK_RUNTIME_MESSAGE_BRIDGE_080__) {
        chrome.runtime.onMessage.addListener(handleAsterickRuntimeMessage);
        window.__ASTERICK_RUNTIME_MESSAGE_BRIDGE_080__ = true;
    }

    if (window.__ASTERICK_ACCESSIBILITY_080__) return;
    window.__ASTERICK_ACCESSIBILITY_080__ = true;

    const MAX_ELEMENTS_PER_SCAN = 6500;
    const SCAN_CHUNK_SIZE = 220;
    const PROMO_RE = /\b(sale|festival|flash sale|limited time|mega deal|special offer|exclusive offer|sponsored|advertisement|adchoices|coupon|hurry|shop now|buy now|save\s*\d+\s*%|trending deals|great indian festival|under\s*[₹$]|under\s*rs\.?\s*\d+|big billion|live now|deal of the day)\b/i;
    const AD_RE = /\b(advertisement|sponsored|sponsored products|promoted|adchoices|advertising)\b/i;
    const IMPORTANT_RE = /\b(deadline|exam|examination|question paper|results?|warning|error|success|price|total|checkout|add to cart|submit|apply|sign in|continue|delivery|out of stock|available|notice|notification|urgent|due date|meeting|appointment)\b/i;
    const PROMO_CLASS_RE = /(^|[-_\s])(ad|ads|advert|advertisement|sponsor|sponsored|promo|promotion|banner|carousel|hero)([-_\s]|$)/i;
    const SEMANTIC_SURFACE_SELECTOR = [
        "div", "section", "article", "aside", "main", "header", "nav",
        "footer", "li", "a", "button", "figure", "picture", "img",
        "video", "canvas", "iframe", "[role]", "[aria-label]"
    ].join(",");

    const amazonView = window.AsterickAmazonView;
    const sites = window.AsterickSites;
    // A legacy global opt-in is not permission to change a different site.
    const focusSite = amazonView ? "Amazon" : sites?.site;
    const focusKey = ["Amazon", "YouTube", "Wikipedia", "Times of India"].includes(focusSite)
        ? "asterickFocusMode:" + focusSite : null;
    function siteStatus() {
        if (sites.reason) return sites.reason;
        if (!sites.type) return "Original layout kept on this page";
        const page = sites.type === "wiki" ? "article" : sites.type.split("-").pop();
        return sites.site + " · " + (page === "list" ? "train results" : page);
    }
    let focusActive = false;
    let focusRevision = 0;
    // Reserved hosts fail closed on unknown routes, including private screens.
    const usesSurfaceScan = () => focusActive && !amazonView && !sites;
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

    const DEFAULT_VISUAL_SETTINGS = {
        contrast: 100,
        saturation: 100,
        brightness: 100,
        sharpness: 0,
        shadowReduction: 0,
        emphasizeControls: false,
        highlightColor: "#0072b2",
        highlightIntensity: 60,
        remapEnabled: false,
        remapFrom: "#d32f2f",
        remapTo: "#0072b2"
    };

    let visualSettings = { ...DEFAULT_VISUAL_SETTINGS };
    const colourOriginals = new Map();
    const shadowOriginals = new Map();
    const imageFilterOriginals = new Map();
    let sharpnessSvg = null;
    let sharpnessKernel = null;

    function normalizeText(value) {
        return String(value || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
    }

    function isAsterickNode(element) {
        return !element || element.closest?.("#asterick-host,[data-asterick-owned],#movie_player,ytd-player,[contenteditable]");
    }

    function getTextSample(element) {
        if (element.closest("input,textarea,select,[contenteditable]") || element.querySelector("textarea,select,[contenteditable]")) return "";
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
        if (text && measured.isLarge && element.children.length <= 35) {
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

    function hasDynamicVisualSettings() {
        return Boolean(
            visualSettings.remapEnabled ||
            Number(visualSettings.shadowReduction) > 0 ||
            Number(visualSettings.sharpness) > 0
        );
    }

    async function scanPage() {
        if ((!usesSurfaceScan() && !hasDynamicVisualSettings()) || !document.body) return;
        if (scanRunning) {
            scanQueued = true;
            return;
        }

        scanRunning = true;
        scanQueued = false;

        try {
            const elements = hasDynamicVisualSettings()
                ? getPageElements()
                : Array.from(document.body.querySelectorAll(SEMANTIC_SURFACE_SELECTOR)).slice(0, MAX_ELEMENTS_PER_SCAN);

            for (let start = 0; start < elements.length; start += SCAN_CHUNK_SIZE) {
                if (!usesSurfaceScan() && !hasDynamicVisualSettings()) break;
                const classify = usesSurfaceScan() && !window.__ASTERICK_PAGE_SCANNER__?.suspended();
                const end = Math.min(start + SCAN_CHUNK_SIZE, elements.length);
                for (let index = start; index < end; index++) {
                    try {
                        const element = elements[index];
                        if (classify && element.matches(SEMANTIC_SURFACE_SELECTOR)) classifyAndStyle(element);
                        if (Number(visualSettings.shadowReduction) > 0) applyShadowReduction(element);
                        if (visualSettings.remapEnabled) applyColourReplacement(element);
                        if (Number(visualSettings.sharpness) > 0) applySharpness(element);
                    } catch (error) {
                        console.debug("Asterick skipped a visual surface", error);
                    }
                }
                if (end < elements.length) {
                    await new Promise(resolve => setTimeout(resolve, 0));
                }
            }

            if (statusNode && usesSurfaceScan()) {
                const surfaces = document.querySelectorAll(
                    ".asterick-calm-surface, .asterick-calm-poster, .asterick-calm-ad"
                ).length;
                statusNode.textContent = `Calm Focus is on · ${surfaces} visual areas tuned. New content is monitored.`;
            }
        } finally {
            scanRunning = false;
            if (scanQueued && (usesSurfaceScan() || hasDynamicVisualSettings())) scheduleScan(80);
        }
    }

    function scheduleScan(delay = 320) {
        if (!usesSurfaceScan() && !hasDynamicVisualSettings()) return;
        if (scanTimer) clearTimeout(scanTimer);
        scanTimer = setTimeout(() => {
            scanTimer = null;
            scanPage();
        }, delay);
    }

    function startDynamicMonitoring() {
        if (mutationObserver) mutationObserver.disconnect();

        mutationObserver = new MutationObserver(mutations => {
            if (!usesSurfaceScan() && !hasDynamicVisualSettings()) return;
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
        focusRevision++;
        const wasActive = focusActive;
        const previousStrength = focusStrength;
        const previousTreatment = focusTreatment;
        focusActive = Boolean(focusKey && enabled);
        focusStrength = ["gentle", "balanced", "strong"].includes(strength) ? strength : "balanced";
        focusTreatment = ["pastel", "muted"].includes(treatment) ? treatment : "pastel";

        if (focusActive && wasActive && (
            previousStrength !== focusStrength ||
            previousTreatment !== focusTreatment
        )) {
            clearCalmClasses();
        }

        document.documentElement.classList.toggle("asterick-calm-mode", usesSurfaceScan());
        amazonView?.setEnabled(focusActive, () => setFocusMode(false));
        sites?.setEnabled(focusActive, () => {
            if (statusNode && statusNode.textContent !== siteStatus()) statusNode.textContent = siteStatus();
        }, () => setFocusMode(false));

        if (shadow) {
            if (toggleInput) toggleInput.checked = focusActive;
            if (strengthInput) strengthInput.value = focusStrength;
            shadow.getElementById("af-treatment").value = focusTreatment;
            if (statusNode) statusNode.textContent = focusActive
                ? sites ? siteStatus()
                    : (amazonView ? "Amazon Calm Focus is on." : "Calm Focus is starting…")
                : "Calm Focus is off. The original page styling is restored.";
        }

        if (usesSurfaceScan()) {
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
            document.documentElement.style.removeProperty("--asterick-poster-saturation");
            document.documentElement.style.removeProperty("--asterick-ad-opacity");
            clearCalmClasses();
            if (hasDynamicVisualSettings()) {
                startDynamicMonitoring();
                scheduleScan(0);
            } else {
                stopDynamicMonitoring();
            }
        }

        if (save && focusKey && chrome?.storage?.local) {
            chrome.storage.local.set({
                [focusKey]: focusActive,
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

    function updateWidgetControl(id, value, suffix = "") {
        const control = shadow?.getElementById(id);
        if (!control) return;
        control.value = value;
        const label = shadow.getElementById(id + "-value");
        if (label) label.textContent = value + suffix;
    }

    function setFontSize(value) {
        const percent = clamp(value, 80, 150);
        const scale = percent / 100;
        updateWidgetControl("af-size", percent, "%");
        const targets = getTextTargets();
        // Measure children before changing the font size they inherit from a parent.
        if (percent !== 100) targets.forEach(rememberType);
        for (const element of targets) {
            if (percent === 100) {
                if (typographyOriginals.has(element)) {
                    const original = typographyOriginals.get(element);
                    if (original.fontSize) element.style.setProperty("font-size", original.fontSize, original.fontSizePriority);
                    else element.style.removeProperty("font-size");
                }
                continue;
            }
            const original = rememberType(element);
            element.style.setProperty("font-size", `${original.baseSize * scale}px`, "important");
        }
    }

    function setFontFamily(fontFamily) {
        updateWidgetControl("af-font", fontFamily);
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
        updateWidgetControl("af-line", amount);
        for (const element of getTextTargets()) {
            if (Math.abs(amount - 1.4) < 0.001) {
                if (typographyOriginals.has(element)) {
                    const original = typographyOriginals.get(element);
                    if (original.lineHeight) element.style.setProperty("line-height", original.lineHeight, original.lineHeightPriority);
                    else element.style.removeProperty("line-height");
                }
                continue;
            }
            rememberType(element);
            element.style.setProperty("line-height", String(amount), "important");
        }
    }

    function setLetterSpacing(value) {
        const amount = Math.max(0, Math.min(1.5, Number(value) || 0));
        updateWidgetControl("af-letter", amount, " px");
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
        updateWidgetControl("af-size", 100, "%");
        updateWidgetControl("af-font", "");
        updateWidgetControl("af-line", 1.4);
        updateWidgetControl("af-letter", 0, " px");
    }

    function clamp(number, min, max) {
        const n = Number(number);
        return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min;
    }

    function hexToRgb(hex) {
        const match = String(hex || "").match(/^#?([0-9a-f]{6})$/i);
        if (!match) return null;
        const value = match[1];
        return {
            r: parseInt(value.slice(0, 2), 16),
            g: parseInt(value.slice(2, 4), 16),
            b: parseInt(value.slice(4, 6), 16)
        };
    }

    function colorToRgba(hex, alpha) {
        const rgb = hexToRgb(hex) || { r: 0, g: 114, b: 178 };
        return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
    }

    function parseRenderedRgb(value) {
        const match = String(value || "").match(/rgba?\(([^)]+)\)/i);
        if (!match) return null;
        const parts = match[1].split(/[\s,\/]+/).filter(Boolean).map(Number);
        if (parts.length < 3 || parts.slice(0, 3).some(n => !Number.isFinite(n))) return null;
        return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
    }

    function colorsAreClose(renderedColor, targetHex) {
        const rendered = parseRenderedRgb(renderedColor);
        const target = hexToRgb(targetHex);
        if (!rendered || !target || rendered.a < 0.15) return false;
        const distance = Math.sqrt(
            Math.pow(rendered.r - target.r, 2) +
            Math.pow(rendered.g - target.g, 2) +
            Math.pow(rendered.b - target.b, 2)
        );
        /* A moderate tolerance catches common shade variants while reducing accidental replacements. */
        return distance <= 95;
    }

    function rememberInline(map, element, property) {
        let properties = map.get(element);
        if (!properties) {
            properties = new Map();
            map.set(element, properties);
        }
        if (!properties.has(property)) {
            properties.set(property, {
                value: element.style.getPropertyValue(property),
                priority: element.style.getPropertyPriority(property)
            });
        }
    }

    function restorePropertyMap(map, clear = true) {
        for (const [element, properties] of map) {
            if (!element?.style) continue;
            for (const [property, saved] of properties) {
                if (saved.value) {
                    element.style.setProperty(property, saved.value, saved.priority);
                } else {
                    element.style.removeProperty(property);
                }
            }
        }
        if (clear) map.clear();
    }

    function getPageElements() {
        if (!document.body) return [];
        return Array.from(document.body.querySelectorAll("*"))
            .slice(0, MAX_ELEMENTS_PER_SCAN)
            .filter(element => !isAsterickNode(element) &&
                !["SCRIPT", "STYLE", "NOSCRIPT", "META", "LINK", "HEAD"].includes(element.tagName));
    }

    const RECOLOR_PROPERTIES = [
        "color", "background-color", "border-top-color", "border-right-color",
        "border-bottom-color", "border-left-color", "outline-color"
    ];

    function applyColourReplacement(element) {
        if (!visualSettings.remapEnabled || !element?.isConnected || isAsterickNode(element)) return;
        if (colourOriginals.has(element)) return;
        const computed = getComputedStyle(element);
        let changed = false;
        for (const property of RECOLOR_PROPERTIES) {
            const rendered = computed.getPropertyValue(property);
            if (!colorsAreClose(rendered, visualSettings.remapFrom)) continue;
            rememberInline(colourOriginals, element, property);
            element.style.setProperty(property, visualSettings.remapTo, "important");
            changed = true;
        }
        if (changed) element.classList.add("asterick-colour-remapped");
    }

    function restoreColourReplacement() {
        restorePropertyMap(colourOriginals, true);
        document.querySelectorAll(".asterick-colour-remapped")
            .forEach(element => element.classList.remove("asterick-colour-remapped"));
    }

    function applyShadowReduction(element) {
        const amount = clamp(visualSettings.shadowReduction, 0, 100);
        if (amount <= 0 || !element?.isConnected || isAsterickNode(element)) return;
        if (shadowOriginals.has(element)) return;
        const computedShadow = getComputedStyle(element).boxShadow;
        if (!computedShadow || computedShadow === "none") return;
        rememberInline(shadowOriginals, element, "box-shadow");
        if (amount >= 100) {
            element.style.setProperty("box-shadow", "none", "important");
        } else {
            const opacity = Math.max(0.015, 0.13 * (1 - amount / 100));
            const blur = Math.max(1, Math.round(10 - amount / 12));
            element.style.setProperty(
                "box-shadow",
                `0 2px ${blur}px rgba(29, 43, 62, ${opacity.toFixed(3)})`,
                "important"
            );
        }
    }

    function ensureSharpnessFilter() {
        if (sharpnessSvg || !document.body) return;
        sharpnessSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        sharpnessSvg.setAttribute("id", "asterick-sharpness-defs");
        sharpnessSvg.setAttribute("aria-hidden", "true");
        sharpnessSvg.style.cssText = "position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;opacity:0";
        const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
        const filter = document.createElementNS("http://www.w3.org/2000/svg", "filter");
        filter.setAttribute("id", "asterick-image-sharpness");
        filter.setAttribute("x", "-10%");
        filter.setAttribute("y", "-10%");
        filter.setAttribute("width", "120%");
        filter.setAttribute("height", "120%");
        sharpnessKernel = document.createElementNS("http://www.w3.org/2000/svg", "feConvolveMatrix");
        sharpnessKernel.setAttribute("order", "3");
        sharpnessKernel.setAttribute("preserveAlpha", "true");
        filter.appendChild(sharpnessKernel);
        defs.appendChild(filter);
        sharpnessSvg.appendChild(defs);
        document.body.appendChild(sharpnessSvg);
    }

    function updateSharpnessKernel() {
        const amount = clamp(visualSettings.sharpness, 0, 100) / 100;
        const strength = amount * 0.32;
        if (!sharpnessKernel) return;
        sharpnessKernel.setAttribute(
            "kernelMatrix",
            `0 ${-strength} 0 ${-strength} ${1 + 4 * strength} ${-strength} 0 ${-strength} 0`
        );
    }

    function applySharpness(element) {
        if (Number(visualSettings.sharpness) <= 0 || !element?.isConnected || isAsterickNode(element)) return;
        if (!/^(IMG|VIDEO|CANVAS)$/.test(element.tagName)) return;
        ensureSharpnessFilter();
        updateSharpnessKernel();
        if (imageFilterOriginals.has(element)) return;
        rememberInline(imageFilterOriginals, element, "filter");
        const computedFilter = getComputedStyle(element).filter;
        const additional = computedFilter && computedFilter !== "none" ? ` ${computedFilter}` : "";
        element.style.setProperty("filter", `url(#asterick-image-sharpness)${additional}`, "important");
        element.classList.add("asterick-sharpened-image");
    }

    function restoreSharpness() {
        restorePropertyMap(imageFilterOriginals, true);
        document.querySelectorAll(".asterick-sharpened-image")
            .forEach(element => element.classList.remove("asterick-sharpened-image"));
        sharpnessSvg?.remove();
        sharpnessSvg = null;
        sharpnessKernel = null;
    }

    function applyVisualAdjustments(settings = {}, save = true) {
        const previous = visualSettings;
        visualSettings = {
            ...visualSettings,
            ...settings,
            contrast: clamp(settings.contrast ?? visualSettings.contrast, 80, 160),
            saturation: clamp(settings.saturation ?? visualSettings.saturation, 40, 160),
            brightness: clamp(settings.brightness ?? visualSettings.brightness, 80, 120),
            sharpness: clamp(settings.sharpness ?? visualSettings.sharpness, 0, 100),
            shadowReduction: clamp(settings.shadowReduction ?? visualSettings.shadowReduction, 0, 100),
            highlightIntensity: clamp(settings.highlightIntensity ?? visualSettings.highlightIntensity, 10, 100),
            emphasizeControls: Boolean(settings.emphasizeControls ?? visualSettings.emphasizeControls),
            highlightColor: /^#[0-9a-f]{6}$/i.test(settings.highlightColor || "") ? settings.highlightColor : visualSettings.highlightColor,
            remapEnabled: Boolean(settings.remapEnabled ?? visualSettings.remapEnabled),
            remapFrom: /^#[0-9a-f]{6}$/i.test(settings.remapFrom || "") ? settings.remapFrom : visualSettings.remapFrom,
            remapTo: /^#[0-9a-f]{6}$/i.test(settings.remapTo || "") ? settings.remapTo : visualSettings.remapTo
        };

        if (Object.keys(DEFAULT_VISUAL_SETTINGS).every(key => previous[key] === visualSettings[key])) return;

        updateWidgetControl("af-contrast-level", visualSettings.contrast, "%");
        updateWidgetControl("af-saturation", visualSettings.saturation, "%");
        const root = document.documentElement;
        root.style.setProperty("--asterick-adjust-contrast", (visualSettings.contrast / 100).toFixed(2));
        root.style.setProperty("--asterick-adjust-saturation", (visualSettings.saturation / 100).toFixed(2));
        root.style.setProperty("--asterick-adjust-brightness", (visualSettings.brightness / 100).toFixed(2));
        root.style.setProperty("--asterick-highlight-color", visualSettings.highlightColor);
        root.style.setProperty("--asterick-highlight-bg", colorToRgba(visualSettings.highlightColor, visualSettings.highlightIntensity / 100 * 0.22));
        root.style.setProperty("--asterick-highlight-border", colorToRgba(visualSettings.highlightColor, visualSettings.highlightIntensity / 100 * 0.9));

        const imageFiltersOn = visualSettings.sharpness > 0;
        const visualGlobalOn = visualSettings.contrast !== 100 || visualSettings.saturation !== 100 || visualSettings.brightness !== 100;
        root.classList.toggle("asterick-visual-adjusted", visualGlobalOn);
        root.classList.toggle("asterick-emphasize-controls", visualSettings.emphasizeControls);

        if (previous.remapEnabled !== visualSettings.remapEnabled ||
            previous.remapFrom !== visualSettings.remapFrom ||
            previous.remapTo !== visualSettings.remapTo) {
            restoreColourReplacement();
        }
        if (previous.shadowReduction !== visualSettings.shadowReduction) {
            restorePropertyMap(shadowOriginals, true);
        }
        if ((previous.sharpness > 0) !== imageFiltersOn) {
            restoreSharpness();
        } else if (previous.sharpness !== visualSettings.sharpness && visualSettings.sharpness > 0) {
            restoreSharpness();
        }

        const needsElementPass = Boolean(
            visualSettings.remapEnabled ||
            visualSettings.shadowReduction > 0 ||
            visualSettings.sharpness > 0
        );
        const elements = needsElementPass ? getPageElements() : [];
        for (const element of elements) {
            if (visualSettings.shadowReduction > 0) applyShadowReduction(element);
            if (visualSettings.remapEnabled) applyColourReplacement(element);
            if (visualSettings.sharpness > 0) applySharpness(element);
        }

        if (visualSettings.remapEnabled || visualSettings.shadowReduction > 0 || visualSettings.sharpness > 0) {
            startDynamicMonitoring();
            if (usesSurfaceScan()) scheduleScan(0);
        } else if (!usesSurfaceScan()) {
            stopDynamicMonitoring();
        }

        if (save && chrome?.storage?.local) {
            chrome.storage.local.set({ asterickVisualSettings: visualSettings })
                .catch(error => console.debug("Asterick visual settings save failed", error));
        }
    }

    function setContrast(enabled) {
        applyVisualAdjustments({ contrast: enabled ? 125 : 100 }, false);
    }

    function createFloatingWidget() {
        if (!document.body || document.getElementById("asterick-host")) return;

        host = document.createElement("div");
        host.id = "asterick-host";
        shadow = host.attachShadow({ mode: "open" });

        const style = document.createElement("style");
        style.textContent = `
            :host { all: initial; }
            .wrapper { pointer-events: none; }
            .fab, .panel { pointer-events: auto; }
            .wrapper:not(:has(.panel.open)) .fab:not(:focus) { display:var(--ay-launcher,revert); }
            @media (prefers-reduced-transparency: reduce) {
                .wrapper :is(.panel,.fab) { background: #fcf9fd; backdrop-filter: none; }
            }
            * { box-sizing: border-box; }
            .wrapper { position: fixed; z-index: 2147483647; right: 24px; bottom: 24px; font-family: Inter,system-ui,-apple-system,"Segoe UI",sans-serif; color:#253247; }
            .fab { width:48px;height:48px;border:1px solid rgba(255,255,255,.92);border-radius:50%;background:linear-gradient(145deg,rgba(255,255,255,.88),rgba(221,234,250,.62));color:#26374d;font:800 30px/46px system-ui,sans-serif;text-align:center;cursor:grab;box-shadow:0 9px 28px rgba(35,55,85,.16),inset 0 1px 0 rgba(255,255,255,.95);backdrop-filter:blur(20px) saturate(145%);-webkit-backdrop-filter:blur(20px) saturate(145%); }
            .panel { display:none;position:absolute;right:0;bottom:60px;width:min(310px,calc(100vw - 40px));max-height:65vh;overflow:auto;padding:16px;border:1px solid rgba(255,255,255,.9);border-radius:20px;background:linear-gradient(145deg,rgba(255,255,255,.84),rgba(241,247,255,.68));color:#253247;box-shadow:0 18px 44px rgba(35,55,85,.16),inset 0 1px 0 rgba(255,255,255,.9);backdrop-filter:blur(24px) saturate(145%);-webkit-backdrop-filter:blur(24px) saturate(145%);font:13px/1.45 system-ui,sans-serif; }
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
        fab.setAttribute("aria-label", "Asterick settings");
        fab.setAttribute("aria-expanded", "false");
        const panel = document.createElement("section");
        panel.className = "panel";
        panel.innerHTML = `
            <div class="title">Asterick</div>
            <div class="sub">Accessibility · calmer colours, fonts and spacing</div>
            <div class="row"><div><label class="label" for="af-toggle">Calm Focus</label><div class="small">${sites ? "Adapt supported " + sites.site + " pages." : amazonView ? "Apply the plum shopping theme across Amazon." : "Turn bright panels into soft, translucent glass surfaces."}</div></div><input class="toggle" id="af-toggle" type="checkbox"></div>
            <div class="row"><label class="label" for="af-strength">Intensity</label><select class="select" id="af-strength"><option value="gentle">Gentle</option><option value="balanced" selected>Balanced</option><option value="strong">Strong</option></select></div>
            <div class="row"><label class="label" for="af-treatment">Colour style</label><select class="select" id="af-treatment"><option value="pastel" selected>Glass pastels (preserve hue)</option><option value="muted">Cool frosted glass</option></select></div>
            <div class="divider"></div>
            <div class="row"><label class="label" for="af-size">Text size</label><div><input class="slider" id="af-size" type="range" min="80" max="150" step="5" value="100"><span id="af-size-value">100%</span></div></div>
            <div class="row"><label class="label" for="af-font">Font</label><select class="select" id="af-font"><option value="">Website default</option><option value="Arial, sans-serif">Arial</option><option value="Verdana, sans-serif">Verdana</option><option value="Tahoma, sans-serif">Tahoma</option><option value="Georgia, serif">Georgia</option><option value="Trebuchet MS, sans-serif">Trebuchet MS</option></select></div>
            <div class="row"><label class="label" for="af-line">Line spacing</label><div><input class="slider" id="af-line" type="range" min="1.0" max="1.9" step="0.1" value="1.4"><span id="af-line-value">1.4</span></div></div>
            <div class="row"><label class="label" for="af-letter">Letter spacing</label><div><input class="slider" id="af-letter" type="range" min="0" max="1.5" step="0.1" value="0"><span id="af-letter-value">0 px</span></div></div>
            <div class="divider"></div>
            <div class="small">Visual adjustments</div>
            <div class="row"><label class="label" for="af-contrast-level">Contrast</label><div><input class="slider" id="af-contrast-level" type="range" min="80" max="160" step="5" value="100"><span id="af-contrast-level-value">100%</span></div></div>
            <div class="row"><label class="label" for="af-saturation">Saturation</label><div><input class="slider" id="af-saturation" type="range" min="40" max="160" step="5" value="100"><span id="af-saturation-value">100%</span></div></div>
            <div class="small">For custom colour replacement, highlight cues, image sharpness and shadows, open the Asterick toolbar popup.</div>
            <div class="status" id="af-status" role="status">Calm Focus is off.</div>
        `;
        if (!focusKey) {
            panel.querySelector("#af-toggle").disabled = true;
            panel.querySelector("#af-toggle").closest(".row").querySelector(".small").textContent =
                "Available on Amazon, YouTube, Wikipedia and Times of India.";
        }
        for (const id of ["af-strength", "af-treatment"]) {
            panel.querySelector("#" + id).closest(".row").style.display = "none";
        }
        wrapper.append(panel, fab);
        shadow.appendChild(wrapper);
        document.body.appendChild(host);

        toggleInput = shadow.getElementById("af-toggle");
        strengthInput = shadow.getElementById("af-strength");
        statusNode = shadow.getElementById("af-status");

        // Move only the launcher, never the focused control, calendar or player.
        // Keep the user's dragged position as the preferred resting place.
        if (sites) {
            let pending = false;
            function avoidOverlap() {
                pending = false;
                if (dragStarted || panel.classList.contains("open") || document.activeElement === host) return;
                const rect = wrapper.getBoundingClientRect();
                const focus = document.activeElement;
                const box = focus && focus !== document.body ? focus.getBoundingClientRect() : null;
                const positions = [[rect.left,rect.top],[8,innerHeight-56],[innerWidth-56,8],[8,8]];
                const spot = positions.find(([x,y]) => x >= 0 && x+48 <= innerWidth && y >= 0 && y+48 <= innerHeight &&
                    !(box && box.left < x+52 && box.right > x-4 && box.top < y+52 && box.bottom > y-4) &&
                    !document.elementsFromPoint(x+24,y+24).some(el => el.closest(
                        "video,#movie_player,ytd-player,[role=listbox],[role=dialog],:popover-open,button,input,select,textarea"
                    )));
                const offset = spot ? (spot[0]-rect.left) + "px " + (spot[1]-rect.top) + "px" : "";
                if (fab.style.translate !== offset) fab.style.translate = offset;
            }
            function schedulePosition() {
                if (pending) return;
                pending = true;
                requestAnimationFrame(avoidOverlap);
            }
            for (const name of ["focusin","resize","scroll","fullscreenchange","toggle","click"]) {
                window.addEventListener(name, schedulePosition, {capture:true, passive:true});
            }
            schedulePosition();
        }

        fab.addEventListener("click", () => {
            if (pointerMoved) { pointerMoved = false; return; }
            const open = panel.classList.toggle("open");
            fab.setAttribute("aria-expanded", String(open));
            if (open) {
                const rect = fab.getBoundingClientRect();
                panel.style.position = "fixed";
                panel.style.left = Math.max(8, Math.min(innerWidth - panel.offsetWidth - 8, rect.right - panel.offsetWidth)) + "px";
                panel.style.bottom = rect.top > innerHeight / 2 ? innerHeight - rect.top + 8 + "px" : "auto";
                panel.style.top = rect.top > innerHeight / 2 ? "auto" : rect.bottom + 8 + "px";
                panel.style.maxHeight = Math.max(rect.top - 16, innerHeight - rect.bottom - 16) + "px";
                toggleInput.focus({preventScroll: true});
            }
        });
        shadow.addEventListener("keydown", event => {
            if (event.key !== "Escape" || !panel.classList.contains("open") || event.target.matches("select")) return;
            event.stopPropagation();
            panel.classList.remove("open");
            fab.setAttribute("aria-expanded", "false");
            fab.focus({preventScroll: true});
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
            fab.style.translate = "";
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
            setFocusMode(focusActive, focusStrength, true, treatment.value);
        });

        const line = shadow.getElementById("af-line");
        line.addEventListener("input", () => {
            setLineSpacing(line.value);
            chrome.storage.local.set({ asterickLineSpacing: Number(line.value) });
        });

        const letter = shadow.getElementById("af-letter");
        letter.addEventListener("input", () => {
            setLetterSpacing(letter.value);
            chrome.storage.local.set({ asterickLetterSpacing: Number(letter.value) });
        });

        const size = shadow.getElementById("af-size");
        size.addEventListener("input", () => {
            setFontSize(size.value);
            chrome.storage.local.set({ asterickFontSize: Number(size.value) });
        });

        const font = shadow.getElementById("af-font");
        font.addEventListener("change", () => {
            setFontFamily(font.value);
            chrome.storage.local.set({ asterickFont: font.value });
        });

        const quickContrast = shadow.getElementById("af-contrast-level");
        const quickSaturation = shadow.getElementById("af-saturation");
        quickContrast.addEventListener("input", () => {
            applyVisualAdjustments({ contrast: Number(quickContrast.value) });
        });
        quickSaturation.addEventListener("input", () => {
            applyVisualAdjustments({ saturation: Number(quickSaturation.value) });
        });
    }

    function handleAsterickRuntimeMessage(message, sender, sendResponse) {
        try {
            if (!message) return false;

            switch (message.type) {
                case "ASTERICK_PING":
                    sendResponse({ success: true, version: chrome.runtime.getManifest().version, youtubeLayout: 3 });
                    return false;

                case "FOCUS":
                case "ASTERICK_SET_FOCUS":
                    setFocusMode(Boolean(message.value), message.strength || focusStrength, true, message.treatment || focusTreatment);
                    sendResponse({ success: true, enabled: focusActive, focusSupported: Boolean(focusKey), site: sites?.site, view: sites?.type, reason: sites?.reason, strength: focusStrength });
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

                case "ASTERICK_SET_VISUAL_ADJUSTMENTS":
                    applyVisualAdjustments(message.settings || {}, false);
                    sendResponse({ success: true, settings: visualSettings });
                    return false;

                case "ASTERICK_CLEAR_COLOR_REMAP":
                    visualSettings.remapEnabled = false;
                    restoreColourReplacement();
                    if (!hasDynamicVisualSettings() && !usesSurfaceScan()) stopDynamicMonitoring();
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
                        setFocusMode(false, "balanced", true, "pastel");
                        applyVisualAdjustments({ ...DEFAULT_VISUAL_SETTINGS }, false);
                        resetTypography();
                    }
                    sendResponse({ success: true });
                    return false;

                case "ASTERICK_GET_FOCUS_STATE":
                    sendResponse({ success: true, enabled: focusActive, focusSupported: Boolean(focusKey), site: sites?.site, view: sites?.type, reason: sites?.reason, strength: focusStrength, treatment: focusTreatment, visualSettings, amazonStorefront: Boolean(amazonView) });
                    return false;

                default:
                    return false;
            }
        } catch (error) {
            console.error("Asterick content-script error:", error);
            sendResponse({ success: false, error: error?.message || String(error) });
            return false;
        }
    }

    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== "local") return;
        if (focusKey && changes[focusKey]) {
            const enabled = Boolean(changes[focusKey].newValue);
            const strength = changes.asterickFocusStrength
                ? changes.asterickFocusStrength.newValue
                : focusStrength;
            const treatment = changes.asterickColorTreatment
                ? changes.asterickColorTreatment.newValue
                : focusTreatment;
            setFocusMode(enabled, strength, false, treatment);
        }
        if (changes.asterickVisualSettings) {
            applyVisualAdjustments({ ...DEFAULT_VISUAL_SETTINGS, ...changes.asterickVisualSettings.newValue }, false);
        } else if (changes.asterickContrastLevel) {
            applyVisualAdjustments({ contrast: changes.asterickContrastLevel.newValue ?? 100 }, false);
        } else if (changes.asterickContrast) {
            setContrast(Boolean(changes.asterickContrast.newValue));
        }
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
        if (sites?.site === "YouTube") {
            new MutationObserver(() => {
                if (document.body && host && !host.isConnected) document.body.append(host);
            }).observe(document.documentElement, {childList:true});
        }

        const startupRevision = focusRevision;
        chrome.storage.local.get([
            ...(focusKey ? [focusKey] : []),
            "asterickFocusStrength",
            "asterickColorTreatment",
            "asterickContrast",
            "asterickFontSize",
            "asterickFont",
            "asterickLineSpacing",
            "asterickLetterSpacing",
            "asterickVisualSettings",
            "asterickContrastLevel"
        ]).then(prefs => {
            // A popup or storage change can arrive before the startup read.
            if (focusRevision === startupRevision) setFocusMode(
                Boolean(focusKey && prefs[focusKey]),
                prefs.asterickFocusStrength || "balanced",
                false,
                prefs.asterickColorTreatment || "pastel"
            );

            if (prefs.asterickVisualSettings) {
                applyVisualAdjustments(prefs.asterickVisualSettings, false);
            } else {
                applyVisualAdjustments({ contrast: prefs.asterickContrastLevel ?? (prefs.asterickContrast ? 125 : 100) }, false);
            }

            if (prefs.asterickFontSize && Number(prefs.asterickFontSize) !== 100) {
                setFontSize(prefs.asterickFontSize);
            }

            if (prefs.asterickFont) {
                setFontFamily(prefs.asterickFont);
            }
            if (prefs.asterickLineSpacing) {
                setLineSpacing(prefs.asterickLineSpacing);
            }
            if (prefs.asterickLetterSpacing !== undefined) {
                setLetterSpacing(prefs.asterickLetterSpacing);
            }
        }).catch(error => console.debug("Asterick preference load failed", error));
    }

    start();
})();
