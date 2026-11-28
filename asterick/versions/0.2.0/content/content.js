
/* ==========================================================
   ASTERICK FLOATING WIDGET + CALM FOCUS MODE
   ========================================================== */

(() => {
    "use strict";

    if (window.__ASTERICK_WIDGET_LOADED__) return;

    window.__ASTERICK_WIDGET_LOADED__ = true;

    let host;
    let shadow;
    let button;
    let panel;

    let isOpen = false;
    let isDragging = false;
    let dragMoved = false;

    let dragOffsetX = 0;
    let dragOffsetY = 0;

    let focusObserver = null;
    let focusTimer = null;

    let capturePreviousVisibility = "";

    const originalTypography = new Map();

    const PROMOTION_WORDS =
        /\b(sale|flash sale|limited time|mega deal|special offer|exclusive offer|sponsored|advertisement|coupon|hurry|shop now|buy now|save \d+%|big billion|festival sale)\b/i;

    const IMPORTANT_WORDS =
        /\b(deadline|exam|examination|question papers?|results?|warning|error|success|price|total|checkout|add to cart|submit|apply|sign in|continue|delivery|out of stock|available|notice)\b/i;


    /* ======================================================
       CREATE WIDGET
       ====================================================== */

    function createWidget() {
        if (
            !document.body ||
            document.getElementById("asterick-host")
        ) {
            return;
        }

        host = document.createElement("div");
        host.id = "asterick-host";

        shadow = host.attachShadow({ mode: "open" });

        const style = document.createElement("style");

        style.textContent = `
            :host {
                all: initial;
            }

            * {
                box-sizing: border-box;
            }

            .wrapper {
                position: fixed;
                z-index: 2147483647;
                right: 25px;
                bottom: 25px;
                font-family: system-ui, sans-serif;
                color: #111827;
                user-select: none;
            }

            .asterick-button {
                width: 48px;
                height: 48px;
                padding: 0;
                border: none;
                border-radius: 50%;
                background: #111827;
                color: #fff;
                font: 700 30px/48px system-ui, sans-serif;
                text-align: center;
                cursor: grab;
                box-shadow: 0 7px 24px rgba(0,0,0,.25);
                transition: transform .15s ease;
            }

            .asterick-button:hover {
                transform: scale(1.04);
            }

            .asterick-button:active {
                cursor: grabbing;
            }

            .panel {
                display: none;
                position: absolute;
                right: 0;
                bottom: 60px;
                width: 315px;
                max-height: min(75vh, 600px);
                overflow-y: auto;
                padding: 16px;
                border: 1px solid #e5e7eb;
                border-radius: 16px;
                background: #fff;
                color: #111827;
                box-shadow: 0 15px 40px rgba(0,0,0,.2);
                font: 13px/1.45 system-ui, sans-serif;
            }

            .panel.open {
                display: block;
            }

            .title {
                margin-bottom: 3px;
                font-size: 18px;
                font-weight: 750;
            }

            .subtitle {
                margin-bottom: 14px;
                color: #6b7280;
                font-size: 12px;
            }

            .section-title {
                margin-top: 5px;
                font-size: 12px;
                font-weight: 750;
            }

            .row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                padding: 9px 0;
            }

            .label {
                font-size: 12px;
                font-weight: 650;
            }

            .description {
                margin-top: 2px;
                color: #6b7280;
                font-size: 10px;
            }

            .slider {
                width: 125px;
                accent-color: #111827;
            }

            .select {
                max-width: 150px;
                padding: 6px;
                border: 1px solid #d1d5db;
                border-radius: 7px;
                background: #fff;
                color: #111827;
                font-size: 11px;
            }

            .toggle {
                width: 17px;
                height: 17px;
                accent-color: #111827;
            }

            .divider {
                height: 1px;
                margin: 10px 0;
                background: #e5e7eb;
            }

            .note {
                margin-top: 10px;
                padding: 9px;
                border-radius: 9px;
                background: #f3f4f6;
                color: #4b5563;
                font-size: 10px;
                line-height: 1.5;
            }
        `;

        shadow.appendChild(style);

        const wrapper = document.createElement("div");
        wrapper.className = "wrapper";

        button = document.createElement("button");
        button.className = "asterick-button";
        button.type = "button";
        button.textContent = "*";
        button.title = "Open Asterick";

        panel = document.createElement("div");
        panel.className = "panel";

        panel.innerHTML = `
            <div class="title">Asterick</div>

            <div class="subtitle">
                Page understanding and accessibility controls.
            </div>

            <div class="section-title">Text appearance</div>

            <div class="row">
                <span class="label">Text size</span>
                <div>
                    <input
                        id="ast-size"
                        class="slider"
                        type="range"
                        min="80"
                        max="150"
                        step="5"
                        value="100"
                    />
                    <span id="ast-size-value">100%</span>
                </div>
            </div>

            <div class="row">
                <span class="label">Font style</span>
                <select id="ast-font" class="select">
                    <option value="">Website default</option>
                    <option value="Arial, sans-serif">Arial</option>
                    <option value="Verdana, sans-serif">Verdana</option>
                    <option value="Tahoma, sans-serif">Tahoma</option>
                    <option value="Georgia, serif">Georgia</option>
                    <option value="Trebuchet MS, sans-serif">
                        Trebuchet MS
                    </option>
                    <option value="OpenDyslexic, Arial, sans-serif">
                        OpenDyslexic fallback
                    </option>
                </select>
            </div>

            <div class="divider"></div>

            <div class="section-title">Visual accessibility</div>

            <div class="row">
                <div>
                    <div class="label">Focus Mode</div>
                    <div class="description">
                        Neutralize flashy surfaces and reduce motion.
                    </div>
                </div>
                <input
                    id="ast-focus"
                    class="toggle"
                    type="checkbox"
                />
            </div>

            <div class="row">
                <div>
                    <div class="label">High Contrast</div>
                    <div class="description">
                        Preserve the contrast effect you liked.
                    </div>
                </div>
                <input
                    id="ast-contrast"
                    class="toggle"
                    type="checkbox"
                />
            </div>

            <div class="note">
                Focus Mode mutes visual effects but does not
                deliberately delete text, banners, links or buttons.
            </div>
        `;

        wrapper.appendChild(panel);
        wrapper.appendChild(button);
        shadow.appendChild(wrapper);
        document.body.appendChild(host);

        button.addEventListener("click", togglePanel);
        button.addEventListener("mousedown", startDrag);

        shadow.getElementById("ast-size")
            .addEventListener("input", event => {
                const value = Number(event.target.value);

                shadow.getElementById("ast-size-value")
                    .textContent = value + "%";

                setFontSize(value);
            });

        shadow.getElementById("ast-font")
            .addEventListener("change", event => {
                setFontFamily(event.target.value);
            });

        shadow.getElementById("ast-focus")
            .addEventListener("change", event => {
                setFocusMode(event.target.checked);
            });

        shadow.getElementById("ast-contrast")
            .addEventListener("change", event => {
                setHighContrast(event.target.checked);
            });
    }


    function togglePanel() {
        if (isDragging || dragMoved) {
            dragMoved = false;
            return;
        }

        isOpen = !isOpen;

        panel.classList.toggle("open", isOpen);
    }


    /* ======================================================
       TEXT SCALING AND FONT CHOICES
       ====================================================== */

    function hasDirectText(element) {
        return Array.from(element.childNodes).some(node =>
            node.nodeType === Node.TEXT_NODE &&
            cleanText(node.nodeValue)
        );
    }


    function getTextTargets() {
        if (!document.body) return [];

        return Array.from(
            document.body.querySelectorAll("*")
        ).filter(element => {
            if (element.closest("#asterick-host")) return false;

            if (
                ["SCRIPT", "STYLE", "NOSCRIPT", "SVG",
                 "PATH", "META", "LINK"].includes(element.tagName)
            ) {
                return false;
            }

            if (!hasDirectText(element)) return false;

            const style = getComputedStyle(element);

            return (
                style.display !== "none" &&
                style.visibility !== "hidden"
            );
        });
    }


    function rememberTypography(element) {
        if (originalTypography.has(element)) {
            return originalTypography.get(element);
        }

        const style = element.style;
        const computed = getComputedStyle(element);

        const saved = {
            size: style.getPropertyValue("font-size"),
            sizePriority: style.getPropertyPriority("font-size"),
            family: style.getPropertyValue("font-family"),
            familyPriority: style.getPropertyPriority("font-family"),
            baseSize: parseFloat(computed.fontSize) || 16
        };

        originalTypography.set(element, saved);

        return saved;
    }


    function restoreTypographyProperty(element, property) {
        const saved = originalTypography.get(element);

        if (!saved) return;

        const sizeProperty = property === "font-size";

        const oldValue = sizeProperty ? saved.size : saved.family;
        const oldPriority =
            sizeProperty ? saved.sizePriority : saved.familyPriority;

        if (oldValue) {
            element.style.setProperty(
                property,
                oldValue,
                oldPriority
            );
        } else {
            element.style.removeProperty(property);
        }
    }


    function setFontSize(percent) {
        const scale = Math.max(
            0.8,
            Math.min(1.5, Number(percent) / 100)
        );

        for (const element of getTextTargets()) {
            const saved = rememberTypography(element);

            element.style.setProperty(
                "font-size",
                (saved.baseSize * scale) + "px",
                "important"
            );
        }
    }


    function setFontFamily(family) {
        for (const element of getTextTargets()) {
            rememberTypography(element);

            if (family) {
                element.style.setProperty(
                    "font-family",
                    family,
                    "important"
                );
            } else {
                restoreTypographyProperty(element, "font-family");
            }
        }
    }


    function resetTypography() {
        for (const [element] of originalTypography) {
            if (!element.isConnected) continue;

            restoreTypographyProperty(element, "font-size");
            restoreTypographyProperty(element, "font-family");
        }

        originalTypography.clear();

        const size = shadow?.getElementById("ast-size");
        const sizeValue = shadow?.getElementById("ast-size-value");
        const font = shadow?.getElementById("ast-font");

        if (size) size.value = "100";
        if (sizeValue) sizeValue.textContent = "100%";
        if (font) font.value = "";
    }


    /* ======================================================
       CALM FOCUS MODE
       ====================================================== */

    function colorSaturation(color) {
        const numbers = color.match(/[\d.]+/g);

        if (!numbers || numbers.length < 3) return 0;

        const r = Number(numbers[0]) / 255;
        const g = Number(numbers[1]) / 255;
        const b = Number(numbers[2]) / 255;

        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const delta = max - min;

        if (delta === 0) return 0;

        const lightness = (max + min) / 2;

        return delta / (1 - Math.abs(2 * lightness - 1));
    }


    function isImportantSurface(text) {
        return IMPORTANT_WORDS.test(text);
    }


    function neutralizeVisualOverload(element) {
        if (!element.isConnected) return;

        if (element.closest("#asterick-host")) return;

        const tag = element.tagName.toLowerCase();

        if (
            ["body", "html", "main", "article"].includes(tag)
        ) {
            return;
        }

        const rect = element.getBoundingClientRect();

        if (rect.width <= 0 || rect.height <= 0) return;

        const area = rect.width * rect.height;
        const viewportArea =
            window.innerWidth * window.innerHeight;

        const text = cleanText(
            (element.innerText || "").slice(0, 350) + " " +
            (element.getAttribute("aria-label") || "") + " " +
            (element.getAttribute("alt") || "") + " " +
            (element.getAttribute("title") || "")
        );

        const style = getComputedStyle(element);

        const saturation = colorSaturation(
            style.backgroundColor
        );

        const hasGradient =
            /gradient\(/i.test(style.backgroundImage);

        const hasImageBackground =
            style.backgroundImage !== "none";

        const aspectRatio =
            rect.width / Math.max(1, rect.height);

        const largeColorSurface =
            area > 11000 &&
            saturation > 0.48;

        const decorativeGradient =
            hasGradient &&
            area > 14000;

        const wideVisualBanner =
            (
                tag === "img" ||
                hasImageBackground ||
                tag === "picture"
            ) &&
            rect.width > window.innerWidth * 0.42 &&
            aspectRatio > 2.0 &&
            rect.height > 65;

        const promotion =
            PROMOTION_WORDS.test(text) &&
            area > 7000;

        /*
         * Preserve semantically important status and action
         * surfaces unless they match a clear promotional
         * pattern. Even muted banners remain visible.
         */
        const important = isImportantSurface(text);

        const shouldMute =
            wideVisualBanner ||
            decorativeGradient ||
            (
                largeColorSurface &&
                (!important || promotion)
            ) ||
            promotion;

        if (shouldMute) {
            element.classList.add(
                "asterick-focus-muted"
            );
        } else {
            element.classList.remove(
                "asterick-focus-muted"
            );
        }
    }


    function applyCalmVisualRules() {
        if (!document.body) return;

        const elements = Array.from(
            document.body.querySelectorAll("*")
        ).slice(0, 7000);

        for (const element of elements) {
            try {
                neutralizeVisualOverload(element);
            } catch (error) {
                console.debug(
                    "Asterick skipped a visual element:",
                    error
                );
            }
        }
    }


    function clearCalmVisualRules() {
        document
            .querySelectorAll(".asterick-focus-muted")
            .forEach(element => {
                element.classList.remove(
                    "asterick-focus-muted"
                );
            });
    }


    function setFocusMode(enabled) {
        const html = document.documentElement;

        html.classList.toggle(
            "asterick-focus",
            Boolean(enabled)
        );

        if (focusObserver) {
            focusObserver.disconnect();
            focusObserver = null;
        }

        if (focusTimer) {
            clearTimeout(focusTimer);
            focusTimer = null;
        }

        if (!enabled) {
            clearCalmVisualRules();
            return;
        }

        applyCalmVisualRules();

        /*
         * Support dynamically inserted promotional cards and
         * images, such as content loaded while scrolling.
         */
        focusObserver = new MutationObserver(() => {
            if (focusTimer) return;

            focusTimer = setTimeout(() => {
                focusTimer = null;

                if (
                    document.documentElement.classList
                        .contains("asterick-focus")
                ) {
                    applyCalmVisualRules();
                }
            }, 350);
        });

        focusObserver.observe(document.body, {
            childList: true,
            subtree: true
        });
    }


    function setHighContrast(enabled) {
        document.documentElement.classList.toggle(
            "asterick-contrast",
            Boolean(enabled)
        );
    }


    /* ======================================================
       FLOATING BUTTON DRAGGING
       ====================================================== */

    function startDrag(event) {
        if (event.button !== 0) return;

        const startX = event.clientX;
        const startY = event.clientY;

        const rect = button.getBoundingClientRect();

        dragOffsetX = event.clientX - rect.left;
        dragOffsetY = event.clientY - rect.top;

        dragMoved = false;

        const move = moveEvent => {
            const dx = moveEvent.clientX - startX;
            const dy = moveEvent.clientY - startY;

            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
                isDragging = true;
                dragMoved = true;
            }

            if (!isDragging) return;

            const left = moveEvent.clientX - dragOffsetX;
            const top = moveEvent.clientY - dragOffsetY;

            const wrapper = button.parentElement;

            const maxLeft = window.innerWidth - 58;
            const maxTop = window.innerHeight - 58;

            wrapper.style.left =
                Math.max(10, Math.min(maxLeft, left)) + "px";

            wrapper.style.top =
                Math.max(10, Math.min(maxTop, top)) + "px";

            wrapper.style.right = "auto";
            wrapper.style.bottom = "auto";
        };

        const stop = () => {
            document.removeEventListener("mousemove", move);
            document.removeEventListener("mouseup", stop);

            isDragging = false;

            setTimeout(() => {
                dragMoved = false;
            }, 70);
        };

        document.addEventListener("mousemove", move);
        document.addEventListener("mouseup", stop);
    }


    /* ======================================================
       EXTENSION MESSAGES
       ====================================================== */

    chrome.runtime.onMessage.addListener(
        (message, sender, sendResponse) => {
            try {
                if (!message) return false;

                switch (message.type) {
                    case "ASTERICK_EXTRACT_PAGE": {
                        const result =
                            window.asterickAnalyzer.extractPage(
                                message.task || ""
                            );

                        sendResponse({
                            success: true,
                            ...result
                        });

                        return false;
                    }

                    case "ASTERICK_GET_PAGE_INFO":
                        sendResponse({
                            success: true,
                            ...window.asterickAnalyzer.getPageInfo()
                        });

                        return false;

                    case "ASTERICK_GET_VISIBLE_CANDIDATES":
                        sendResponse({
                            success: true,
                            candidates:
                                window.asterickAnalyzer
                                    .getVisibleCandidates()
                        });

                        return false;

                    case "ASTERICK_SCROLL_TO": {
                        const requested = Number(message.top) || 0;

                        window.scrollTo(
                            0,
                            Math.max(0, requested)
                        );

                        requestAnimationFrame(() => {
                            sendResponse({
                                success: true,
                                scrollY: window.scrollY
                            });
                        });

                        return true;
                    }

                    case "ASTERICK_PREPARE_CAPTURE":
                        capturePreviousVisibility =
                            host?.style.visibility || "";

                        if (host) {
                            host.style.visibility = "hidden";
                        }

                        document.documentElement.classList.add(
                            "asterick-capture-mode"
                        );

                        sendResponse({ success: true });
                        return false;

                    case "ASTERICK_RESTORE_CAPTURE":
                        if (host) {
                            host.style.visibility =
                                capturePreviousVisibility;
                        }

                        document.documentElement.classList.remove(
                            "asterick-capture-mode"
                        );

                        sendResponse({ success: true });
                        return false;

                    case "ASTERICK_APPLY_AI_RESULTS":
                        sendResponse({
                            success: true,
                            ...window.asterickAnalyzer.applyAIResults(
                                message.importantBlocks || []
                            )
                        });

                        return false;

                    case "ASTERICK_CLEAR_AI_HIGHLIGHTS":
                        window.asterickAnalyzer.removeHighlights();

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
                        setFocusMode(message.value);
                        sendResponse({ success: true });
                        return false;

                    case "HIGH_CONTRAST":
                        setHighContrast(message.value);
                        sendResponse({ success: true });
                        return false;

                    case "MASTER":
                        if (!message.value) {
                            setFocusMode(false);
                            setHighContrast(false);
                            window.asterickAnalyzer.removeHighlights();
                            resetTypography();
                        }

                        sendResponse({ success: true });
                        return false;

                    case "WARM_MODE":
                        /* Warm Mode is intentionally removed. */
                        sendResponse({ success: true });
                        return false;

                    default:
                        return false;
                }
            } catch (error) {
                console.error(
                    "Asterick content error:",
                    error
                );

                sendResponse({
                    success: false,
                    error: error.message
                });

                return false;
            }
        }
    );


    /* ======================================================
       START
       ====================================================== */

    function start() {
        if (!document.body) {
            requestAnimationFrame(start);
            return;
        }

        createWidget();
    }

    start();
})();