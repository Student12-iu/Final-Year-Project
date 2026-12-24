"use strict";
// Local-only measurement. Run with the same Playwright installation as the browser suite.
const {chromium} = require("playwright");
const path = require("node:path");
const assert = require("node:assert/strict");
const url = "https://www.youtube.com/";
async function sample(page, worker, enabled) {
    await page.goto(url);
    if (worker) await page.locator("#asterick-host").waitFor({state:"attached"});
    const toggle = async on => worker.evaluate(async value => {
        const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
        const [{result}] = await chrome.scripting.executeScript({target:{tabId:tab.id},args:[value],func:on=>{
            const start = performance.now();
            window.AsterickSites.setEnabled(on,()=>{});
            document.body.getBoundingClientRect();
            return Math.round((performance.now()-start)*10)/10;
        }});
        return result;
    },on);
    await page.waitForTimeout(200);
    const enable = enabled ? await toggle(true) : null;
    const stats = await page.evaluate(async enabled=>{
        const grid = document.getElementById("contents");
        const frame = () => new Promise(requestAnimationFrame);
        const layout = [], bursts = [], tasks = [], gaps = [], reconcile = [];
        const observer = new PerformanceObserver(list=>tasks.push(...list.getEntries().map(e=>e.duration)));
        observer.observe({type:"longtask"});
        const shifts = new PerformanceObserver(list=>layout.push(...list.getEntries().map(e=>e.value)));
        shifts.observe({type:"layout-shift"});
        let previous = await frame();
        for (let i=0;i<10;i++) {
            const start = performance.now();
            const batch = document.createDocumentFragment();
            for(let j=0;j<20;j++) {
                const node = grid.firstElementChild.cloneNode(true);
                node.querySelector("a").href = "/watch?v=" + (100+i*20+j);
                batch.append(node);
            }
            grid.append(batch);
            scrollBy(0,120);
            const card = grid.lastElementChild;
            const radius = getComputedStyle(card).borderRadius;
            if ((radius==="16px") !== enabled) throw Error("Card did not receive expected layout");
            // A new optional shelf requires JS reconciliation, unlike CSS-only cards.
            if (enabled) {
                const shelf = document.createElement("ytd-rich-shelf-renderer");
                shelf.setAttribute("is-shorts","");
                shelf.innerHTML = '<a href="/shorts/1">Shorts</a>';
                grid.append(shelf);
            }
            for(let j=0;j<90;j++) {
                const time = await frame();
                if (!j) bursts.push(Math.round(performance.now()-start));
                gaps.push(Math.round(time-previous));
                previous = time;
                const button = grid.querySelector('[data-asterick-owned=media-choice]');
                if (enabled && button?.nextElementSibling === grid.lastElementChild && reconcile.length === i) {
                    reconcile.push(Math.round(performance.now()-start));
                }
                if (performance.now()-start >= 130) break;
            }
            if (enabled) grid.lastElementChild.remove();
            await new Promise(resolve=>setTimeout(resolve,100));
            previous = await frame();
        }
        observer.disconnect(); shifts.disconnect();
        return {bursts, reconcile, slowFrames:gaps.filter(g=>g>33).length, worstFrame:Math.max(...gaps),
            longTasks:tasks,shift:layout.reduce((a,b)=>a+b,0),cards:grid.children.length};
    },enabled);
    assert.equal(stats.cards,300);
    if (enabled) assert.equal(stats.reconcile.length,10);
    const disable = enabled ? await toggle(false) : null;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("HeapProfiler.collectGarbage");
    const {nodes,jsEventListeners} = await cdp.send("Memory.getDOMCounters");
    const {usedSize} = await cdp.send("Runtime.getHeapUsage");
    await cdp.detach();
    return {enable,disable,...stats,nodes,jsEventListeners,heapKB:Math.round(usedSize/1024)};
}
(async()=>{
    const ctx = await chromium.launchPersistentContext("",{
        executablePath:chromium.executablePath(),chromiumSandbox:true,
        ignoreDefaultArgs:["--disable-extensions"],args:["--enable-unsafe-extension-debugging"]
    });
    try {
        const p = await ctx.newPage();
        await p.setViewportSize({width:1440,height:900});
        const html = '<!doctype html><link rel=icon href="data:,"><style>ytd-app,ytd-browse,ytd-rich-item-renderer {display:block}h3{height:70px}</style>' +
            '<ytd-app><main><ytd-browse><ytd-rich-grid-renderer><div id=contents>' +
            Array.from({length:100},(_,i)=>'<ytd-rich-item-renderer><h3><a href="/watch?v='+i+'">Railway</a></h3></ytd-rich-item-renderer>').join("")+
            '</div></ytd-rich-grid-renderer></ytd-browse></main></ytd-app>';
        await ctx.route("**/*", r=>r.request().url() === url ? r.fulfill({body:html,contentType:"text/html"}) : r.abort());
        let worker;
        for (const mode of ["native","off","on"]) {
            if (mode === "off") {
                const cdp = await ctx.browser().newBrowserCDPSession();
                await cdp.send("Extensions.loadUnpacked",{path:path.resolve(__dirname,"..")});
                worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
            }
            for(let i=0;i<3;i++) console.log(JSON.stringify({mode,...await sample(p,worker,mode==="on")}));
        }
    } finally { await ctx.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
