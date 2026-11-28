console.log("Asterick service worker started");

chrome.runtime.onInstalled.addListener(() => {
    console.log("Asterick extension installed successfully.");
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log("Message received:", message);
});