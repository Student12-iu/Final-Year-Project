/* ==========================================================
   ASTERICK 0.8.0 — VISUAL ADJUSTMENTS
   ========================================================== */
"use strict";

const $ = id => document.getElementById(id);
const focusToggle = $("focusToggle");
const focusSubtext = $("focusSubtext");
const focusStrength = $("focusStrength");
const colorTreatment = $("colorTreatment");
const statusElement = $("status");
const restoreButton = $("restoreButton");
let amazonStorefront = false;
let site = "", view = "";
let layoutReason = "";
let remapEnabledState = false;
let visualUpdateTimer = null;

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

const REMAP_PRESETS = {
    "red-blue": { from: "#d32f2f", to: "#0072b2" },
    "green-orange": { from: "#2e9d50", to: "#e69f00" },
    "yellow-blue": { from: "#fdd835", to: "#0072b2" },
    "purple-orange": { from: "#7e57c2", to: "#e69f00" }
};

function setStatus(message, type = "") {
    statusElement.textContent = message;
    statusElement.className = "status";
    if (type) statusElement.classList.add(type);
}

function friendlyError(error) {
    return `${error?.name || "Error"}: ${error?.message || String(error)}`;
}

async function activeTab() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!Number.isInteger(tabs[0]?.id)) throw new Error("No active tab was found.");
    return tabs[0];
}

async function ensureContentScript(tab) {
    let reply;
    try {
        reply = await chrome.tabs.sendMessage(tab.id, { type: "ASTERICK_PING" });
    } catch {
        // Inject latest content script if the page does not yet have a listener.
    }

    if (reply?.success) {
        if (/^https:\/\/(www\.)?youtube\.com\//.test(tab.url) && reply.youtubeLayout !== 3) {
            throw new Error("Refresh this YouTube tab to load the updated Calm Focus controls.");
        }
        return;
    }
    if (!chrome.scripting?.executeScript) {
        throw new Error("Page controls are unavailable. Reload Asterick and refresh this webpage.");
    }

    const [scripts] = chrome.runtime.getManifest().content_scripts;
    await chrome.scripting.insertCSS({
        target: { tabId: tab.id },
        files: scripts.css
    });
    await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: scripts.js
    });
}

async function sendPage(message) {
    const tab = await activeTab();
    try {
        await ensureContentScript(tab);
        const reply = await chrome.tabs.sendMessage(tab.id, message);
        if (!reply?.success) throw new Error(reply?.error || "The page did not acknowledge the request.");
        return reply;
    } catch (error) {
        throw new Error(
            "Open a regular website, refresh it and try again. " +
            "Chrome internal pages and the Chrome Web Store restrict extension scripts. " +
            friendlyError(error)
        );
    }
}

function updateFocusCopy(enabled) {
    if (site) {
        const page = view === "wiki" ? "article" : view.split("-").pop();
        focusSubtext.textContent = enabled
            ? (layoutReason || (view ? site + " · " + (page === "list" ? "train results" : page) : "Original layout kept on this page"))
            : "Off · " + site;
        return;
    }
    if (amazonStorefront) {
        focusSubtext.textContent = enabled ? "On · Amazon shopping theme" : "Off · turn on the Amazon shopping theme";
        return;
    }
    focusSubtext.textContent = enabled
        ? "On · softens visually intense surfaces"
        : "Off · original site styling";
}

function getVisualSettingsFromUI() {
    return {
        contrast: Number($("contrastLevel").value),
        saturation: Number($("saturation").value),
        brightness: Number($("brightness").value),
        sharpness: Number($("sharpness").value),
        shadowReduction: Number($("shadowReduction").value),
        emphasizeControls: $("emphasizeControls").checked,
        highlightColor: $("highlightColor").value,
        highlightIntensity: Number($("highlightIntensity").value),
        remapEnabled: remapEnabledState,
        remapFrom: $("replaceFrom").value,
        remapTo: $("replaceTo").value
    };
}

function showOutputValues() {
    $("contrastLevelValue").value = `${$("contrastLevel").value}%`;
    $("saturationValue").value = `${$("saturation").value}%`;
    $("brightnessValue").value = `${$("brightness").value}%`;
    $("sharpnessValue").value = Number($("sharpness").value) === 0 ? "Off" : `${$("sharpness").value}%`;
    const shadow = Number($("shadowReduction").value);
    $("shadowReductionValue").value = shadow === 0 ? "Original" : shadow === 100 ? "Off" : `${shadow}% less`;
    $("highlightIntensityValue").value = `${$("highlightIntensity").value}%`;
    $("fontSizeValue").value = `${$("fontSize").value}%`;
    $("lineSpacingValue").value = Number($("lineSpacing").value).toFixed(1);
    $("letterSpacingValue").value = `${Number($("letterSpacing").value).toFixed(1)} px`;
}

async function applyVisualSettings() {
    const settings = getVisualSettingsFromUI();
    showOutputValues();

    try {
        await chrome.storage.local.set({
            asterickVisualSettings: settings,
            asterickContrastLevel: settings.contrast,
            asterickContrast: settings.contrast >= 125
        });

        await sendPage({
            type: "ASTERICK_SET_VISUAL_ADJUSTMENTS",
            settings
        });

        setStatus("Visual adjustments applied to this page.", "success");
    } catch (error) {
        setStatus(friendlyError(error), "error");
    }
}

async function setRemapping(enabled) {
    const settings = { ...getVisualSettingsFromUI(), remapEnabled: enabled };

    if (enabled && settings.remapFrom.toLowerCase() === settings.remapTo.toLowerCase()) {
        setStatus("Choose two different colours.", "warning");
        return;
    }

    remapEnabledState = enabled;
    try {
        await chrome.storage.local.set({ asterickVisualSettings: settings });
        await sendPage({ type: "ASTERICK_SET_VISUAL_ADJUSTMENTS", settings });
        setStatus(enabled ? "Colour replacement applied to matching page colours." : "Custom colour replacement cleared.", "success");
    } catch (error) {
        setStatus(friendlyError(error), "error");
    }
}

async function applyFocus(enabled) {
    try {
        await chrome.storage.local.set({
            asterickFocusMode: enabled,
            asterickFocusStrength: focusStrength.value,
            asterickColorTreatment: colorTreatment.value
        });
        const response = await sendPage({
            type: "ASTERICK_SET_FOCUS",
            value: enabled,
            strength: focusStrength.value,
            treatment: colorTreatment.value
        });
        if (response && response.success === false) throw new Error(response.error || "Focus Mode update failed.");
        view = response.view || "";
        layoutReason = response.reason || "";
        focusToggle.checked = enabled;
        updateFocusCopy(enabled);
        setStatus(enabled ? (site ? focusSubtext.textContent : "Calm Focus is on.") : "Calm Focus is off; original supported styles restored.", "success");
    } catch (error) {
        focusToggle.checked = !enabled;
        setStatus(friendlyError(error), "error");
    }
}

async function changeFocusOptions() {
    await chrome.storage.local.set({
        asterickFocusStrength: focusStrength.value,
        asterickColorTreatment: colorTreatment.value
    });
    if (focusToggle.checked) await applyFocus(true);
}

function updateControlsFromPrefs(prefs) {
    const settings = {
        ...DEFAULT_VISUAL_SETTINGS,
        ...(prefs.asterickVisualSettings || {})
    };

    $("contrastLevel").value = prefs.asterickVisualSettings?.contrast ?? prefs.asterickContrastLevel ?? (prefs.asterickContrast ? 125 : 100);
    $("saturation").value = settings.saturation;
    $("brightness").value = settings.brightness;
    $("sharpness").value = settings.sharpness;
    $("shadowReduction").value = settings.shadowReduction;
    $("emphasizeControls").checked = Boolean(settings.emphasizeControls);
    $("highlightColor").value = settings.highlightColor;
    $("highlightIntensity").value = settings.highlightIntensity;
    $("replaceFrom").value = settings.remapFrom;
    $("replaceTo").value = settings.remapTo;
    remapEnabledState = Boolean(settings.remapEnabled);

    $("fontSize").value = prefs.asterickFontSize ?? 100;
    $("fontFamily").value = prefs.asterickFont || "";
    $("lineSpacing").value = prefs.asterickLineSpacing ?? 1.4;
    $("letterSpacing").value = prefs.asterickLetterSpacing ?? 0;
    focusToggle.checked = Boolean(prefs.asterickFocusMode);
    focusStrength.value = prefs.asterickFocusStrength || "balanced";
    colorTreatment.value = prefs.asterickColorTreatment || "pastel";
    updateFocusCopy(focusToggle.checked);
    showOutputValues();
}

async function syncSettings() {
    try {
        const prefs = await chrome.storage.local.get([
            "asterickFocusMode", "asterickFocusStrength", "asterickColorTreatment",
            "asterickFontSize", "asterickFont", "asterickLineSpacing", "asterickLetterSpacing",
            "asterickContrast", "asterickContrastLevel", "asterickVisualSettings"
        ]);

        updateControlsFromPrefs(prefs);
        const response = await sendPage({ type: "ASTERICK_GET_FOCUS_STATE" });
        if (response?.success) {
            amazonStorefront = Boolean(response.amazonStorefront);
            site = response.site || "";
            view = response.view || "";
            layoutReason = response.reason || "";
            $("genericFocusOptions").hidden = amazonStorefront || Boolean(site);
            focusToggle.checked = response.enabled;
            focusStrength.value = response.strength || focusStrength.value;
            colorTreatment.value = response.treatment || colorTreatment.value;
            updateFocusCopy(response.enabled);
            setStatus("Connected to the active webpage.", "success");
        } else {
            setStatus("Settings loaded. Change a control to apply settings to this page.");
        }
    } catch (error) {
        setStatus("Open a regular website, refresh it, then reopen Asterick. " + friendlyError(error), "warning");
    }
}

/* Live visual controls. */
function scheduleVisualUpdate() {
    showOutputValues();
    if (visualUpdateTimer) clearTimeout(visualUpdateTimer);
    visualUpdateTimer = setTimeout(() => {
        visualUpdateTimer = null;
        applyVisualSettings();
    }, 180);
}

[
    "contrastLevel", "saturation", "brightness", "sharpness",
    "shadowReduction", "emphasizeControls", "highlightColor", "highlightIntensity"
].forEach(id => {
    $(id).addEventListener(
        $(id).type === "range" ? "input" : "change",
        scheduleVisualUpdate
    );
});

$("colorPreset").addEventListener("change", () => {
    const preset = REMAP_PRESETS[$("colorPreset").value];
    if (preset) {
        $("replaceFrom").value = preset.from;
        $("replaceTo").value = preset.to;
    }
});

$("applyRemap").addEventListener("click", () => setRemapping(true));
$("clearRemap").addEventListener("click", () => setRemapping(false));

focusToggle.addEventListener("change", () => applyFocus(focusToggle.checked));
focusStrength.addEventListener("change", changeFocusOptions);
colorTreatment.addEventListener("change", changeFocusOptions);

$("fontSize").addEventListener("input", async () => {
    showOutputValues();
    try {
        await chrome.storage.local.set({ asterickFontSize: Number($("fontSize").value) });
        await sendPage({ type: "FONT_SIZE", value: Number($("fontSize").value) });
        setStatus("Text size updated.", "success");
    } catch (error) { setStatus(friendlyError(error), "error"); }
});

$("fontFamily").addEventListener("change", async () => {
    try {
        await chrome.storage.local.set({ asterickFont: $("fontFamily").value });
        await sendPage({ type: "FONT", value: $("fontFamily").value });
        setStatus("Font appearance updated.", "success");
    } catch (error) { setStatus(friendlyError(error), "error"); }
});

$("lineSpacing").addEventListener("input", async () => {
    showOutputValues();
    try {
        await chrome.storage.local.set({ asterickLineSpacing: Number($("lineSpacing").value) });
        await sendPage({ type: "LINE_SPACING", value: Number($("lineSpacing").value) });
    } catch (error) { setStatus(friendlyError(error), "error"); }
});

$("letterSpacing").addEventListener("input", async () => {
    showOutputValues();
    try {
        await chrome.storage.local.set({ asterickLetterSpacing: Number($("letterSpacing").value) });
        await sendPage({ type: "LETTER_SPACING", value: Number($("letterSpacing").value) });
    } catch (error) { setStatus(friendlyError(error), "error"); }
});

restoreButton.addEventListener("click", async () => {
    clearTimeout(visualUpdateTimer);
    const defaults = { ...DEFAULT_VISUAL_SETTINGS };
    $("colorPreset").value = "custom";
    updateControlsFromPrefs({});
    try {
        await chrome.storage.local.set({
            asterickFocusMode: false,
            asterickFocusStrength: "balanced",
            asterickColorTreatment: "pastel",
            asterickVisualSettings: defaults,
            asterickContrast: false,
            asterickContrastLevel: 100,
            asterickFontSize: 100,
            asterickFont: "",
            asterickLineSpacing: 1.4,
            asterickLetterSpacing: 0
        });
        await sendPage({ type: "MASTER", value: false });
        setStatus("Original supported appearance restored.", "success");
    } catch (error) {
        setStatus(friendlyError(error), "error");
    }
});

syncSettings();
