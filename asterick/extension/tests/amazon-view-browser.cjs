"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

test("Amazon glass view follows native controls, updates and restores", async t => {
    const ctx = await chromium.launchPersistentContext("", {
        executablePath: chromium.executablePath(), chromiumSandbox: true,
        ignoreDefaultArgs: ["--disable-extensions"], args: ["--enable-unsafe-extension-debugging"]
    });
    t.after(() => ctx.close());
    const protocol = await ctx.browser().newBrowserCDPSession();
    const { id } = await protocol.send("Extensions.loadUnpacked", {path: path.resolve(__dirname, "..")});
    const page = await ctx.newPage();
    const product = (asin, title) => `<article data-component-type="s-search-result" data-asin="${asin}">
        <h2>Brand</h2><a href="/dp/${asin}"><h2>${title}</h2></a>
        <span class="a-price"><span class="a-offscreen">₹999</span></span>
        <span class="s-sponsored-label-text">Sponsored</span></article>`;
    await page.route("https://www.amazon.in/**", route => route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: new URL(route.request().url()).pathname.startsWith("/dp/")
            ? '<main id="dp-container"><div id="centerCol"><h1 id="productTitle">Walking Shoes</h1><button onclick="this.textContent=\'Blue selected\'">Blue</button></div></main>'
            : `<form action="/s"><input id="twotabsearchtextbox" name="k" value="Shoes"></form>
            <aside id="s-refinements"><a href="/s?k=red">Red</a></aside>
            <select id="s-result-sort-select" onchange="document.body.dataset.sort=this.value">
                <option>Featured</option><option value="price">Low price</option></select>
            ${product("B012345678", "Walking Shoes")}
            <nav class="s-pagination-strip"><a href="/s?k=next">Next</a></nav>`
    }));
    await page.goto("https://www.amazon.in/s?k=shoes");
    const worker = ctx.serviceWorkers().find(w => w.url().includes(id)) || await ctx.waitForEvent("serviceworker");
    const popup = await ctx.newPage();
    await popup.goto(`chrome-extension://${id}/popup/popup.html`);
    await page.bringToFront();
    await popup.reload();
    await popup.locator("#amazonView").check();
    const dialog = page.getByRole("dialog");
    const first = dialog.getByRole("link", {name: /Walking Shoes/});
    assert.match(await first.innerText(), /Sponsored/);
    assert.match(await first.innerText(), /₹999/);
    assert.match(await first.getAttribute("href"), /\/dp\/B012345678$/);
    assert.equal(await dialog.getByRole("searchbox").inputValue(), "Shoes");
    await first.click();
    await page.waitForURL("**/dp/B012345678");
    assert.equal(await dialog.count(), 0);
    await page.locator("html.asterick-product-glass #productTitle").waitFor();
    await page.getByRole("button", {name:"Blue", exact:true}).click();
    await page.getByRole("button", {name:"Blue selected"}).waitFor();
    await page.goBack();
    await dialog.getByRole("combobox").selectOption("price");
    assert.equal(await page.locator("body").getAttribute("data-sort"), "price");
    await page.evaluate(html => document.body.insertAdjacentHTML("beforeend", html), product("B012345679", "Trail Shoes"));
    await dialog.getByRole("link", {name: /Trail Shoes/}).waitFor();
    await dialog.locator("summary").click();
    await dialog.getByRole("link", {name:"Red", exact:true}).click();
    await page.waitForURL("**/s?k=red");
    await dialog.getByRole("link", {name:"Next"}).click();
    await page.waitForURL("**/s?k=next");
    await dialog.getByRole("searchbox").fill("boots");
    await dialog.getByRole("button", {name:"Search", exact:true}).click();
    await page.waitForURL("**/s?k=boots");
    await page.setViewportSize({width:390,height:844});
    await dialog.waitFor();
    assert.ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth));
    await dialog.getByRole("button", {name:"Original view"}).click();
    await dialog.waitFor({state:"detached"});
    assert.equal(await page.locator("#twotabsearchtextbox").isVisible(), true);
    assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get("asterickAmazonResultsView")).asterickAmazonResultsView), false);
});
