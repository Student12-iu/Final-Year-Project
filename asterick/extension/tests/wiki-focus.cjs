// Run with node --test tests/wiki-focus.cjs. Playwright is a dev dependency.
// Real DOM, all manifest scripts, simulated Chrome storage and tab messaging.
"use strict";
const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const {chromium} = require("playwright");
const manifest = require("../manifest.json");
const [files] = manifest.content_scripts;
const wiki = "https://en.wikipedia.org/wiki/";
const shell = "[data-asterick-owned=wiki]";
const example = `<main><h1 id="firstHeading">Pune</h1><div id="mw-content-text">
  <div class="mw-parser-output">
    <p>City on the Deccan Plateau <a href="#note">[1]</a></p>
    <figure><img src="https://upload.wikimedia.org/example.png" width="220" height="130" alt="City">
      <figcaption>City skyline</figcaption></figure>
    <div class="mw-heading"><h2 id="History">History</h2><span class="mw-editsection">Edit</span></div>
    <p>History text</p><h3 id="Fort">The fort</h3><p>Shaniwar Wada</p>
    <h2 id="Geography">Geography</h2><p>Geography text</p>
    <h2 id="Pop">Population</h2><p>Population text</p>
    <table class="wikitable sortable"><caption>Population</caption>
      <thead><tr><th><button id="sort">Name</button></th><th>Count</th></tr></thead>
      <tbody><tr><td>Pune</td><td>101</td></tr><tr><td>Mumbai</td><td>202</td></tr></tbody></table>
    <table class="wikitable"><tbody><tr><td rowspan="2">Shared</td><td>A</td></tr><tr><td>B</td></tr></tbody></table>
    <h2 id="Culture">Culture</h2><p><math><mi>x</mi></math></p>
    <h2 id="Sources">References</h2><ol><li id="note"><a href="#History">Back</a></li></ol>
  </div></div></main>`;
let browser;
before(async () => { browser = await chromium.launch({executablePath:process.env.CHROMIUM || undefined}); });
after(async () => browser?.close());

async function open(t, url, body, prefs = {}) {
    const p = await browser.newPage({viewport:{width:1320,height:840}});
    p.setDefaultTimeout(3000);
    const errors = [];
    p.on("pageerror", err => errors.push(err.message));
    t.after(async () => {
        await p.close();
        assert.deepEqual(errors, []);
    });
    await p.route("**/*", r => {
        if (r.request().isNavigationRequest()) return r.fulfill({contentType:"text/html",
            body:'<!doctype html><meta charset=utf-8><style>body{font:16px/1.5 system-ui}main{padding:12px}</style>'+body});
        if (["https://upload.wikimedia.org/example.png","https://upload.wikimedia.org/second.png"].includes(r.request().url())) {
            return r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="220" height="130"><rect width="220" height="130" fill="teal"/></svg>'});
        }
        return r.abort();
    });
    await p.goto(url);
    await p.evaluate(saved => {
        const handlers = [], listeners = [];
        window.chrome ||= {};
        chrome.runtime = {onMessage:{addListener:f=>handlers.push(f)},getManifest:()=>({version:"test"})};
        chrome.storage = {onChanged:{addListener:f=>listeners.push(f)},local:{
            get: async () => ({...saved}),
            set: async values => {
                const changes = {};
                for (const [key,newValue] of Object.entries(values)) {
                    if (JSON.stringify(saved[key]) !== JSON.stringify(newValue)) changes[key] = {newValue};
                    saved[key] = newValue;
                }
                if (Object.keys(changes).length) listeners.forEach(f => f(changes,"local"));
            }
        }};
        window.send = (type,value) => new Promise(resolve => handlers.forEach(f=>f({type,value},{},resolve)));
        window.mode = value => send("ASTERICK_SET_FOCUS",value);
        window.original = document.querySelector("table,form,main");
        window.originalTable = document.querySelector("table");
        document.querySelector("#sort")?.addEventListener("click", () => {
            const body = document.querySelector("tbody");
            body.prepend(body.lastElementChild);
        });
    }, prefs);
    for (const f of files.css) await p.addStyleTag({path:path.resolve(__dirname,"..",f)});
    for (const f of files.js) await p.addScriptTag({path:path.resolve(__dirname,"..",f)});
    return p;
}

test("Gallery, branches, citations, image zoom and native reading", async t => {
    const p = await open(t, wiki+"Pune", example, {asterickFocusMode:true});
    assert.equal(await p.locator(shell).count(),0);
    assert.equal((await p.evaluate(()=>mode(true))).view,"wiki");
    await p.locator(".aw-tile").filter({hasText:"History"}).click();
    await p.getByRole("button",{name:"Section map",exact:true}).click();
    assert.equal(await p.locator(".aw-node[aria-pressed=true]").innerText(),"History");
    await p.locator(".aw-child").click();
    assert.equal(await p.evaluate(()=>document.activeElement.id),"Fort");
    await p.locator(".aw-toolbar button").filter({hasText:"Media"}).click();
    await p.getByText("Zoom in",{exact:true}).click();
    assert.equal(await p.locator(".aw-zoomed img").count(),1);
    await p.keyboard.press("Escape");
    await p.locator(".aw-viewer").waitFor({state:"detached"});
    await p.locator(".aw-pager button").last().click();
    await p.locator(".aw-node").filter({hasText:"References"}).click();
    await p.locator(".aw-shell input").fill("fort");
    assert.equal(await p.locator(".aw-node").innerText(),"The fort");
    await p.getByRole("button",{name:"Read",exact:true}).click();
    assert.equal(await p.locator(".aw-body").isVisible(),false);
    await p.locator("a[href='#note']").click();
    assert.ok(p.url().endsWith("#note"));
    await p.locator("#note a").click();
    assert.ok(p.url().endsWith("#History"));
    await p.locator(".aw-restore").click();
    assert.equal(await p.locator(shell).count(),0);
    assert.equal(await p.locator("math mi").textContent(),"x");
});

test("Filter, native sort, merged rows and complete undo", async t => {
    const p = await open(t,wiki+"Data",example);
    await p.evaluate(()=>mode(true));
    await p.locator(".aw-select").selectOption("0");
    assert.equal(await p.locator(".aw-tools input").count(),1);
    await p.locator(".aw-tools input").fill("Pune");
    await p.locator("[data-asterick-filtered]").waitFor({state:"attached"});
    await p.locator("#sort").click();
    await p.locator(".aw-tools button").first().click();
    assert.equal(await p.locator("table").first().locator("tbody tr:visible").count(),1);
    assert.match(await p.locator("tbody tr").first().innerText(),/Mumbai/);
    await p.evaluate(()=>mode(false));
    assert.equal(await p.locator("[data-asterick-filtered],[data-asterick-wide],[data-asterick-owned^=wiki],[data-asterick-view]").count(),0);
    assert.ok(await p.evaluate(()=>document.querySelector("main")===original && document.querySelector("table")===originalTable));
    assert.equal(await p.locator("table").first().locator("tbody tr:visible").count(),2);
});

test("Country filters include unranked territories without changing numbered positions", async t => {
    const page = example.replace("wikitable sortable","wikitable sortable static-row-numbers")
        .replace("</tbody>",'<tr class="static-row-numbers-norank"><td>Island</td><td>303</td></tr></tbody>');
    const p = await open(t,wiki+"Population",page);
    await p.evaluate(()=>mode(true));
    const filter=p.locator(".aw-tools input");
    await filter.fill("Mumbai");
    await p.locator('[data-asterick-number="2"]').waitFor();
    assert.equal(await p.locator("table").first().locator("tbody tr:visible").count(),1);
    await filter.fill("Island");
    await p.locator(".static-row-numbers-norank").waitFor();
    assert.equal(await p.locator("[data-asterick-number]").count(),0);
    await p.evaluate(()=>mode(false));
    assert.equal(await p.locator("[data-asterick-filtered]").count(),0);
});

test("Updates and route guards, keyboard controls, no duplicate UI", async t => {
    const p = await open(t, wiki+"Pune",example,{"asterickFocusMode:Wikipedia":true});
    await p.locator(shell).waitFor();
    await p.evaluate(()=>document.querySelector("#History").textContent="इतिहास");
    await p.locator(".aw-tile").filter({hasText:"इतिहास"}).waitFor();
    for (const width of [1440,1024,768,390,320]) {
        await p.setViewportSize({width,height:800});
        for (const index of [1,0]) {
            await p.locator(".aw-modes button").nth(index).press("Enter");
            assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        }
    }
    await p.evaluate(()=>{const root=document.querySelector(".mw-parser-output");root.replaceWith(root.cloneNode(true));});
    await p.waitForTimeout(220);
    assert.equal(await p.locator(shell).count(),1);
    assert.equal(await p.locator(".aw-tools").count(),2);
    await p.evaluate(()=>history.pushState({},"","?action=edit"));
    await p.locator(shell).waitFor({state:"detached"});
    await p.goBack();
    await p.locator(shell).waitFor();
    for(let i=0;i<4;i++) await p.evaluate(async()=>{await mode(false);await mode(true);});
    assert.equal(await p.locator(shell).count(),1);
    await p.evaluate(()=>mode(false));
    assert.equal(await p.locator("[data-asterick-owned^=wiki],[data-asterick-view],[data-asterick-calm]").count(),0);
});

test("Standalone charts stay intact and are reachable through Media", async t => {
    const chart = '<p><a href="/wiki/File:Map.svg"><img class="mw-file-element" width="1000" height="648" alt="Log scale" src="https://upload.wikimedia.org/example.png"></a></p>';
    const p = await open(t,wiki+"Chart",example.replace(/<figure>[\s\S]*?<\/figure>/,chart));
    await p.evaluate(()=>mode(true));
    await p.getByRole("button",{name:"Media · 1"}).click();
    assert.equal(await p.locator(".aw-zoom").getAttribute("alt"),"Log scale");
    await p.getByRole("button",{name:"Original figure"}).click();
    assert.equal(await p.locator(".mw-file-element").getAttribute("width"),"1000");
});

test("Portal and search keep the original forms, suggestions and results",async t => {
    const form = '<form id="search-form"><input id="searchInput" type="search" value="Java"><div role="listbox">JavaScript</div></form>';
    for (const [url,html,kind] of [
        ["https://www.wikipedia.org/",'<nav class="central-featured"></nav>',"wiki-portal"],
        [wiki+"Special:Search",'<div id="mw-content-text"><ul class="mw-search-results"><li><div class="mw-search-result-heading"><a href="/wiki/Java">Java</a><span class="searchalttitle"><a href="/wiki/Alias">Alias</a></span></div></li></ul></div>',"wiki-search"],
        [wiki+"Main_Page",example.replace("<p>",'<div id="mp-topbanner"></div><p>'),"wiki-home"]
    ]) {
        const p = await open(t,url,form+html);
        assert.equal((await p.evaluate(()=>mode(true))).view,kind);
        if (kind === "wiki-search") assert.equal(await p.locator(".aw-tile").count(),1);
        await p.locator("#searchInput").fill("JavaScript");
        await p.evaluate(()=>mode(false));
        assert.ok(await p.evaluate(()=>document.querySelector("form")===original));
        assert.equal(await p.inputValue("#searchInput"),"JavaScript");
    }
});

test("Opt-ins stay independent for all four sites, other hosts stay off",async t => {
    const saved = {"asterickFocusMode:Wikipedia":true};
    for(const [url,html,name] of [
        ["https://www.amazon.in/","<main id=gw-layout>Store</main>","Amazon"],
        ["https://www.youtube.com/",'<style>ytd-app,ytd-browse,ytd-rich-grid-renderer{display:block}</style><ytd-app><main><ytd-masthead><form><input type=search></form></ytd-masthead><ytd-browse page-subtype=home><ytd-rich-grid-renderer><div id=contents><ytd-feed-nudge-renderer><div id=dismissible><h2><span id=title>Try searching</span></h2></div></ytd-feed-nudge-renderer></div></ytd-rich-grid-renderer></ytd-browse></main></ytd-app>',"YouTube"],
        ["https://timesofindia.indiatimes.com/","<main>News</main>","Times of India"],
        ["https://www.irctc.co.in/nget/train-search",example,null],
        ["https://en.wikipedia.org.fake.test/wiki/Pune",example,null]
    ]){
        const p=await open(t,url,html,saved);
        assert.equal((await p.evaluate(()=>send("ASTERICK_GET_FOCUS_STATE"))).enabled,false);
        const result=await p.evaluate(()=>mode(true));
        assert.equal(result.enabled,Boolean(name));
        if (name==="Amazon") await p.locator("html.asterick-amazon-glass").waitFor({state:"attached"});
        if (name==="YouTube") await p.locator("html[data-asterick-calm=yt-home]").waitFor({state:"attached"});
        await p.evaluate(()=>mode(false));
        const prefs=await p.evaluate(()=>chrome.storage.local.get(null));
        assert.equal(prefs["asterickFocusMode:Wikipedia"],true);
        if(name) assert.equal(prefs["asterickFocusMode:"+name],false);
        assert.equal(await p.locator("[data-asterick-calm],.asterick-amazon-glass,.asterick-calm-mode").count(),0);
    }
});

test("Chapter previews, larger type, Enter and unmodified source citations",async t=>{
    const p=await open(t,wiki+"Pune",example.replace("Plateau","Plateau<sup class=reference>[99]</sup>"));
    await p.evaluate(()=>mode(true));
    assert.ok(await p.locator(".mw-parser-output p").first().evaluate(n=>parseFloat(getComputedStyle(n).fontSize)>=19));
    assert.doesNotMatch(await p.locator(".aw-summary").innerText(),/99/);
    await p.locator(".aw-thumb").click();
    await p.locator(".aw-viewer").waitFor();
    await p.keyboard.press("Escape");
    await p.locator(".aw-shell input").fill("fort");
    await p.keyboard.press("Enter");
    assert.equal(await p.evaluate(()=>document.activeElement.id),"Fort");
    await p.evaluate(()=>mode(false));
    assert.equal(await p.locator(".reference").textContent(),"[99]");
});

test("Search filters titles and snippets, clears on List and preserves native search",async t=>{
    const hit=(name,summary)=>'<li><div class="mw-search-result-heading"><a href="/wiki/'+name+'">'+name+'</a></div><div class="searchresult">'+summary+'</div></li>';
    const p=await open(t,wiki+"Special:Search",'<form id="mw-search-top-table"><input type="search" name="search" value="Java"></form><div id="mw-content-text"><ul class="mw-search-results">'+hit("Coffee","A drink")+hit("Java","An island")+'</ul></div>');
    await p.evaluate(()=>mode(true));
    const field=p.locator(".aw-filter");
    await field.fill("island");
    assert.equal(await p.locator(".mw-search-results li:visible").count(),1);
    assert.ok((await p.locator(".aw-jump").getAttribute("href")).endsWith("/wiki/Java"));
    await field.fill("zzz");
    await p.getByText("Clear filter").click();
    assert.equal(await p.locator(".mw-search-results li:visible").count(),2);
    await field.fill("coffee");
    await p.getByRole("button",{name:"List",exact:true}).click();
    assert.equal(await p.locator("[data-aw-miss]").count(),0);
    await p.getByRole("button",{name:"Results",exact:true}).click();
    await p.locator(".aw-search").click();
    assert.equal(await p.evaluate(()=>document.activeElement.value),"Java");
    await p.evaluate(()=>mode(false));
    assert.equal(await p.locator("[data-aw-miss]").count(),0);
});

test("Language lookup and empty search keep Wikipedia in charge of submission",async t=>{
    const p=await open(t,"https://www.wikipedia.org/",'<nav class="central-featured"></nav><form id="search-form"><input id="searchInput" type="search"></form><div id="js-lang-lists"><a lang="mr" href="//mr.wikipedia.org/">मराठी</a><a href="https://example.org">bad</a></div>');
    await p.evaluate(()=>mode(true));
    await p.locator(".aw-languages input").fill("Marathi");
    assert.equal(await p.locator(".aw-jump").getAttribute("href"),"https://mr.wikipedia.org/");
    await p.locator(".aw-search").click();
    assert.equal(await p.evaluate(()=>document.activeElement.id),"searchInput");
    const empty=await open(t,wiki+"Special:Search",'<div id="mw-content-text"><form id="mw-search-top-table"><input type="search"></form><p class="mw-search-nonefound">None</p></div>');
    assert.equal((await empty.evaluate(()=>mode(true))).view,"wiki-start");
    await empty.locator(".aw-search").click();
    assert.equal(await empty.evaluate(()=>document.activeElement.type),"search");
});

test("Category and all-pages links stay in the native directory",async t=>{
    for (const [cls,node] of [["ns-14",'<div id="mw-pages"><div class="mw-category-group"><ul>'],["mw-special-Allpages",'<ul class="mw-allpages-chunk">']]) {
        const p=await open(t,wiki+"Category:Places",'<body class="'+cls+'"><h1 id="firstHeading">Places</h1><main id="mw-content-text">'+node+'<li><a href="/wiki/Pune">Pune</a></li><li><a href="/wiki/Mumbai">Mumbai</a></li></ul></div></div></main>');
        assert.equal((await p.evaluate(()=>mode(true))).view,"wiki-directory");
        await p.locator(".aw-filter").fill("mum");
        assert.equal(await p.locator(".aw-tile").count(),1);
        assert.equal(await p.locator(".aw-jump").getAttribute("href"),wiki+"Mumbai");
        await p.locator(".aw-primary").click();
        assert.equal(await p.evaluate(()=>document.activeElement.textContent),"Mumbai");
        await p.evaluate(()=>mode(false));
        assert.equal(await p.locator("main li a").count(),2);
    }
});

test("Read-only navigation for help, portal, project, and file pages",async t=>{
    for(const [id,name] of [[12,"Help"],[100,"Portal"],[4,"Wikipedia"],[6,"File"]]) {
        const p=await open(t,wiki+name+":Topic",'<body class="ns-'+id+'">'+example.replace('<figure>','<figure id="file">'));
        assert.equal((await p.evaluate(()=>mode(true))).view,"wiki");
        assert.ok(await p.locator(".aw-tile").count());
        assert.equal(await p.locator(".aw-thumb").count(),1);
        await p.evaluate(()=>mode(false));
        assert.equal(await p.locator("#file").count(),1);
    }
});

test("Discussion and history avoid indexing content, edits and private surfaces stay off",async t=>{
    for(const [path,cls,expected] of [["Talk:City","ns-1","wiki-talk"],["City?action=history","ns-0 action-history","wiki-history"],
        ["User:Me","ns-2",""],["Special:Preferences","ns-special",""],["Help:Topic?action=edit","ns-12",""],["City?diff=123","ns-0",""]]){
        const p=await open(t,wiki+path,'<body class="'+cls+'">'+example.replace('<p>','<div id="pagehistory">A revision</div><p>'));
        assert.equal((await p.evaluate(()=>mode(true))).view || "",expected);
        assert.equal(await p.locator(".aw-tile,.aw-tools").count(),0);
        await p.evaluate(()=>mode(false));
        assert.equal(await p.locator(".aw-shell").count(),0);
    }
});

test("Find a source and jump to the untouched citation, with a return to chapters",async t=>{
    const p=await open(t,wiki+"Pune",example.replace('<ol>','<div style="height:1600px"></div><ol class="references"><li>Unrelated</li>').replace("Back</a>","Back</a> Source by Patil"));
    await p.evaluate(()=>mode(true));
    await p.getByRole("button",{name:"Sources",exact:true}).click();
    await p.locator(".aw-viewer input").fill("patil");
    assert.equal(await p.locator(".aw-source").count(),1);
    await p.keyboard.press("Enter");
    assert.equal(await p.evaluate(()=>document.activeElement.id),"note");
    await p.locator(".aw-back").click();
    assert.ok(await p.locator(".aw-shell").evaluate(n=>document.activeElement===n));
    await p.evaluate(()=>mode(false));
    assert.equal(await p.locator(".aw-back,.aw-viewer").count(),0);
    assert.equal(await p.locator("ol.references li").count(),2);
});

test("Disambiguation offers local article destinations without copying external links",async t=>{
    const p=await open(t,wiki+"Java_(disambiguation)",example.replace("<p>History text</p>",'<ul><li><a href="/wiki/Java">Island</a></li><li><a href="https://example.com">External</a></li></ul><div id="disambigbox"></div>'));
    await p.evaluate(()=>mode(true));
    await p.locator(".aw-tile").filter({hasText:"History"}).click();
    assert.equal(await p.locator(".aw-jump").getAttribute("href"),wiki+"Java");
    assert.equal(await p.locator(".aw-jump").count(),1);
});

test("Escape closes a populated source search and arrows move between photos",async t=>{
    const doc=example.replace("<ol>",'<ol class="references">').replace("</figure>",'</figure><figure><img src="https://upload.wikimedia.org/second.png" width="120" height="90" alt="Second"></figure>');
    const p=await open(t,wiki+"Pune",doc);
    await p.evaluate(()=>mode(true));
    await p.getByRole("button",{name:"Sources",exact:true}).click();
    await p.locator(".aw-viewer input").fill("back");
    await p.keyboard.press("Escape");
    await p.locator(".aw-viewer").waitFor({state:"detached"});
    await p.locator(".aw-thumb").click();
    await p.keyboard.press("ArrowRight");
    assert.equal(await p.locator(".aw-caption").innerText(),"Second");
    await p.keyboard.press("ArrowLeft");
    assert.equal(await p.locator(".aw-caption").innerText(),"City skyline");
});
