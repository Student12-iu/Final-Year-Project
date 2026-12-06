"use strict";

// Optional browser regression. Requires Playwright and its Chrome for Testing binary.
// Run with node --test tests/scanner-browser.cjs from the extension directory.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

test("the unpacked scanner isolates story prose and updates paper links once per DOM node", async t => {
    const context = await chromium.launchPersistentContext("", {
        executablePath: chromium.executablePath(),
        chromiumSandbox: true,
        ignoreDefaultArgs: ["--disable-extensions"],
        args: ["--enable-unsafe-extension-debugging"]
    });
    t.after(() => context.close());
    const protocol = await context.browser().newBrowserCDPSession();
    const { id } = await protocol.send("Extensions.loadUnpacked", { path: path.resolve(__dirname, "..") });
    const isScannerWorker = worker => worker.url() === `chrome-extension://${id}/background/service-worker.js`;
    const worker = context.serviceWorkers().find(isScannerWorker) ||
        await context.waitForEvent("serviceworker", { predicate: isScannerWorker });

    const url = "https://scanner.example.test/list";
    const first = "An article can link to a university while keeping all the surrounding words in a single paragraph.";
    const second = "Its closing sentence should survive even when the publisher inserts a recommendation immediately afterwards.";
    const page = await context.newPage();
    await page.route(url, route => route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><meta charset="utf-8">
            <div class="innerbody"><nav>Navigation</nav><h1>Exam results</h1>
              <div data-articlebody="1"><div>
                ${first.replace("a university", "<a href='/university'>a university</a>")}
                <span class="id-r-component br"></span>${second}
                <div class="cdatainfo">You Can Also Check: <a href="/local">Local news</a></div>
              </div></div><aside>Related stories</aside></div>
            <table><tbody><tr><td>English Paper II: <a href="/eng-a.pdf">Set A</a></td></tr></tbody></table>
            <button>Load more</button>
            <script>
              document.querySelector("button").onclick = () => {
                document.querySelector("tbody").insertAdjacentHTML("beforeend",
                  '<tr><td>Hindi Paper II: <a href="/hin-a.pdf">Set A</a></td></tr>');
              };
            </script>`
    }));
    await page.goto(url);
    const tabId = await worker.evaluate(async url => (await chrome.tabs.query({ url }))[0].id, url);
    const before = await worker.evaluate(id => AsterickScannerDevTools.scanTab(id), tabId);
    assert.deepEqual(before.articles.map(a => [a.headline, a.paragraphs]), [["Exam results", [first, second]]]);
    const papers = report => report.components.filter(c => c.role === "link" && c.href.endsWith(".pdf"));
    assert.equal(papers(before).length, 1);
    const [original] = papers(before);
    await page.getByRole("button", { name: "Load more" }).click();
    // Read the cached report. Forcing a scan here would mask observer regressions.
    const after = await worker.evaluate(async tabId => {
        const deadline = Date.now() + 10000;
        while (Date.now() < deadline) {
            const { report } = await chrome.tabs.sendMessage(tabId, { type: "ASTERICK_GET_PAGE_SCAN" });
            if (report.components.some(c => c.href?.endsWith("/hin-a.pdf"))) return report;
            await new Promise(resolve => setTimeout(resolve, 150));
        }
        throw new Error("The new paper never appeared in the cached report");
    }, tabId);
    assert.equal(after.reason, "dynamic-content-update");
    assert.ok(after.metrics.observerScanCount > before.metrics.observerScanCount);
    assert.equal(papers(after)[0].componentId, original.componentId);
    assert.deepEqual(papers(after).map(c => [c.linkContext, c.text, new URL(c.href).pathname]), [
        ["English Paper II", "Set A", "/eng-a.pdf"], ["Hindi Paper II", "Set A", "/hin-a.pdf"]
    ]);
    assert.deepEqual(after.pageRepresentation.components.filter(c => c.linkContext).map(c => c.linkContext),
        ["English Paper II", "Hindi Paper II"]);
});
