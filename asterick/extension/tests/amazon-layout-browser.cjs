"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

function service(label, href) {
    return `<div id="${label.replaceAll(" ", "")}" class="slot-desktop-card"><span class="a-declarative"><a class="scroller-content" href="${href}">
        <span class="image-footer-text-desktop">${label}</span></a></span></div>`;
}

function group(title, cards, index) {
    return `<div id="apay-dashboard-center-${index}"><div class="dashboard-icon-container-desktop-new">
        <div class="slot-body-margin-desktop-new"><div class="regular-slot-header-desktop">
        <span class="slot-headertext-desktop">${title}</span></div>${cards.join("")}</div></div></div>`;
}

test("Calm Focus reflows Pay services, filters late arrivals, and restores Amazon's nodes", async t => {
    const context = await chromium.launchPersistentContext("", {
        executablePath: chromium.executablePath(), chromiumSandbox: true,
        ignoreDefaultArgs: ["--disable-extensions"], args: ["--enable-unsafe-extension-debugging"]
    });
    t.after(() => context.close());
    const protocol = await context.browser().newBrowserCDPSession();
    const { id } = await protocol.send("Extensions.loadUnpacked", {path: path.resolve(__dirname, "..")});
    const worker = context.serviceWorkers().find(w => w.url().includes(id)) || await context.waitForEvent("serviceworker");
    const toggle = value => worker.evaluate(on => chrome.storage.local.set({"asterickFocusMode:Amazon": on}), value);
    const page = await context.newPage();
    const services = [
        group("Travel", [service("Flights", "/flights"), service("Trains", "/train-tickets")], 4),
        group("Recharges", [service("Mobile Recharge", "/apay/landing/mobile-prepaid")], 5),
        group("Bill Payments", [service("Electricity", "/apay/landing/electricity")], 6)
    ].join("");
    const catalog = `<div id="nav-xshop"><a href="/b?node=1">Electronics</a></div><main class="octopus-page-style">
        <aside class="apb-browse-left-nav"><div id="s-refinements"><div aria-labelledby="n-title"><a href="/s?k=A">Phones</a><a href="/s?k=B">Tablets</a><a href="/s?k=C">Laptops</a></div></div></aside>
        <section><h2>Top brands</h2></section><section><h2>Latest releases</h2></section></main>`;
    await page.route("https://www.amazon.in/**", route => route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: route.request().url().includes("/b?") ? catalog : `<!doctype html>
            <style>.dashboard-icon-container-desktop-new{min-width:760px}.slot-desktop-card{display:inline-block}</style>
            <div id="a-page"><div class="apay-sticker-desktop-root"></div><div class="top-desktop">
            <div id="onep-instrument-widget"><div id="APayBalance">Amazon Pay Balance ₹0.00</div></div>${services}</div></div>`
    }));
    await page.goto("https://www.amazon.in/gp/sva/dashboard");
    const tickets = page.getByRole("link", {name:"Trains"});
    const original = await tickets.elementHandle();
    await original.evaluate(a => a.addEventListener("click", event => { event.preventDefault(); a.dataset.activated = "yes"; }));
    const cards = page.locator(".slot-desktop-card a");
    const links = () => cards.evaluateAll(nodes => nodes.map(a => a.href));
    const before = await links();
    await toggle(true);
    const find = page.getByRole("searchbox", {name:"Find a payment service"});
    await find.waitFor();
    const fills = await page.locator(".dashboard-icon-container-desktop-new").evaluateAll(panels =>
        panels.map(panel => getComputedStyle(panel).backgroundColor));
    assert.equal(new Set(fills).size, 3, "Travel, Recharges and Bill Payments have distinct surfaces");
    assert.equal(await tickets.locator("span").evaluate(el => getComputedStyle(el).color), "rgb(255, 248, 241)");
    for (const width of [1280, 768, 390]) {
        await page.setViewportSize({width,height:900});
        const panels = await page.locator(".dashboard-icon-container-desktop-new").evaluateAll(nodes => nodes.map(panel => {
            const r = panel.getBoundingClientRect();
            return {left:r.left,right:r.right,top:r.top,grid:getComputedStyle(panel.firstElementChild).display};
        }));
        assert.ok(panels.every(p => p.grid === "grid" && p.left >= 0 && p.right <= width), JSON.stringify(panels));
        if (width === 1280) assert.ok(panels[0].right <= panels[1].left && panels[0].top === panels[1].top);
    }
    await find.fill("travel");
    await tickets.click();
    assert.equal(await original.getAttribute("data-activated"), "yes");
    assert.equal(await page.locator(".slot-desktop-card a:visible").count(), 2);
    await find.fill("water");
    await page.getByText("No matching services").waitFor();
    await page.locator(".slot-body-margin-desktop-new").last().evaluate((el, html) => el.insertAdjacentHTML("beforeend", html), service("Water Bill", "/apay/landing/water"));
    await page.getByText("1 service", {exact:true}).waitFor();
    assert.equal(await page.getByRole("link", {name:"Water Bill"}).getAttribute("href"), "/apay/landing/water");
    await toggle(false);
    await find.waitFor({state:"detached"});
    assert.equal(await page.locator("[data-asterick-filtered]").count(), 0);
    assert.deepEqual((await links()).slice(0, before.length), before);
    assert.equal(await original.evaluate(n => n.isConnected), true);
    assert.equal(await page.locator(".dashboard-icon-container-desktop-new").first().evaluate(el => getComputedStyle(el).minWidth), "760px");

    await page.goto("https://www.amazon.in/b?node=1");
    await toggle(true);
    const nav = page.getByRole("navigation", {name:"Sections on this page"});
    assert.equal(await nav.getByRole("link", {name:"Phones"}).getAttribute("href"), "https://www.amazon.in/s?k=A");
    const filters = page.getByRole("button", {name:"Shopping filters"});
    assert.equal(await page.locator("#s-refinements").isVisible(), false);
    await filters.click();
    assert.equal(await page.locator("#s-refinements a").first().isVisible(), true);
    await filters.click();
    await nav.getByRole("combobox").selectOption("Latest releases");
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Latest releases");
    await toggle(false);
    await nav.waitFor({state:"detached"});
    assert.equal(await page.locator("#s-refinements").isVisible(), true);
    assert.equal(await page.getByRole("link", {name:"Phones"}).count(), 1);

    // A payment renderer can hydrate its nested button long after the page has loaded.
    await page.evaluate(() => {
        const container = document.createElement("main");
        container.id = "apay-page-content";
        document.body.replaceChildren(container);
        const signin = document.createElement("payui-bill-pay-signin");
        signin.className = "hydrated";
        container.append(signin);
        signin.attachShadow({mode:"open"});
    });
    await toggle(true);
    await page.locator("html.asterick-amazon-glass").waitFor();
    await page.evaluate(() => {
        const button = document.createElement("tux-button");
        button.className = "hydrated";
        button.attachShadow({mode:"open"}).innerHTML = '<button class="tux-button primary" style="background:gold">Continue</button>';
        document.querySelector("payui-bill-pay-signin").shadowRoot.append(button);
    });
    const button = page.getByRole("button", {name:"Continue"});
    const color = () => button.evaluate(n => getComputedStyle(n).backgroundColor);
    assert.equal(await color(), "rgb(85, 57, 84)");
    await toggle(false);
    await page.locator("html.asterick-amazon-glass").waitFor({state:"detached"});
    assert.equal(await color(), "rgb(255, 215, 0)");
});
