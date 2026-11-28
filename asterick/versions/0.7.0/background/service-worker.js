/* Asterick Calm Focus service worker.
   Page styling runs in the content script. The popup uses
   chrome.scripting to recover the content bridge if needed. */
chrome.runtime.onInstalled.addListener(() => {
    console.info("Asterick Calm Focus installed.");
});
