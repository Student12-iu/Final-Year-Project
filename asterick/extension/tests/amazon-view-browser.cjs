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
    const photoUrl = "https://m.media-amazon.com/images/I/test-product.png";
    const photo = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 100;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, 100, 100);
        ctx.fillStyle = "navy";
        ctx.fillRect(15, 30, 70, 40);
        ctx.fillStyle = "white";
        ctx.fillRect(23, 35, 54, 30);
        return canvas.toDataURL().split(",")[1];
    });
    await ctx.route(photoUrl, route => route.fulfill({
        contentType: "image/png", body: Buffer.from(photo, "base64")
    }));
    const product = (asin, title) => `<article data-component-type="s-search-result" data-asin="${asin}">
        <h2>Brand</h2><a href="/dp/${asin}"><img class="s-image" src="${photoUrl}"><h2>${title}</h2></a>
        <span class="a-price"><span class="a-offscreen">₹999</span></span>
        <span class="s-sponsored-label-text">Sponsored</span></article>`;
    await page.route("https://www.amazon.in/**", route => {
        const pathname = new URL(route.request().url()).pathname;
        const nativePages = {
            "/": '<main id="pageContent"><div id="gwm-window-layout"><ul><li class="gwm-window-tile"><a href="/deals">Seasonal offer</a></li></ul></div><div class="a-cardui"><h2>Shop by category</h2><a href="/deals">Deals</a></div></main>',
            "/deals": '<main><article data-testid="product-card"><a href="/s?k=shoes">Shoes</a></article></main>',
            "/gp/cart/view.html": '<main id="sc-active-cart"><label>Quantity <select><option>1</option><option>2</option></select></label></main>',
            "/your-account": '<main><a class="ya-card" href="/checkout">Checkout</a></main>',
            "/checkout": '<main id="checkoutDisplayPage"><label>Delivery instructions<input></label></main>',
            "/s/empty": '<main><h1>No results</h1></main>'
        };
        return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: nativePages[pathname] ?? (pathname.startsWith("/dp/")
            ? `<main id="dp-container"><div id="leftCol"><div id="imageBlock"><div id="main-image-container" style="background:white">
               <img id="landingImage" src="${photoUrl}" alt="Walking shoes"></div></div></div>
               <div id="centerCol"><h1 id="productTitle">Walking Shoes</h1><button onclick="this.textContent='Blue selected'">Blue</button>
               <div id="voyagerNorthstarATF"><details><summary>Top highlights</summary>Material type: Mesh</details></div></div>
               <section id="detailBulletsWrapper_feature_div"><h2>Product details</h2><div id="detailBullets_feature_div">
               <ul class="detail-bullet-list"><li>Weight: 400 g</li></ul></div></section>
               <section id="productDescription_feature_div"><h2>Product description</h2><p>Lightweight running shoes</p></section>
               <section id="sims-simsContainer_feature_div_0"><div class="a-carousel-container"><h2>Similar shoes</h2>
               <ol><li class="a-carousel-card" style="width:165px"><a href="/dp/B012345679">Trail Shoes</a></li></ol></div></section></main>`
            : `<a id="nav-cart" href="/gp/cart/view.html">Cart</a><form action="/s"><input id="twotabsearchtextbox" name="k" value="Shoes"></form>
            <aside id="s-refinements"><a href="/s?k=red">Red</a></aside>
            <select id="s-result-sort-select" onchange="document.body.dataset.sort=this.value">
                <option>Featured</option><option value="price">Low price</option></select>
            ${product("B012345678", "Walking Shoes")}
            <nav class="s-pagination-strip"><a href="/s?k=next">Next</a></nav>`)
        });
    });
    await page.goto("https://www.amazon.in/");
    const worker = ctx.serviceWorkers().find(w => w.url().includes(id)) || await ctx.waitForEvent("serviceworker");
    const popup = await ctx.newPage();
    await popup.goto(`chrome-extension://${id}/popup/popup.html`);
    await page.bringToFront();
    await popup.reload();
    // A saved pilot preference must never override the main Calm Focus switch.
    await worker.evaluate(() => chrome.storage.local.set({asterickAmazonResultsView: true}));
    await page.reload();
    assert.equal(await page.locator("html.asterick-amazon-glass").count(), 0);
    const theme = page.locator("html.asterick-amazon-glass");
    const surface = page.locator(".a-cardui");
    const original = await surface.evaluate(el => getComputedStyle(el).backgroundImage);
    await popup.locator("#focusToggle").check();
    await theme.waitFor();
    assert.match(await surface.evaluate(el => getComputedStyle(el).backgroundImage), /linear-gradient/);
    await page.evaluate(() => {
        document.querySelector("main").insertAdjacentHTML("beforeend", `<div id="desktop-grid-9"><article data-card-metrics-id="late">
            <h2>More to explore</h2><ul class="feed-carousel"><li class="feed-carousel-card"><a href="/deals">More deals</a></li></ul>
        </article></div>`);
    });
    for (const selector of ["[data-card-metrics-id=late]", ".feed-carousel-card"]) {
        assert.match(await page.locator(selector).evaluate(el => getComputedStyle(el).backgroundImage), /linear-gradient/);
    }
    assert.equal(await page.locator(".asterick-calm-mode, .asterick-calm-surface").count(), 0);
    await page.evaluate(() => { document.documentElement.className = "a-js"; });
    await theme.waitFor();
    assert.equal(await page.locator(".asterick-amazon-offers a").getAttribute("href"), "https://www.amazon.in/deals");
    assert.equal(await page.locator("#gwm-window-layout").isVisible(), false);
    await page.getByRole("button", {name: "Show all offers"}).click();
    await page.getByRole("link", {name: "Seasonal offer"}).waitFor();
    await page.reload();
    await theme.waitFor();
    await page.getByRole("link", {name: "Deals"}).click();
    await theme.waitFor();
    await page.getByRole("link", {name: "Shoes"}).click();
    const dialog = page.getByRole("dialog");
    const first = dialog.getByRole("link", {name: /Walking Shoes/});
    assert.match(await first.innerText(), /Sponsored/);
    assert.match(await first.innerText(), /₹999/);
    assert.match(await first.getAttribute("href"), /\/dp\/B012345678$/);
    assert.equal(await dialog.getByRole("searchbox").inputValue(), "Shoes");
    await first.locator("img[data-asterick-cutout]").waitFor();
    await first.click();
    await page.waitForURL("**/dp/B012345678");
    assert.equal(await dialog.count(), 0);
    await theme.locator("#productTitle").waitFor();
    assert.equal(await page.locator("#centerCol").evaluate(el => getComputedStyle(el).backgroundColor), "rgb(219, 205, 221)");
    assert.equal(await page.locator("#productDescription_feature_div p").evaluate(el => getComputedStyle(el).color), "rgb(255, 245, 232)");
    assert.equal(await page.locator("#productDescription_feature_div h2").evaluate(el => getComputedStyle(el).color), "rgb(255, 245, 232)");
    const hero = page.locator("#landingImage[data-asterick-cutout]");
    await hero.waitFor();
    assert.equal(await hero.getAttribute("src"), photoUrl);
    assert.deepEqual(await hero.evaluate(async img => {
        const mask = new Image();
        mask.src = getComputedStyle(img).maskImage.slice(5, -2);
        await mask.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 100;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(mask, 0, 0);
        return [[1, 1], [16, 32], [50, 50]].map(([x, y]) => ctx.getImageData(x, y, 1, 1).data[3]);
    }), [0, 255, 255]);
    assert.equal(await page.locator("#imageBlock").evaluate(el => getComputedStyle(el).backgroundImage), "none");
    assert.equal(await page.locator("#main-image-container").evaluate(el => getComputedStyle(el).backgroundColor), "rgba(0, 0, 0, 0)");
    await hero.evaluate(img => {
        const canvas = document.createElement("canvas");
        img.src = canvas.toDataURL();
    });
    await hero.waitFor({ state: "detached" });
    for (const selector of ["#voyagerNorthstarATF", "#detailBulletsWrapper_feature_div",
        "#productDescription_feature_div", ".a-carousel-container", ".a-carousel-card"]) {
        assert.match(await page.locator(selector).evaluate(el => getComputedStyle(el).backgroundImage), /linear-gradient/, selector);
    }
    assert.equal(await page.locator(".a-carousel-card").evaluate(el => el.getBoundingClientRect().width), 165);
    await page.getByText("Top highlights").click();
    assert.equal(await page.locator("details").getAttribute("open"), "");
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
    await dialog.getByRole("link", {name:"Cart"}).click();
    await theme.waitFor();
    await page.getByLabel("Quantity").selectOption("2");
    await page.goto("https://www.amazon.in/your-account");
    await theme.waitFor();
    await page.getByRole("link", {name:"Checkout"}).click();
    await theme.waitFor();
    await page.getByLabel("Delivery instructions").fill("Side door");
    await page.goto("https://www.amazon.in/s/empty");
    await theme.waitFor();
    assert.equal(await dialog.count(), 0);
    await page.goto("https://www.amazon.in/s?k=shoes");
    await dialog.locator("img[data-asterick-cutout]").first().waitFor();
    await dialog.getByRole("button", {name:"Original view"}).click();
    await dialog.waitFor({state:"detached"});
    assert.equal(await page.locator("[data-asterick-cutout]").count(), 0);
    assert.equal(await page.locator(".s-image").first().getAttribute("src"), photoUrl);
    assert.equal(await page.locator("#twotabsearchtextbox").isVisible(), true);
    assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get("asterickFocusMode:Amazon"))["asterickFocusMode:Amazon"]), false);
    await page.goto("https://www.amazon.in/");
    const widget = page.locator("#asterick-host");
    await widget.locator(".fab").click();
    await widget.locator("#af-toggle").check();
    await theme.waitFor();
    const other = await ctx.newPage();
    await other.route("https://shop.example.test/", route => route.fulfill({contentType:"text/html", body:"<main>Example shop</main>"}));
    await other.goto("https://shop.example.test/");
    await other.locator("#asterick-host").waitFor({state:"attached"});
    assert.equal(await other.locator("#af-toggle").isDisabled(), true);
    assert.equal(await other.locator(".asterick-calm-mode, .asterick-amazon-glass").count(), 0);
    await widget.locator("#af-toggle").uncheck();
    await theme.waitFor({state:"detached"});
    assert.equal(await other.locator(".asterick-calm-mode, .asterick-amazon-glass").count(), 0);
    assert.equal(await surface.evaluate(el => getComputedStyle(el).backgroundImage), original);
    assert.equal(await page.getByRole("button", {name: "Show all offers"}).count(), 0);
    await page.getByRole("link", {name: "Seasonal offer"}).waitFor();
});
