/* ==========================================================
   ASTERICK POPUP — FIND & FOCUS
   ========================================================== */
"use strict";

const taskInput = document.getElementById("taskInput");
const analyzeButton = document.getElementById("analyzeButton");
const stopButton = document.getElementById("stopButton");
const checkAiButton = document.getElementById("checkAiButton");
const prepareAiButton = document.getElementById("prepareAiButton");
const statusElement = document.getElementById("status");
const resultSummary = document.getElementById("resultSummary");
const resultsContainer = document.getElementById("results");
const fontSizeSlider = document.getElementById("fontSizeSlider");
const fontSizeValue = document.getElementById("fontSizeValue");
const fontSelect = document.getElementById("fontSelect");
const focusToggle = document.getElementById("focusToggle");
const contrastToggle = document.getElementById("contrastToggle");
let modelPreparedThisPopup = false;

function errorDetails(error) {
  const name = error?.name || "Error";
  const message = error?.message || String(error);
  let detail = `${name}: ${message}`;
  if (error?.requested !== undefined || error?.contextWindow !== undefined) {
    detail += ` (requested=${error.requested ?? "?"}, contextWindow=${error.contextWindow ?? "?"})`;
  }
  return detail;
}

function setStatus(message, kind = "") {
  statusElement.textContent = message;
  statusElement.className = "status";
  if (kind) statusElement.classList.add(kind);
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tabs.length || !Number.isInteger(tabs[0].id)) {
    throw new Error("Could not identify the active tab.");
  }
  return tabs[0];
}

function isMissingReceiver(error) {
  const text = String(error?.message || error || "").toLowerCase();
  return text.includes("receiving end does not exist") ||
    text.includes("could not establish connection") ||
    text.includes("message port closed") ||
    text.includes("no tab with id");
}

async function recoverContentScript(tabId) {
  if (!chrome.scripting?.executeScript) {
    throw new Error("Chrome scripting permission is unavailable. Reload the extension and grant it access to this site.");
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      try { window.asterickFinder?.clearAll?.(); } catch {}
      try { delete window.__ASTERICK_WIDGET_BOOTED__; } catch {}
      try { delete window.__ASTERICK_FINDER_VERSION__; } catch {}
      try { delete window.asterickFinder; } catch {}
      try { document.getElementById("asterick-host")?.remove(); } catch {}
      try {
        document.querySelectorAll(".asterick-intent-target,.asterick-unrelated-dimmed,.asterick-ai-element-highlight,.asterick-focus-muted")
          .forEach(element => element.classList.remove("asterick-intent-target", "asterick-unrelated-dimmed", "asterick-ai-element-highlight", "asterick-focus-muted"));
        document.documentElement.classList.remove("asterick-focus", "asterick-contrast");
        if (window.CSS?.highlights) CSS.highlights.delete("asterick-ai-highlight");
      } catch {}
    }
  });

  await chrome.scripting.insertCSS({
    target: { tabId },
    files: ["content/content.css"]
  });

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content/analyzer.js", "content/content.js"]
  });

  await wait(100);
}

async function sendPageMessage(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (firstError) {
    if (!isMissingReceiver(firstError)) {
      throw new Error(errorDetails(firstError));
    }

    try {
      setStatus("Repairing the connection to this page...");
      await recoverContentScript(tabId);
      const ping = await chrome.tabs.sendMessage(tabId, { type: "ASTERICK_PING" });
      if (!ping?.success) throw new Error("The injected Asterick content script did not answer its ping.");
      return await chrome.tabs.sendMessage(tabId, message);
    } catch (recoveryError) {
      throw new Error(
        "Asterick cannot connect to this tab. This can happen on Chrome internal pages, the Chrome Web Store, PDFs, or when site access is blocked. Open chrome://extensions, reload Asterick, and refresh the site. " +
        "Initial error: " + errorDetails(firstError) + "; recovery error: " + errorDetails(recoveryError)
      );
    }
  }
}

async function ensureContentReady(tabId) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, { type: "ASTERICK_PING" });
    if (response?.success && response.version === "0.4.1") return true;
    if (response?.success) {
      setStatus("Updating the Asterick page connection...");
      await recoverContentScript(tabId);
      const updated = await chrome.tabs.sendMessage(tabId, { type: "ASTERICK_PING" });
      if (updated?.success && updated.version === "0.4.1") return true;
      throw new Error("The updated Asterick content script did not answer its version check.");
    }
  } catch (error) {
    if (!isMissingReceiver(error)) throw error;
  }

  await recoverContentScript(tabId);
  const response = await chrome.tabs.sendMessage(tabId, { type: "ASTERICK_PING" });
  if (!response?.success) throw new Error("Asterick was injected but did not respond. Refresh the page once and retry.");
  return true;
}

async function checkAiStatus() {
  checkAiButton.disabled = true;
  setStatus("Checking model availability for text and image input...");
  try {
    const result = await chrome.runtime.sendMessage({ type: "ASTERICK_GET_AI_STATUS" });
    if (!result?.success) {
      setStatus(result?.error ? errorDetails(result.error) : (result?.message || "Gemini Nano is unsupported here. Local matching remains available."), "warning");
      return;
    }
    const textStates = {
      available: "Gemini Nano is available for text. Prepare it to run a test inference.",
      downloadable: "Gemini Nano download is required. Click Prepare on-device AI to begin.",
      downloading: "Gemini Nano is downloading. Check again when Chrome finishes.",
      unavailable: "Gemini Nano is unavailable on this device or Chrome version. Local matching remains available."
    };
    const imageStates = {
      available: "image input available",
      downloadable: "image model download required",
      downloading: "image model downloading",
      unavailable: "image input unavailable",
      unsupported: "image input unsupported"
    };
    const kind = result.text === "unavailable" || result.text === "unsupported" ? "warning" : "";
    const textStatus = result.text === "available" && modelPreparedThisPopup
      ? "Gemini Nano is ready; the test inference succeeded in this popup session."
      : (textStates[result.text] || `Text model state: ${result.text}.`);
    setStatus(`${textStatus} Visual analysis: ${imageStates[result.image] || result.image}.`, kind);
  } catch (error) {
    setStatus("Model availability check failed: " + errorDetails(error), "error");
  } finally {
    checkAiButton.disabled = false;
  }
}

async function prepareOnDeviceAI() {
  prepareAiButton.disabled = true;
  let session = null;
  try {
    if (typeof LanguageModel === "undefined" || typeof LanguageModel.availability !== "function") {
      throw new Error("The LanguageModel API is not exposed in this popup. Check AI for the service-worker status and use local matching if unavailable.");
    }
    setStatus("Checking text model availability...");
    const options = {
      expectedInputs: [{ type: "text", languages: ["en"] }],
      expectedOutputs: [{ type: "text", languages: ["en"] }]
    };
    const availability = await LanguageModel.availability(options);
    if (availability === "unavailable") throw new Error("Gemini Nano is unavailable on this device or Chrome version.");
    if (availability === "downloading") {
      setStatus("Gemini Nano is already downloading in Chrome. Check AI again when it finishes.", "warning");
      return;
    }
    if (availability !== "available" && availability !== "downloadable") {
      throw new Error(`Gemini Nano cannot be prepared here (availability: ${availability}).`);
    }
    setStatus(availability === "downloadable" ? "Starting the on-device model download..." : "Initializing Gemini Nano and running a test inference...");
    session = await LanguageModel.create({
      ...options,
      topK: 1,
      temperature: 0.1,
      monitor(monitor) {
        monitor.addEventListener("downloadprogress", event => {
          const percent = Math.round(Math.max(0, Math.min(1, event.loaded)) * 100);
          setStatus(`Downloading Gemini Nano: ${percent}%`);
        });
      }
    });
    const inference = await session.prompt("Return exactly the word READY.");
    if (!/ready/i.test(String(inference))) throw new Error("The minimal inference check returned an unexpected response.");
    modelPreparedThisPopup = true;
    setStatus("Gemini Nano is ready; its test inference succeeded.", "success");
  } catch (error) {
    console.error("Asterick model preparation failed:", error?.name, error?.message || String(error));
    setStatus("Model initialization failed: " + errorDetails(error), "error");
  } finally {
    try { session?.destroy(); } catch (error) { console.warn("Gemini Nano session cleanup failed:", errorDetails(error)); }
    prepareAiButton.disabled = false;
  }
}

async function startFindAndFocus() {
  const task = taskInput.value.trim();
  if (!task) {
    setStatus("Enter a task, for example: shoes under ₹5,000.", "warning");
    taskInput.focus();
    return;
  }

  analyzeButton.disabled = true;
  resultSummary.textContent = "";
  resultsContainer.replaceChildren();

  try {
    setStatus("Connecting to the webpage...");
    const tab = await getActiveTab();
    await ensureContentReady(tab.id);

    const saveResponse = await chrome.runtime.sendMessage({
      type: "ASTERICK_SET_ACTIVE_INTENT",
      tabId: tab.id,
      task
    });
    if (!saveResponse?.success) {
      throw new Error(saveResponse?.error?.message || "Could not save the current objective for navigation continuity.");
    }

    const startResponse = await sendPageMessage(tab.id, {
      type: "ASTERICK_BEGIN_INTENT",
      task
    });

    if (!startResponse?.success) {
      throw new Error(startResponse?.error?.message || startResponse?.error || "The webpage did not start Find & Focus.");
    }

    resultSummary.textContent = "Asterick is finding the objective across this page. Results will be highlighted and unrelated cards dimmed. If the result is on another page, Asterick can continue after same-tab navigation.";
    setStatus("Find & Focus started. Watch the page status and scroll for newly loaded matches.", "success");
  } catch (error) {
    console.error("Asterick Find & Focus start failure:", error?.name, error?.message || String(error), error?.stack);
    setStatus(errorDetails(error), "error");
  } finally {
    analyzeButton.disabled = false;
  }
}

async function stopFindAndFocus() {
  try {
    const tab = await getActiveTab();
    try {
      await sendPageMessage(tab.id, { type: "ASTERICK_STOP_INTENT" });
    } catch (error) {
      console.debug("Page stop command could not be delivered:", errorDetails(error));
    }
    await chrome.runtime.sendMessage({ type: "ASTERICK_CLEAR_ACTIVE_INTENT", tabId: tab.id });
    resultSummary.textContent = "The current objective was stopped.";
    resultsContainer.replaceChildren();
    setStatus("Find & Focus stopped.", "success");
  } catch (error) {
    setStatus(errorDetails(error), "error");
  }
}

async function sendControlMessage(message) {
  try {
    const tab = await getActiveTab();
    await ensureContentReady(tab.id);
    const response = await sendPageMessage(tab.id, message);
    if (response?.success === false) throw new Error(response?.error?.message || response?.error || "Control was rejected.");
  } catch (error) {
    setStatus(errorDetails(error), "error");
  }
}

analyzeButton.addEventListener("click", startFindAndFocus);
stopButton.addEventListener("click", stopFindAndFocus);
checkAiButton.addEventListener("click", checkAiStatus);
prepareAiButton.addEventListener("click", prepareOnDeviceAI);

fontSizeSlider.addEventListener("input", () => {
  fontSizeValue.textContent = fontSizeSlider.value + "%";
  sendControlMessage({ type: "FONT_SIZE", value: Number(fontSizeSlider.value) });
});

fontSelect.addEventListener("change", () => {
  sendControlMessage({ type: "FONT", value: fontSelect.value });
});

focusToggle.addEventListener("change", () => {
  sendControlMessage({ type: "FOCUS", value: focusToggle.checked });
});

contrastToggle.addEventListener("change", () => {
  sendControlMessage({ type: "HIGH_CONTRAST", value: contrastToggle.checked });
});

chrome.runtime.onMessage.addListener(message => {
  if (!message || message.type !== "ASTERICK_PROGRESS") return;
  setStatus(message.message || "Asterick is working...", message.kind || "");
});

fontSizeValue.textContent = fontSizeSlider.value + "%";
checkAiStatus();
