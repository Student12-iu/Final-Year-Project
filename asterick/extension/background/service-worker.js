/* Asterick Calm Focus service worker.
   Page styling runs in the content script. The popup uses
   chrome.scripting to recover the content bridge if needed. */
importScripts("product-mask.js");

chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.type !== "ASTERICK_PRODUCT_MASK" ||
        !/^https:\/\/(?:www\.)?amazon\.(?:in|com)\//.test(sender.url || "")) return;
    productMask(message.url).then(reply, () => reply(null));
    return true;
});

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

// Developer-only inspection helper. Run from this extension service worker's
// DevTools console; the page scanner and report remain in the content-script
// isolated world and are reached through the existing runtime message protocol.
async function getScannerTargetTab() {
    let focusedWindow;
    try {
        focusedWindow = await chrome.windows.getLastFocused({ windowTypes: ["normal"] });
    } catch (error) {
        throw new Error(`Could not determine the last-focused Chrome window: ${error?.message || String(error)}`);
    }

    if (!focusedWindow || !Number.isInteger(focusedWindow.id) || focusedWindow.id === chrome.windows.WINDOW_ID_NONE) {
        throw new Error("No available Chrome browser window is focused. Focus a browser window with the page to scan, then retry.");
    }

    let activeTabs;
    try {
        activeTabs = (await chrome.tabs.query({ active: true, windowId: focusedWindow.id }))
            .filter(tab => Number.isInteger(tab.id));
    } catch (error) {
        throw new Error(`Could not query the active tab in the focused Chrome window: ${error?.message || String(error)}`);
    }

    if (!activeTabs.length) {
        throw new Error("No active tab was found in the last-focused Chrome window. Select a webpage tab and retry.");
    }
    if (activeTabs.length > 1) {
        throw new Error(`Chrome returned ${activeTabs.length} active tabs in the last-focused window. Select one tab and retry.`);
    }

    return activeTabs[0];
}

async function sendScannerMessage(tab, type) {
    const restrictedProtocol = /^(?:about|chrome|chrome-extension|devtools|edge|view-source):/i;
    if (restrictedProtocol.test(tab.url || tab.pendingUrl || "")) {
        throw new Error(`Injection unavailable for tab ${tab.id}: browser-internal and extension pages cannot host the page scanner.`);
    }

    try {
        const response = await chrome.tabs.sendMessage(tab.id, { type });
        if (!response) {
            throw new Error(`No scanner message handler responded to ${type}.`);
        }
        return response;
    } catch (error) {
        const phase = error?.message?.startsWith("No scanner message handler") ? "Initialization failed" : "Messaging failed";
        throw new Error(`${phase} for ${type} in tab ${tab.id}: ${error?.message || String(error)}`);
    }
}

async function inspectTabScriptState(tab) {
    try {
        const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id, frameIds: [0] },
            world: "ISOLATED",
            func: () => ({
                scannerReady: Boolean(window.__ASTERICK_PAGE_SCANNER__ && typeof window.__ASTERICK_PAGE_SCANNER__.scan === "function"),
                modelReady: typeof window.AsterickPageModel?.buildPageRepresentation === "function"
            })
        });
        const state = results?.[0]?.result;
        if (!state) throw new Error("Chrome returned no top-frame injection state.");
        return state;
    } catch (error) {
        throw new Error(`Injection probe failed for tab ${tab.id}: ${error?.message || String(error)}`);
    }
}

async function injectExtensionFiles(tab, files) {
    try {
        await chrome.scripting.executeScript({
            target: { tabId: tab.id, frameIds: [0] },
            world: "ISOLATED",
            files
        });
    } catch (error) {
        throw new Error(`Injection failed for tab ${tab.id} (${files.join(", ")}): ${error?.message || String(error)}`);
    }
}

async function ensureScannerScripts(tab) {
    const restrictedProtocol = /^(?:about|chrome|chrome-extension|devtools|edge|view-source):/i;
    if (restrictedProtocol.test(tab.url || tab.pendingUrl || "")) {
        throw new Error(`Injection unavailable for tab ${tab.id}: browser-internal and extension pages cannot host the page scanner.`);
    }

    let ping = null;
    try {
        ping = await chrome.tabs.sendMessage(tab.id, { type: "ASTERICK_PING" });
    } catch (_) {
        // A missing receiver is recoverable by bootstrapping the declared files below.
    }

    const state = await inspectTabScriptState(tab);
    const files = [];
    if (!state.modelReady) files.push("engine/page-model.js");
    if (!state.scannerReady) files.push("engine/page-scanner.js");
    if (!ping?.success) {
        const [declared] = chrome.runtime.getManifest().content_scripts;
        files.push(...declared.js.filter(file => file.startsWith("content/")));
        try {
            await chrome.scripting.insertCSS({
                target: { tabId: tab.id, frameIds: [0] },
                files: declared.css
            });
        } catch (error) {
            throw new Error(`Stylesheet injection failed in tab ${tab.id}: ${error?.message || String(error)}`);
        }
    }
    if (files.length) await injectExtensionFiles(tab, files);

    const verifiedState = await inspectTabScriptState(tab);
    if (!verifiedState.modelReady || !verifiedState.scannerReady) {
        throw new Error(`Initialization failed in tab ${tab.id}: scanner or page model unavailable after injection.`);
    }
    if (state.scannerReady && !state.modelReady) {
        const refreshed = await sendScannerMessage(tab, "ASTERICK_RUN_PAGE_SCAN");
        if (!refreshed.success) throw new Error(refreshed.error || "Could not refresh the scanner report.");
    }

    if (!ping?.success) {
        let verifiedPing;
        try {
            verifiedPing = await chrome.tabs.sendMessage(tab.id, { type: "ASTERICK_PING" });
        } catch (error) {
            throw new Error(`Messaging verification failed in tab ${tab.id} after content script injection: ${error?.message || String(error)}`);
        }
        if (!verifiedPing?.success) {
            throw new Error(`Initialization failed in tab ${tab.id}: content script loaded but ASTERICK_PING did not succeed.`);
        }
    }
}

async function getActiveScannerReport() {
    const tab = await getScannerTargetTab();

    await ensureScannerScripts(tab);
    const response = await sendScannerMessage(tab, "ASTERICK_GET_PAGE_SCAN");
    if (!response?.success || !response.report) {
        throw new Error(response?.error || `Report retrieval failed for tab ${tab.id}: no scan report is available yet.`);
    }
    return response.report;
}

globalThis.AsterickScannerDevTools = Object.freeze({
    async inspectActiveTab() {
        const report = await getActiveScannerReport();
        const productCards = report.components.filter(component => component.role === "product-card");
        console.group(`[Asterick Scanner DevTools] ${report.page.hostname} — ${report.metrics.classifiedComponents} components`);
        console.log("Report summary and truncation:", {
            scannerVersion: report.scannerVersion,
            page: report.page,
            reason: report.reason,
            scannedAt: report.scannedAt,
            classification: report.classification,
            imageInterpretation: report.imageInterpretation,
            metrics: report.metrics
        });
        console.log("All structured component records:", report.components);
        console.log("Product-card records:", productCards);
        console.log("Copy JSON: copy(JSON.stringify(await AsterickScannerDevTools.getActiveReport(), null, 2))");
        console.groupEnd();
        return report;
    },

    getActiveReport: getActiveScannerReport,

    async scanActiveTab() {
        const tab = await getScannerTargetTab();
        await ensureScannerScripts(tab);
        const response = await sendScannerMessage(tab, "ASTERICK_RUN_PAGE_SCAN");
        if (!response?.success || !response.report) {
            throw new Error(response?.error || `Scanner execution failed for tab ${tab.id}: no report was returned.`);
        }
        return response.report;
    },

    async scanTab(tabId) {
        if (!Number.isInteger(tabId) || tabId < 0) {
            throw new TypeError("scanTab(tabId) requires a non-negative integer Chrome tab ID.");
        }

        let tab;
        try {
            tab = await chrome.tabs.get(tabId);
        } catch (error) {
            throw new Error(`Could not find Chrome tab ${tabId}: ${error?.message || String(error)}`);
        }

        await ensureScannerScripts(tab);
        const response = await sendScannerMessage(tab, "ASTERICK_RUN_PAGE_SCAN");
        if (!response?.success || !response.report) {
            throw new Error(response?.error || `Scanner execution failed for tab ${tabId}: no report was returned.`);
        }
        return response.report;
    }
});
