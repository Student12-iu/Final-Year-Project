/* ==========================================================
   ASTERICK ACCESSIBILITY ASSISTANT 0.6.0 — POPUP CONTROLS
   ========================================================== */
"use strict";

const focusToggle = document.getElementById("focusToggle");
const focusSubtext = document.getElementById("focusSubtext");
const focusStrength = document.getElementById("focusStrength");
const colorTreatment = document.getElementById("colorTreatment");
const statusElement = document.getElementById("status");
const fontSize = document.getElementById("fontSize");
const fontSizeValue = document.getElementById("fontSizeValue");
const fontFamily = document.getElementById("fontFamily");
const lineSpacing = document.getElementById("lineSpacing");
const lineSpacingValue = document.getElementById("lineSpacingValue");
const letterSpacing = document.getElementById("letterSpacing");
const letterSpacingValue = document.getElementById("letterSpacingValue");
const contrastToggle = document.getElementById("contrastToggle");
const restoreButton = document.getElementById("restoreButton");

function setStatus(message, type = "") {
    statusElement.textContent = message;
    statusElement.className = "status";
    if (type) statusElement.classList.add(type);
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function activeTab() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tabs[0]?.id) throw new Error("No active tab was found.");
    return tabs[0];
}

function friendlyError(error) {
    return `${error?.name || "Error"}: ${error?.message || String(error)}`;
}

async function ensureContentScript(tab) {
    try {
        await chrome.tabs.sendMessage(tab.id, { type: "ASTERICK_PING" });
        return;
    } catch {
        // Inject if the existing page does not have the latest listener.
    }

    if (!chrome.scripting?.executeScript) {
        throw new Error("Page controls are unavailable. Reload Asterick and refresh this webpage.");
    }

    try {
        await chrome.scripting.insertCSS({
            target: { tabId: tab.id },
            files: ["content/content.css"]
        });
        await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ["content/content.js"]
        });
    } catch (error) {
        throw new Error(
            "Chrome could not add Asterick to this tab. Chrome internal pages and Chrome Web Store pages are restricted. " + friendlyError(error)
        );
    }

    await sleep(120);
    try {
        await chrome.tabs.sendMessage(tab.id, { type: "ASTERICK_PING" });
    } catch (error) {
        throw new Error("Asterick was injected but did not respond. Refresh the webpage. " + friendlyError(error));
    }
}

async function sendPage(message) {
    const tab = await activeTab();
    await ensureContentScript(tab);
    return chrome.tabs.sendMessage(tab.id, message);
}

function updateFocusCopy(enabled) {
    focusSubtext.textContent = enabled
        ? "On · bright surfaces softened into gentle colour"
        : "Off · original site styling";
}

async function applyFocus(enabled) {
    const strength = focusStrength.value;
    const treatment = colorTreatment.value;
    setStatus(enabled ? "Applying glass-inspired visual treatment…" : "Restoring the original page styling…");

    try {
        await chrome.storage.local.set({
            asterickFocusMode: enabled,
            asterickFocusStrength: strength,
            asterickColorTreatment: treatment
        });

        const response = await sendPage({
            type: "ASTERICK_SET_FOCUS",
            value: enabled,
            strength,
            treatment
        });

        if (!response?.success) throw new Error(response?.error || "The page did not confirm the update.");

        focusToggle.checked = enabled;
        updateFocusCopy(enabled);
        setStatus(
            enabled
                ? "Calm Focus is on. Selected high-intensity surfaces use translucent, hue-preserving glass; product imagery remains visible."
                : "Calm Focus is off. Asterick removed its visual simplification styles.",
            "success"
        );
    } catch (error) {
        focusToggle.checked = !enabled;
        setStatus(friendlyError(error), "error");
    }
}

async function syncSettings() {
    try {
        const prefs = await chrome.storage.local.get([
            "asterickFocusMode",
            "asterickFocusStrength",
            "asterickColorTreatment",
            "asterickFontSize",
            "asterickFont",
            "asterickLineSpacing",
            "asterickLetterSpacing",
            "asterickContrast"
        ]);

        focusToggle.checked = Boolean(prefs.asterickFocusMode);
        focusStrength.value = prefs.asterickFocusStrength || "balanced";
        colorTreatment.value = prefs.asterickColorTreatment || "pastel";
        fontSize.value = prefs.asterickFontSize ?? 100;
        fontSizeValue.value = `${fontSize.value}%`;
        fontFamily.value = prefs.asterickFont || "";
        lineSpacing.value = prefs.asterickLineSpacing ?? 1.4;
        lineSpacingValue.value = Number(lineSpacing.value).toFixed(1);
        letterSpacing.value = prefs.asterickLetterSpacing ?? 0;
        letterSpacingValue.value = `${Number(letterSpacing.value).toFixed(1)} px`;
        contrastToggle.checked = Boolean(prefs.asterickContrast);
        updateFocusCopy(focusToggle.checked);

        const response = await sendPage({ type: "ASTERICK_GET_FOCUS_STATE" });
        if (response?.success) {
            focusToggle.checked = response.enabled;
            focusStrength.value = response.strength || focusStrength.value;
            colorTreatment.value = response.treatment || colorTreatment.value;
            updateFocusCopy(response.enabled);
            setStatus("Connected to the active webpage.", "success");
        } else {
            setStatus("Settings loaded. Use a control to apply it to this page.");
        }
    } catch (error) {
        setStatus("Open a regular website tab, refresh it, then reopen Asterick. " + friendlyError(error), "warning");
    }
}

focusToggle.addEventListener("change", () => applyFocus(focusToggle.checked));

focusStrength.addEventListener("change", async () => {
    await chrome.storage.local.set({ asterickFocusStrength: focusStrength.value });
    if (focusToggle.checked) await applyFocus(true);
});

colorTreatment.addEventListener("change", async () => {
    await chrome.storage.local.set({ asterickColorTreatment: colorTreatment.value });
    if (focusToggle.checked) await applyFocus(true);
});

fontSize.addEventListener("input", async () => {
    fontSizeValue.value = `${fontSize.value}%`;
    await chrome.storage.local.set({ asterickFontSize: Number(fontSize.value) });
    try {
        await sendPage({ type: "FONT_SIZE", value: Number(fontSize.value) });
        setStatus(`Text size set to ${fontSize.value}%.`, "success");
    } catch (error) { setStatus(friendlyError(error), "error"); }
});

fontFamily.addEventListener("change", async () => {
    await chrome.storage.local.set({ asterickFont: fontFamily.value });
    try {
        await sendPage({ type: "FONT", value: fontFamily.value });
        setStatus("Font appearance updated.", "success");
    } catch (error) { setStatus(friendlyError(error), "error"); }
});

lineSpacing.addEventListener("input", async () => {
    lineSpacingValue.value = Number(lineSpacing.value).toFixed(1);
    await chrome.storage.local.set({ asterickLineSpacing: Number(lineSpacing.value) });
    try {
        await sendPage({ type: "LINE_SPACING", value: Number(lineSpacing.value) });
        setStatus(`Line spacing set to ${lineSpacingValue.value}.`, "success");
    } catch (error) { setStatus(friendlyError(error), "error"); }
});

letterSpacing.addEventListener("input", async () => {
    letterSpacingValue.value = `${Number(letterSpacing.value).toFixed(1)} px`;
    await chrome.storage.local.set({ asterickLetterSpacing: Number(letterSpacing.value) });
    try {
        await sendPage({ type: "LETTER_SPACING", value: Number(letterSpacing.value) });
        setStatus(`Letter spacing set to ${letterSpacingValue.value}.`, "success");
    } catch (error) { setStatus(friendlyError(error), "error"); }
});

contrastToggle.addEventListener("change", async () => {
    await chrome.storage.local.set({ asterickContrast: contrastToggle.checked });
    try {
        await sendPage({ type: "HIGH_CONTRAST", value: contrastToggle.checked });
        setStatus("High Contrast updated.", "success");
    } catch (error) { setStatus(friendlyError(error), "error"); }
});

restoreButton.addEventListener("click", async () => {
    focusToggle.checked = false;
    contrastToggle.checked = false;
    fontSize.value = 100;
    fontSizeValue.value = "100%";
    fontFamily.value = "";
    lineSpacing.value = 1.4;
    lineSpacingValue.value = "1.4";
    letterSpacing.value = 0;
    letterSpacingValue.value = "0.0 px";

    await chrome.storage.local.set({
        asterickFocusMode: false,
        asterickFocusStrength: focusStrength.value,
        asterickColorTreatment: "pastel",
        asterickContrast: false,
        asterickFontSize: 100,
        asterickFont: "",
        asterickLineSpacing: 1.4,
        asterickLetterSpacing: 0
    });

    try {
        await sendPage({ type: "MASTER", value: false });
        await sendPage({ type: "FONT_SIZE", value: 100 });
        await sendPage({ type: "FONT", value: "" });
        await sendPage({ type: "LINE_SPACING", value: 1.4 });
        await sendPage({ type: "LETTER_SPACING", value: 0 });
        updateFocusCopy(false);
        setStatus("Original page appearance restored.", "success");
    } catch (error) { setStatus(friendlyError(error), "error"); }
});

syncSettings();
