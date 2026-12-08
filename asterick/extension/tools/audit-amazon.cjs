// Optional live audit. Run with Playwright and Chrome for Testing installed.
// node tools/audit-amazon.cjs [https://www.amazon.in/path ...]
"use strict";

const path = require("node:path");
const { chromium } = require("playwright");

function snapshot() {
    // Compare the same native elements across the toggle. Ignore colours, typefaces,
    // page offsets and the shared header so they cannot inflate body layout coverage.
    const chrome = "header,footer,#navbar,#navFooter,#nav-top,#shortcut-menu,#rhf,#asterick-host,[data-asterick-owned]";
    const selector = "a[href],button,input:not([type=hidden]),select,h1,h2,h3,img";
    const ids = window.asterickAuditIds ||= new WeakMap();
    const readings = [];
    const cache = new Map();
    function geometry(el) {
        if (cache.has(el)) return cache.get(el);
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        const value = [s.display, s.padding, s.gap, Math.round(r.width), Math.round(r.height)].join("|");
        cache.set(el, value);
        return value;
    }
    function read(root) {
        for (const el of root.querySelectorAll("*")) {
            if (el.closest(chrome)) continue;
            if (el.shadowRoot) read(el.shadowRoot);
            if (!el.matches(selector) || el.closest("[hidden],[aria-hidden=true],.a-offscreen")) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 8 || r.height < 8 || r.right <= 0 || r.left >= innerWidth || getComputedStyle(el).visibility !== "visible") continue;
            if (!ids.has(el)) ids.set(el, window.asterickAuditSequence = (window.asterickAuditSequence || 0) + 1);
            const local = [geometry(el)];
            let n = el;
            for (let depth = 0; depth < 3; depth++) {
                n = n.parentElement || n.getRootNode().host;
                if (!n || n === document.body || n.id === "a-page") break;
                local.push(geometry(n));
            }
            readings.push([ids.get(el), local.join("/")]);
        }
    }
    read(document);
    return readings;
}

async function run() {
    const supplied = process.argv.slice(2);
    if (supplied.some(url => !/^https:\/\/www\.amazon\.in\//.test(url))) throw new Error("Use public https://www.amazon.in/ URLs.");
    const context = await chromium.launchPersistentContext("", {
        executablePath: chromium.executablePath(), chromiumSandbox: true,
        ignoreDefaultArgs: ["--disable-extensions"], args: ["--enable-unsafe-extension-debugging"]
    });
    try {
        const protocol = await context.browser().newBrowserCDPSession();
        const { id } = await protocol.send("Extensions.loadUnpacked", {path:path.resolve(__dirname, "..")});
        const worker = context.serviceWorkers().find(w => w.url().includes(id)) || await context.waitForEvent("serviceworker");
        const toggle = on => worker.evaluate(value => chrome.storage.local.set({asterickFocusMode:value}), on);
        const page = await context.newPage();
        const pay = "https://www.amazon.in/amazonpay/home";
        const destinations = new Map(supplied.map(url => [url, new URL(url).pathname]));
        if (!destinations.size) {
            await page.goto(pay, {waitUntil:"domcontentloaded"});
            await page.locator("#nav-xshop a[href]").first().waitFor({state:"attached"});
            for (const [url, name] of await page.locator("#nav-xshop a[href]").evaluateAll(links =>
                links.filter(a => a.origin === location.origin).map(a => [a.href, a.textContent.trim()]))) destinations.set(url, name);
            for (const [name, endpoint] of Object.entries({Home:"/", Cart:"/gp/cart/view.html", Account:"/gp/css/homepage.html", Search:"/s?k=shoes"})) {
                destinations.set(new URL(endpoint, pay).href, name);
            }
        }
        for (const [url, name] of destinations) {
            try {
                await toggle(false);
                const response = await page.goto(url, {waitUntil:"domcontentloaded", timeout:35000});
                await page.waitForTimeout(1200);
                const before = new Map(await page.evaluate(snapshot));
                await toggle(true);
                await page.locator("html.asterick-amazon-glass").waitFor({timeout:6000});
                await page.waitForTimeout(800);
                const after = await page.evaluate(snapshot);
                const shared = after.filter(([id]) => before.has(id));
                const changed = shared.filter(([id, signature]) => before.get(id) !== signature).length;
                const resultsGrid = await page.locator("[data-asterick-owned] dialog:modal .grid .card").count();
                console.log(JSON.stringify({name, path:new URL(page.url()).pathname, status:response.status(),
                    before:before.size, matched:shared.length, changed, resultsGrid,
                    changedPercent:shared.length ? Math.round(100 * changed / shared.length) : null}));
            } catch (error) {
                console.log(JSON.stringify({name, error:error.message.split("\n")[0]}));
                process.exitCode = 1;
            }
        }
    } finally { await context.close(); }
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });
