/* Asterick Calm Focus service worker.
   Page styling runs in the content script. The popup uses
   chrome.scripting to recover the content bridge if needed. */
chrome.runtime.onInstalled.addListener(() => {
    console.info("Asterick Calm Focus installed.");
});

// Read-only capability probe. The Prompt API may be unavailable in workers;
// this lets the extension diagnostics page report the actual context result.
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "ASTERICK_LANGUAGE_MODEL_CONTEXT_CHECK") return;
    sendResponse({
        context: "service-worker",
        languageModelPresent: typeof LanguageModel !== "undefined",
        availabilityMethodPresent: typeof LanguageModel !== "undefined"
            && typeof LanguageModel.availability === "function"
    });
});
