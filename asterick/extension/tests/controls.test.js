"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { setImmediate: nextTurn } = require("node:timers/promises");
const manifest = require("../manifest.json");

function source(file) {
    return fs.readFileSync(path.join(__dirname, "..", file), "utf8");
}

async function openPopup(prefs = {}, receiverReady = true) {
    const controls = new Map();
    for (const [, id] of source("popup/popup.html").matchAll(/\bid="([^"]+)"/g)) {
        controls.set(id, {
            value: "", classList: { add() {} },
            addEventListener(event, callback) { this[event] = callback; }
        });
    }
    const messages = [];
    const injections = [];
    const chrome = {
        runtime: { getManifest: () => manifest },
        storage: { local: { get: async () => prefs, set: async data => Object.assign(prefs, data) } },
        tabs: {
            query: async () => [{ id: 4 }],
            sendMessage: async (_tab, message) => {
                if (!receiverReady) throw new Error("No receiver");
                messages.push(message);
                return { success: true };
            }
        },
        scripting: {
            insertCSS: async () => {},
            executeScript: async ({files}) => { injections.push(...files); receiverReady = true; }
        }
    };
    vm.runInNewContext(source("popup/popup.js"), {
        document: { getElementById: id => controls.get(id) }, chrome, setTimeout, clearTimeout
    });
    await nextTurn();
    return { controls, messages, injections };
}

test("Clear disables colour replacement in storage and on the active page", async () => {
    const prefs = {};
    const { controls, messages } = await openPopup(prefs);
    await controls.get("applyRemap").click();
    assert.equal(messages.at(-1).settings.remapEnabled, true);
    await controls.get("clearRemap").click();
    assert.equal(messages.at(-1).settings.remapEnabled, false);
    assert.equal(prefs.asterickVisualSettings.remapEnabled, false);
});

test("popup reads widget contrast while retaining legacy preference support", async () => {
    for (const [prefs, expected] of [
        [{ asterickVisualSettings: { contrast: 115 }, asterickContrastLevel: 140 }, 115],
        [{ asterickContrastLevel: 110 }, 110],
        [{ asterickContrast: true }, 125]
    ]) {
        const { controls } = await openPopup(prefs);
        assert.equal(controls.get("contrastLevel").value, expected);
    }
});

test("opening the popup on an existing tab injects all manifest scripts in order", async () => {
    const { injections, messages } = await openPopup({}, false);
    assert.deepEqual(injections, manifest.content_scripts[0].js);
    assert.equal(messages.at(-1).type, "ASTERICK_GET_FOCUS_STATE");
});

test("scanner recovery restores missing dependencies and refreshes an incomplete cached report", async () => {
    for (const existingScanner of [false, true]) {
        const world = {};
        let report;
        function scan() {
            report = { schema: world.AsterickPageModel?.buildPageRepresentation() };
        }
        if (existingScanner) { world.__ASTERICK_PAGE_SCANNER__ = { scan }; scan(); }
        const chrome = {
            runtime: { onMessage: { addListener() {} }, onInstalled: { addListener() {} } },
            windows: { getLastFocused: async () => ({ id: 1 }) },
            tabs: {
                query: async () => [{ id: 4 }],
                sendMessage: async (_tab, {type}) => {
                    if (type === "ASTERICK_RUN_PAGE_SCAN") scan();
                    return { success: true, report };
                }
            },
            scripting: {
                executeScript: async ({func, files}) => {
                    if (func) return [{ result: vm.runInNewContext(`(${func})()`, {window: world}) }];
                    for (const file of files) {
                        if (file === "engine/page-model.js") world.AsterickPageModel = { buildPageRepresentation: () => "asterick.page.v1" };
                        if (file === "engine/page-scanner.js") { world.__ASTERICK_PAGE_SCANNER__ = { scan }; scan(); }
                    }
                }
            }
        };
        const context = { chrome, importScripts() {} };
        vm.runInNewContext(source("background/service-worker.js"), context);
        const recovered = await context.AsterickScannerDevTools.getActiveReport();
        assert.equal(recovered.schema, "asterick.page.v1");
    }
});
