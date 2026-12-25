"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs/promises");
const {chromium} = require("playwright");
let context, worker, extension, early;
const requests = [];
const fixture = new Map();
const evidence = process.env.CF_EVIDENCE;

test.before(async () => {
    context = await chromium.launchPersistentContext("", {
        executablePath: chromium.executablePath(), chromiumSandbox: true,
        ignoreDefaultArgs: ["--disable-extensions"], args: ["--enable-unsafe-extension-debugging"]
    });
    const cdp = await context.browser().newBrowserCDPSession();
    await context.route("**/*", route => {
        const url = new URL(route.request().url());
        if (url.protocol === "chrome-extension:" && url.host === extension) return route.continue();
        if (fixture.has(url.href) && route.request().method() === "GET" && route.request().isNavigationRequest()) {
            return route.fulfill({contentType:"text/html", body:fixture.get(url.href)});
        }
        requests.push(url.origin);
        return route.abort();
    });
    early = await context.newPage();
    fixture.set("https://en.wikipedia.org/wiki/Early", '<!doctype html><link rel=icon href="data:,">'+wiki);
    await early.goto("https://en.wikipedia.org/wiki/Early");
    extension = (await cdp.send("Extensions.loadUnpacked", {path:path.resolve(__dirname, "..")})).id;
    worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
});
test.after(async () => {
    await context?.close();
    assert.deepEqual(requests, []);
    if (evidence) {
        const files = await fs.readdir(evidence).catch(()=>[]);
        const originals = files.filter(file=>file.endsWith(".png") && file.includes("-native-"));
        if (originals.length === 20) {
            await fs.copyFile(path.join(__dirname,"fixtures","calm-comparison.html"),path.join(evidence,"index.html"));
        }
    }
});
async function open(t, url, html, width = 1440) {
    fixture.set(url, `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width">
        <link rel=icon href="data:,"><style>body{margin:0;font:16px/1.45 system-ui}main{padding:16px}button,input,select{font:inherit}
        article,section,form{padding:8px}header{padding:12px;background:#eee}img{max-width:100%}</style>${html}`);
    const p = await context.newPage();
    const leaks = [];
    p.on("console", message => { if (message.text().includes("CANARY")) leaks.push("console"); });
    await p.addInitScript(() => {
        window.addEventListener("asterick:page-scan-complete", e => {
            if (JSON.stringify(e.detail)?.includes("CANARY")) window.leak = true;
        });
    });
    p.setDefaultTimeout(4500);
    t.after(async () => {
        const leaked = await p.evaluate(() => window.leak ||
            document.querySelector("#asterick-host")?.shadowRoot.textContent.includes("CANARY") ||
            [...document.querySelectorAll("[data-asterick-owned]")].some(n=>n.textContent.includes("CANARY")));
        const stored = await worker.evaluate(async()=>JSON.stringify(await chrome.storage.local.get(null)).includes("CANARY"));
        await p.close();
        await worker.evaluate(() => chrome.storage.local.clear());
        assert.ok(!leaked && !stored && !leaks.length, "private data escaped");
    });
    await p.setViewportSize({width,height:width < 500 ? 844 : 900});
    await p.goto(url);
    await p.locator("#asterick-host").waitFor({state:"attached"});
    const tab = await worker.evaluate(async url => (await chrome.tabs.query({url,active:true}))[0].id, url);
    p.send = (type, value) => worker.evaluate(([id,type,value]) =>
        chrome.tabs.sendMessage(id,{type,value}), [tab,type,value]);
    p.focusMode = value => p.send("ASTERICK_SET_FOCUS", value);
    p.view = type => p.waitForFunction(type =>
        document.documentElement.getAttribute("data-asterick-calm") === type, type);
    p.capture = async name => {
        if (!evidence) return;
        const capture = label => p.screenshot({path:path.join(evidence,label + "-" + width + ".png")});
        if (name.endsWith("-restored")) return capture(name.replace(/-restored$/, "-updated"));
        await capture(name);
        if (name.endsWith("-on")) {
            await p.focusMode(false);
            await capture(name.replace(/-on$/, "-restored"));
            await p.focusMode(true);
        }
    };
    return p;
}
async function checkWidths(p) {
    const original = p.viewportSize();
    if (original.width >= 640) {
        await worker.evaluate(async()=>chrome.tabs.setZoom((await chrome.tabs.query({active:true}))[0].id,2));
        await p.waitForFunction(width=>innerWidth === width/2,original.width);
        const zoomFits = await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth);
        await worker.evaluate(async()=>chrome.tabs.setZoom((await chrome.tabs.query({active:true}))[0].id,1));
        assert.ok(zoomFits,"overflow at 200% zoom");
    }
    for (const [width,height] of [[1440,900],[1024,768],[768,1024],[390,844],[320,760]]) {
        await p.setViewportSize({width,height});
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "overflow at " + width);
    }
    await p.setViewportSize(original);
}

const prose = "A railway connects towns along a route. Travellers cross rivers and valleys by train. ";
const wiki = `<main><h1 id=firstHeading>Rail transport</h1><div id=mw-content-text><div class=mw-parser-output>
    <table class=infobox><tr><th>Transport</th><td>Rail</td></tr></table>
    <p><a class=mw-disambig href="/wiki/Rail">Rail</a> ${prose.repeat(5)}</p><h2 id=Early>History</h2><p>${prose.repeat(5)}</p>
    <h2 id=Routes>Routes</h2><p>${prose}<a id=source href="#note">[1]</a> ${prose.repeat(7)}</p>
    <pre>${'rail'.repeat(110)}</pre><table><tr>${'<td>Station</td>'.repeat(20)}</tr></table>
    <h2 id=References>References</h2><ol><li id=note><a href="#source">Back to text</a></li></ol></div></div></main>`;
for (const width of [1440,390]) test("Wikipedia navigation and replacement at " + width, async t => {
    const p = await open(t, "https://hi.wikipedia.org/wiki/Rail", wiki.replace("History","इतिहास"), width);
    await p.capture("wiki-native");
    await p.focusMode(true);
    await p.view("wiki");
    await p.capture("wiki-on");
    await p.evaluate(() => {
        const button = document.createElement("button");
        button.id = "fixed-action";
        button.style.cssText = "position:fixed;bottom:24px;right:24px;width:48px;height:48px";
        document.body.append(button);
        button.focus();
    });
    await p.waitForFunction(()=>document.elementFromPoint(innerWidth-48,innerHeight-48)?.id === "fixed-action");
    await p.locator("#fixed-action").evaluate(el=>el.remove());
    const contents = p.locator("[data-asterick-owned=contents]");
    if (!await contents.evaluate(el=>el.open)) await contents.locator("summary").click();
    await contents.getByText("Routes").click();
    await p.locator("#source").click();
    await p.getByText("Back to text").click();
    assert.equal(new URL(p.url()).hash,"#source");
    await p.evaluate(() => {
        document.querySelector("#Early").textContent = "Before";
        document.querySelector(".mw-parser-output").insertAdjacentHTML("beforeend","<h2 id=More>Routes</h2>");
    });
    await contents.getByText("Before").waitFor();
    assert.equal(await contents.locator("a").count(),4);
    await p.evaluate(() => {
        const root = document.querySelector(".mw-parser-output");
        root.replaceWith(root.cloneNode(true));
    });
    await p.locator("[data-asterick-view=wiki]").waitFor();
    assert.equal(await contents.count(),1);
    await checkWidths(p);
    await p.evaluate(() => history.pushState({}, "", "?action=edit"));
    await p.view(null);
    await p.goBack();
    await p.view("wiki");
    await p.focusMode(false);
    assert.equal(await contents.count(),0);
    await p.evaluate(() => scrollTo(0,0));
    await p.capture("wiki-restored");
});
test("private descendants, labels, document context and sensitive routes", async t => {
    const p = await open(t, "https://en.wikipedia.org.fake.test/article",
        '<main><form><input value=CANARY><textarea id=d>CANARY</textarea><select><option>CANARY</option></select></form>' +
        '<article><h1>Title</h1><p>' + prose.repeat(4) + '<span contenteditable>CANARY</span></p></article>' +
        '<button aria-labelledby=d>Go</button><table><tr><td><textarea>CANARY</textarea><a href="/file.pdf?token=CANARY">PDF</a></td></tr></table></main>');
    await p.focusMode(true);
    await p.locator("html.asterick-calm-mode").waitFor({state:"attached"});
    const report = async () => (await p.send("ASTERICK_RUN_PAGE_SCAN")).report;
    const safe = await report();
    assert.ok(safe.components.length);
    assert.doesNotMatch(JSON.stringify(safe),/CANARY/);
    await p.evaluate(() => { history.pushState({}, "", "/payment"); document.querySelector("h1").textContent = "CANARY"; });
    assert.deepEqual((await report()).components,[]);
});

const newsUrl = "https://timesofindia.indiatimes.com";
const picture = '<img alt="Railway bridge" width=480 height=180 src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'480\' height=\'180\'%3E%3Crect width=\'480\' height=\'180\' fill=\'%23876f90\'/%3E%3Cpath d=\'M0 130H480M120 130V180M360 130V180\' stroke=\'white\' stroke-width=\'7\'/%3E%3C/svg%3E">';
const section = '<section><h2>Transport</h2>' + ["New bridge to open this week","What changes for commuters","Railway map updated","Night trains return","Weekend service"].map((title,i) =>
    `<article>${i ? "" : picture}<h3><a href="/city/articleshow/${i}.cms">${title}</a></h3><time>12:05 IST</time></article>`).join("") + '</section>';
const story = `<article><h1>New bridge to open this week</h1><span itemprop=author>City desk</span> · <time>Updated 12:05 IST</time>
    <div data-articlebody=1><p>${prose.repeat(3)}</p><blockquote>“Work is complete.”</blockquote><figure>${picture}
    <figcaption>The new crossing · Staff</figcaption></figure><aside>Sponsored • Travel guide</aside>
    <p>${prose.repeat(2)}</p></div></article>`;
const update = i => `<article itemprop=liveBlogUpdate><time>12:0${i} IST</time><p>${prose.repeat(2)}</p></article>`;
const newsCases = [
    ["home","/",section],["section","/city",section],["story","/city/articleshow/0.cms",story],
    ["live","/city/liveblog/7.cms","<h1>Railway updates</h1>"+[5,4,3,2,1].map(update).join("")]
];
for (const [kind,route,body] of newsCases) test("News " + kind, async t => {
    for (const width of [1440,390]) {
        const type = "news-" + kind;
        const p = await open(t, newsUrl + route, "<header>City news</header><main>"+body+"</main><textarea></textarea>", width);
        await p.capture(type+"-native");
        await p.focusMode(true);
        await p.view(type);
        await p.capture(type+"-on");
        await checkWidths(p);
        if (body === section) {
            fixture.set(newsUrl+"/city/articleshow/0.cms","<!doctype html><link rel=icon href='data:,'><main>"+story+"</main>");
            await p.keyboard.press("Tab");
            await p.keyboard.press("Enter");
            await p.view("news-story");
            await p.goBack();
            await p.view(type);
        } else {
            await p.locator("article").first().evaluate((a,html) => a.insertAdjacentHTML("beforebegin",html),
                kind === "live" ? update(7)+update(6) : story.replace("City desk","Staff desk"));
        }
        await p.locator("textarea").fill("draft");
        await p.evaluate(() => {
            const d = document.createElement("dialog");
            d.innerHTML = "<button onclick='this.parentNode.close()'>Consent</button>";
            document.body.append(d);
            d.showModal();
        });
        await p.getByText("Consent").click();
        await p.evaluate(() => scrollTo(0,0));
        await p.focusMode(false);
        await p.capture(type+"-restored");
        assert.equal(await p.locator("textarea").inputValue(),"draft");
        assert.equal(await p.locator("article").count(),body === section ? 5 : kind === "live" ? 7 : 2);
        await p.evaluate(() => document.body.append(document.querySelector("main").cloneNode(true)));
        await p.focusMode(true);
        await p.view(null);
        await p.focusMode(false);
    }
});

const yt = "https://www.youtube.com";
test("YouTube home with a search prompt and no cards", async t => {
    const p = await open(t,yt+"/",youtube(`
        <ytd-masthead><form><input type=search></form></ytd-masthead>
        <ytd-browse page-subtype=home><ytd-rich-grid-renderer><div id=contents>
        <ytd-feed-nudge-renderer><div id=dismissible><h2><span id=title>Try searching</span></h2></div>
        </ytd-feed-nudge-renderer></div></ytd-rich-grid-renderer></ytd-browse>`));
    await p.focusMode(true);
    await p.view("yt-home");
    assert.equal(await p.locator("#dismissible").evaluate(n=>getComputedStyle(n).borderRadius),"20px");
    await p.locator("ytd-browse").evaluate(n=>n.setAttribute("page-subtype","channels"));
    await p.view(null);
    assert.equal(await p.locator("#dismissible").evaluate(n=>getComputedStyle(n).borderRadius),"0px");
});
const videoCard = i => `<ytd-rich-item-renderer>${picture}<h3><a id=video-title href="/watch?v=${i}">Route ${i}</a></h3>
    <span>Channel · 10 views</span> <button aria-label="Actions">…</button></ytd-rich-item-renderer>`;
const home = n => `<ytd-browse><ytd-rich-grid-renderer><div id=contents>${Array.from({length:n},(_,i)=>videoCard(i)).join("")}
    <ytd-rich-shelf-renderer is-shorts><a href="/shorts/1">Shorts</a></ytd-rich-shelf-renderer></div></ytd-rich-grid-renderer></ytd-browse>`;
const search = '<ytd-search><button>Filters</button>' + [0,1,2].map(i=>videoCard(i).replaceAll("rich-item","video")).join("") + '</ytd-search>';
const watch = `<ytd-watch-flexy><div id=movie_player><video controls muted style="width:100%;max-height:44vh;background:black"></video></div>
    <ytd-watch-metadata><h1>Route 1</h1>Rail channel · <button>Subscribe</button></ytd-watch-metadata>
    <div id=related><ytd-playlist-panel-renderer>Queue</ytd-playlist-panel-renderer>
    <ytd-watch-next-secondary-results-renderer><ytd-compact-video-renderer>Route 2</ytd-compact-video-renderer></ytd-watch-next-secondary-results-renderer></div>
    <ytd-comments><textarea aria-label=Comment></textarea></ytd-comments></ytd-watch-flexy>`;
const youtube = body => `<style>ytd-app,ytd-browse,ytd-rich-grid-renderer,ytd-watch-flexy,ytd-search,ytd-rich-item-renderer,ytd-video-renderer,
    ytd-watch-metadata,ytd-comments,ytd-watch-next-secondary-results-renderer{display:block}</style>
    <header><input aria-label="Search"></header><ytd-app><main>${body}</main></ytd-app>`;
for (const width of [1440,390]) test("YouTube same-document transitions " + width, async t => {
    const p = await open(t,yt + "/",youtube(home(6)),width);
    for (const [type,route,body] of [["home","/",home(6)],["search","/results?search_query=rail",search],["watch","/watch?v=1",watch]]) {
        const name = "yt-"+type;
        const navigate = () => p.evaluate(([route,body])=>{
            history.pushState({},"",route);
            document.querySelector("main").innerHTML = body;
        },[route,body]);
        await navigate();
        await p.capture(name+"-native");
        await p.focusMode(true);
        await p.view(name);
        await p.capture(name+"-on");
        await checkWidths(p);
        if (type === "home") {
            await p.getByText("Hide Shorts shelf").click();
            await p.locator("#contents").evaluate((list,more)=>{
                list.insertAdjacentHTML("beforeend",more);
                const a = list.querySelector("a");
                a.href="/watch?v=48";
                a.textContent="Route 48";
            },videoCard(40));
            await p.waitForTimeout(150);
            assert.equal(await p.getByText("Shorts",{exact:true}).isVisible(),false);
            await p.getByText("Show Shorts shelf").click();
            await p.locator(".ay-feed").click();
            assert.equal(await p.getByRole("link",{name:"Route 48",exact:true}).getAttribute("href"),"/watch?v=48");
            await p.getByText("Back to Calm Focus").click();
            assert.equal(await p.locator(".ay-row a").first().getAttribute("href"),yt+"/watch?v=48");
            assert.equal(await p.locator(".ay-primary").getAttribute("href"),yt+"/watch?v=48");
        }
        if (type === "watch") {
            await p.getByText("Hide recommendations").click();
            assert.ok(await p.getByText("Queue").isVisible());
            await p.locator("textarea").fill("draft");
            await p.evaluate(()=>history.pushState({},"","/watch?v=2"));
            await p.locator("ytd-watch-flexy").evaluate(el=>el.toggleAttribute("theater"));
            await p.view(null);
            await p.locator("ytd-watch-flexy").evaluate(el=>el.toggleAttribute("theater"));
            await p.view(name);
        }
        await p.focusMode(false);
        await p.capture(name+"-restored");
        if (type === "watch") assert.equal(await p.locator("textarea").inputValue(),"draft");
        assert.equal(await p.locator("[data-asterick-owned=media-choice],[data-asterick-fold]").count(),0);
        await p.focusMode(true);
        await navigate();
        await p.view(name);
        await p.focusMode(false);
    }
});

const historyURL = yt+"/feed/history";
function historyArtwork(i) {
    // Original, local artwork. No request for a thumbnail or a watch page.
    const colors = [["#036074","#80d6b0"],["#46265c","#f2abc1"],["#204592","#478ffe"],["#8d371e","#ffb458"]];
    const [sky,light] = colors[i%4];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="405" viewBox="0 0 720 405">
        <defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="${light}"/></linearGradient></defs>
        <rect width="720" height="405" fill="url(#a)"/><circle cx="${120+(i*107)%480}" cy="143" r="83" fill="#fff5d7"/>
        <path d="M0 230 L115 147 208 238 392 122 601 250 720 165V405H0Z" fill="${sky}" opacity=".7"/>
        <path d="M0 289 L75 255 175 281 270 182 365 221 438 176 625 295 720 226V405H0Z" fill="#0e213a" opacity=".65"/>
        <path d="M0 257 Q230 344 430 289 T720 286V405H0Z" fill="#0d182a"/>
        <text x="42" y="356" fill="#fff" font-family="Arial" font-weight="bold" font-size="40" letter-spacing="6">FIELD NOTES   /   ${i}</text>
        </svg>`;
    return '<img alt="" width="160" height="90" src="data:image/svg+xml,'+encodeURIComponent(svg)+'">';
}
function historyVideo(id,title,progress="",start="",extra="") {
    return `<ytd-video-renderer>${historyArtwork(id)}
        <h3><a id="video-title" href="/watch?v=field${id}${start}&list=walks&index=${id}">${title}</a></h3>
        <ytd-channel-name>Field Notes</ytd-channel-name>
        <ytd-thumbnail-overlay-time-status-renderer>20:00</ytd-thumbnail-overlay-time-status-renderer>
        ${progress ? `<ytd-thumbnail-overlay-resume-playback-renderer><div id="progress" style="width:${progress}"></div></ytd-thumbnail-overlay-resume-playback-renderer>` : ""}
        ${extra}<ytd-menu-renderer><button aria-haspopup="menu">Options</button></ytd-menu-renderer>
    </ytd-video-renderer>`;
}
const historyGroup = (date,items)=>`<ytd-item-section-renderer><div id="header"><ytd-item-section-header-renderer>
    <h2 id="title">${date}</h2></ytd-item-section-header-renderer></div><div id="contents">${items}</div></ytd-item-section-renderer>`;
const shortRun = Array.from({length:4},(_,i)=>`<ytm-shorts-lockup-view-model>${historyArtwork(i+1)}
    <h3><a href="/shorts/walk${i}?feature=history">Trail ${i+1}</a></h3></ytm-shorts-lockup-view-model>`).join("");
const historyPage = youtube(`<style>
    body{background:#0e1520;color:#fff} header{background:#101923} a{color:#b1dcff}
    input,button{background:#172536;color:#fff;padding:6px;border:1px solid #8fa5b7}
    ytd-item-section-renderer,ytd-browse-feed-actions-renderer,ytd-section-list-renderer{display:block}
    ytd-browse-feed-actions-renderer{padding:14px;display:flex;gap:8px;flex-wrap:wrap}
    ytd-video-renderer,ytm-shorts-lockup-view-model{display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:12px;border-bottom:1px solid #3a4655}
    ytd-video-renderer h3{max-width:100%;overflow-wrap:anywhere}
    [hidden]{display:none!important} main{padding:0} dialog{max-width:80%}
    </style><ytd-browse page-subtype="history"><ytd-two-column-browse-results-renderer>
    <ytd-browse-feed-actions-renderer><input aria-label="Search watch history"><button id="pause">Pause history</button>
    <button id="clear-history">Clear history</button></ytd-browse-feed-actions-renderer>
    <ytd-section-list-renderer id="primary">
    ${historyGroup("Today",shortRun+
        historyVideo(7,"Reading a landscape", "58%","&t=696s",'<a href="/watch?v=field7&list=walks&index=7&t=0s">From beginning</a>')+
        historyVideo(2,"Night skies in the high desert","25%")+
        historyVideo(3,"A walk along the ridge","100%"))}
    ${historyGroup("Yesterday",historyVideo(8,"Clouds over the valley")+historyVideo(7,"Reading a landscape","20%","&t=240s"))}
    </ytd-section-list-renderer></ytd-two-column-browse-results-renderer>
    <dialog><button id="confirm">Confirm</button><button id="cancel">Cancel</button></dialog>
    </ytd-browse>`);
async function openHistory(t) {
    const p = await open(t,historyURL,historyPage);
    await p.evaluate(()=>{
        const d = document.querySelector("dialog");
        const list = document.querySelector("#primary");
        window.changes = [];
        document.querySelector("ytd-browse").addEventListener("click",e=>{
            const target = e.target;
            if (target.matches("#pause,#clear-history,ytd-menu-renderer button")) {
                d.showModal();
                document.querySelector("#confirm").onclick = ()=>{
                    changes.push(target.id || "remove");
                    if (target.id === "clear-history") list.replaceChildren();
                    else if (target.id === "pause") target.textContent = "Resume history";
                    else target.closest("ytd-video-renderer").remove();
                    d.close();
                };
            }
            if (target.id === "cancel") d.close();
        });
        window.opened = [];
        document.addEventListener("click",e=>{
            const a = e.target.closest("a");
            if (!a || e.defaultPrevented) return;
            e.preventDefault();
            opened.push(a.pathname+a.search);
        });
    });
    return p;
}
const historyPanel = p=>p.locator('[data-asterick-view="yt-history"] .ay-workspace');

test("YouTube History dates, filters, native search, Shorts and late groups", async t=>{
    const p = await openHistory(t);
    const panel = historyPanel(p);
    await p.getByLabel("Search",{exact:true}).fill("global");
    await p.getByLabel("Search watch history").fill("native");
    await p.focusMode(true);
    await p.view("yt-history");
    await panel.getByText("YouTube history search").click();
    assert.ok(await p.getByLabel("Search watch history").evaluate(n=>n===document.activeElement));
    await panel.getByText("Back to Calm Focus").click();
    await panel.getByText("Yesterday",{exact:true}).first().click();
    const find = panel.getByLabel("Find in loaded history");
    await find.fill("landscape");
    assert.equal(await panel.locator(".ay-pick").count(),1);
    assert.match(await panel.locator(".ay-primary").getAttribute("href"),/field7&t=240s/);
    assert.equal(await p.getByLabel("Search watch history").inputValue(),"native");
    assert.equal(await p.getByLabel("Search",{exact:true}).inputValue(),"global");
    await panel.getByRole("button",{name:"Clear",exact:true}).click();
    const today = panel.locator(".ay-scope").filter({hasText:"Today"});
    await today.click();
    await panel.getByRole("button",{name:"Videos",exact:true}).click();
    assert.equal(await panel.locator(".ay-pick").count(),3);
    await panel.getByRole("button",{name:"All",exact:true}).click();
    await panel.locator("summary").press("Enter");
    await panel.locator(".ay-short-list .ay-visit").nth(2).click();
    assert.deepEqual(await p.evaluate(()=>opened),["/shorts/walk2?feature=history"]);
    await panel.getByRole("button",{name:"Shorts",exact:true}).click();
    assert.equal(await panel.locator(".ay-pick").count(),4);
    await today.focus();
    await p.locator("#primary").evaluate((n,html)=>n.insertAdjacentHTML("beforeend",html),
        historyGroup("Monday",historyVideo(10,"Late arrival"))+historyGroup("Monday",historyVideo(11,"Older entry")));
    await panel.getByText("Monday",{exact:true}).waitFor();
    assert.equal(await panel.locator(".ay-scope").count(),4);
    assert.ok(await today.evaluate(n=>n===document.activeElement && n.getAttribute("aria-pressed")==="true"));
    assert.deepEqual(await p.evaluate(()=>changes),[]);
});

test("YouTube History uses verified time links and updates recycled records", async t=>{
    const p = await openHistory(t);
    await p.focusMode(true);
    await p.view("yt-history");
    const panel = historyPanel(p);
    await panel.getByText("8:24 left").waitFor();
    await panel.getByRole("link",{name:"Resume"}).click();
    await panel.getByRole("link",{name:"Start over"}).click();
    assert.deepEqual(await p.evaluate(()=>opened),["/watch?v=field7&t=696s&list=walks&index=7","/watch?v=field7&list=walks&index=7&t=0s"]);
    await p.locator("#primary #progress").first().evaluate(n=>n.style.width="12%");
    await panel.getByText("12% watched").waitFor();
    assert.equal(await panel.locator(".ay-restart,.ay-times").count(),0);
    await panel.locator(".ay-pick").filter({hasText:"Night skies"}).click();
    assert.equal(await panel.locator(".ay-primary").textContent(),"Open video");
    assert.equal(await panel.locator(".ay-times").count(),0);
    await panel.locator(".ay-pick").filter({hasText:"along the ridge"}).click();
    await panel.getByText("Completed").waitFor();
    await panel.locator(".ay-scope").filter({hasText:"Yesterday"}).click();
    await panel.locator(".ay-pick").filter({hasText:"Clouds over"}).click();
    assert.equal(await panel.locator("progress").count(),0);
    await p.locator("#primary a[href*='field8']").evaluate(a=>{a.textContent="Recycled row";a.href="/watch?v=new";});
    await panel.locator(".ay-pick").filter({hasText:"Recycled row"}).waitFor();
    assert.ok(!(await panel.textContent()).includes("Clouds over"));
});

test("YouTube History management only through native confirmation and cancellation", async t=>{
    const p = await openHistory(t);
    const panel = historyPanel(p);
    await p.focusMode(true);
    await p.view("yt-history");
    await panel.getByText("History controls").click();
    assert.equal(await p.evaluate(()=>document.activeElement.id),"pause");
    assert.equal(await p.locator("dialog[open]").count(),0);
    for (const action of ["#pause","#clear-history","ytd-menu-renderer button"]) {
        if (await panel.locator(".ay-feed").textContent() === "Original layout") await panel.locator(".ay-feed").click();
        await p.locator(action).first().click();
        await p.view(null);
        await p.locator("#cancel").click();
        await p.view("yt-history");
    }
    assert.deepEqual(await p.evaluate(()=>changes),[]);
    await panel.getByText("More options on YouTube").click();
    assert.ok(await p.locator("ytd-menu-renderer button").first().evaluate(n=>n===document.activeElement));
    await p.keyboard.press("Enter");
    await p.view(null);
    await p.locator("#confirm").click();
    await p.view("yt-history");
    assert.equal(await panel.locator('a[href*="t=696s"]').count(),0);
    assert.ok(!(await panel.locator(".ay-headline").textContent()).includes("Reading a landscape"));
    for (const id of ["pause","clear-history"]) {
        await panel.getByText("History controls").click();
        await p.locator("#"+id).click();
        await p.view(null);
        await p.locator("#confirm").click();
        if (id === "pause") await p.view("yt-history");
    }
    await p.waitForTimeout(180);
    assert.equal(await panel.count(),0);
    assert.deepEqual(await p.evaluate(()=>changes),["remove","pause","clear-history"]);
    assert.equal(await p.locator("#pause").textContent(),"Resume history");
});

test("YouTube History clears on account, message and route changes without scanner leaks", async t=>{
    const p = await openHistory(t);
    const panel = historyPanel(p);
    await p.locator("#primary #video-title").first().evaluate(n=>{n.textContent="CANARY";n.href="/watch?v=CANARY";});
    const scan = async()=>assert.doesNotMatch(JSON.stringify(await p.send("ASTERICK_RUN_PAGE_SCAN")),/CANARY/);
    await scan();
    await p.focusMode(true);
    await p.view("yt-history");
    await panel.locator(".ay-headline").filter({hasText:"CANARY"}).waitFor();
    await scan();
    await p.evaluate(()=>window.dispatchEvent(new Event("yt-account-changed")));
    await p.view(null);
    await p.evaluate(()=>document.dispatchEvent(new Event("yt-navigate-finish",{bubbles:true})));
    await p.waitForTimeout(180);
    assert.equal(await panel.count(),0);
    await p.locator("#primary").evaluate((n,html)=>n.innerHTML=html,historyGroup("Today",historyVideo(14,"Other account")));
    await p.view("yt-history");
    assert.ok(!(await panel.textContent()).includes("CANARY"));
    await p.locator("#primary").evaluate(n=>n.insertAdjacentHTML("beforebegin","<ytd-message-renderer>Sign in to see history</ytd-message-renderer>"));
    await p.view(null);
    assert.ok(await p.locator("ytd-message-renderer").isVisible());
    await p.locator("ytd-message-renderer").evaluate(n=>n.remove());
    await p.view("yt-history");
    await p.evaluate(()=>history.pushState({},"","/results"));
    await p.view(null);
    assert.equal(await p.locator(".ay-workspace").count(),0);
    await scan();
});

test("YouTube History pagination, RTL titles, incoming records and recycled actions", async t=>{
    const p = await openHistory(t);
    const panel = historyPanel(p);
    const many = Array.from({length:40},(_,i)=>historyVideo(i+20,"مسار "+i+" — "+("Landscape".repeat(6)))).join("");
    await p.locator("#primary").evaluate((n,html)=>n.innerHTML=html,historyGroup("सोमवार",many));
    await p.focusMode(true);
    await p.view("yt-history");
    assert.equal(await panel.locator(".ay-pick").count(),18);
    await panel.getByText("More items",{exact:true}).click();
    await panel.locator(".ay-primary[href*='field38&']").waitFor();
    assert.ok(await panel.locator(".ay-pick").first().evaluate(el=>el===document.activeElement));
    await panel.locator(".ay-pick").nth(3).focus();
    await p.locator("#primary #contents").evaluate((list,html)=>list.insertAdjacentHTML("afterbegin",html),
        historyVideo(83,"Inserted at the beginning"));
    await panel.locator(".ay-count").filter({hasText:"41 loaded"}).waitFor();
    assert.ok(await p.evaluate(()=>document.activeElement.textContent.includes("مسار 21")));
    await panel.locator(".ay-primary[href*='field38&']").waitFor();
    await p.locator("ytd-video-renderer").nth(19).evaluate(n=>n.querySelector("ytd-menu-renderer").remove());
    await panel.getByText("Show in YouTube").waitFor();
    await p.setViewportSize({width:320,height:720});
    await p.addStyleTag({content:".ay-workspace * {font-size:32px!important;line-height:1.5!important;letter-spacing:.12em;word-spacing:.16em}"});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    await p.focusMode(false);
    await p.view(null);
});

test("YouTube History preview, keyboard return, zoom and seven viewport sizes", async t=>{
    const p = await openHistory(t);
    const panel = historyPanel(p);
    const qa = process.env.YT_QA;
    if (qa) await fs.mkdir(path.join(qa,"screens"),{recursive:true});
    for (const [width,height] of [[1440,900],[1366,768],[1024,768],[768,1024],[390,844],[320,720],[1920,1080]]) {
        await p.setViewportSize({width,height});
        const capture = async label=>{
            if (!qa) return;
            await p.mouse.move(0,0);
            await p.evaluate(()=>scrollTo(0,0));
            await p.screenshot({path:path.join(qa,"screens","history-fixture-"+width+"-"+label+".png")});
        };
        await capture("native");
        await p.focusMode(true);
        await p.view("yt-history");
        await panel.locator(".ay-scope").filter({hasText:"Today"}).click();
        await panel.locator(".ay-pick canvas").first().waitFor({state:"attached"});
        await capture("enabled");
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"list overflow "+width);
        const pick = panel.locator(".ay-pick").filter({hasText:"Night skies"});
        await pick.press("Enter");
        await panel.locator(".ay-headline").filter({hasText:"Night skies"}).waitFor();
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"detail overflow "+width);
        await capture("updated");
        if (width <= 768) {
            await panel.locator(".ay-back").press("Enter");
            assert.ok(await pick.evaluate(n=>n===document.activeElement));
        }
        if (qa && width === 1440) {
            await p.addScriptTag({path:require.resolve("axe-core/axe.min.js")});
            const issues = await p.evaluate(async()=>(await axe.run(".ay-workspace")).violations
                .map(v=>[v.id,v.impact,v.nodes[0].failureSummary]));
            t.diagnostic(JSON.stringify({issues}));
            assert.equal(issues.filter(([,impact])=>["serious","critical"].includes(impact)).length,0);
        }
        await p.focusMode(false);
        await p.view(null);
        await capture("restored");
        assert.equal(await p.locator("[data-asterick-owned]").count(),0);
    }
    await p.focusMode(true);
    await p.view("yt-history");
    await p.emulateMedia({forcedColors:"active",reducedMotion:"reduce"});
    await checkWidths(p);
    assert.deepEqual(await p.evaluate(()=>changes),[]);
});

// Mirror the centered column, fixed category strip and delayed mount seen on
// signed-in desktop YouTube. All of the feed data below is synthetic.
const centeredStyle = `<style>
    body{background:#0d1420;color:white}header{background:#101a29;position:sticky;top:0;z-index:4;height:36px}
    input{color:inherit;background:#172735;border:1px solid #8294a8;padding:6px}
    main{padding:0;margin-inline-start:min(16vw,230px)} ytd-page-manager{display:block}
    ytd-page-manager > ytd-browse{display:flex;flex-direction:column;align-items:center}
    ytd-rich-grid-renderer,ytd-section-list-renderer{width:100%;display:block}
    #contents{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:12px}
    ytd-feed-filter-chip-bar-renderer{display:flex;position:fixed;inset:60px 0 auto min(16vw,230px);z-index:2;gap:10px;overflow:hidden;background:#0d1420;padding:6px}
    yt-chip-cloud-chip-renderer{padding:8px 14px;background:#253245;border-radius:10px;white-space:nowrap}
    ytd-rich-item-renderer img{width:100%;height:auto}a{color:#bde2ff}
    @media(max-width:950px){main{margin:0}ytd-feed-filter-chip-bar-renderer{inset-inline-start:0}}
    </style>`;
const explorerTitles = ["Desert soundtrack","Indie music sessions","Film soundtrack collection","Java DSA tutorial",
    "Python programming","Football match highlights","Baking bread at home","Cricket highlights","Jazz music playlist",
    "Robotics for beginners","Acoustic guitar","Unsorted item"];
const gridItems = explorerTitles.map((title,i)=>`<ytd-rich-item-renderer>
    <yt-lockup-view-model><a id="thumbnail" href="/watch?v=lesson${i}">${historyArtwork(i+1)}</a>
    <h3><a class="yt-lockup-metadata-view-model__title" href="/watch?v=lesson${i}">${title}</a></h3>
    <div class="yt-content-metadata-view-model__metadata-row">Studio ${i+1}</div>
    <div class="yt-content-metadata-view-model__metadata-row">Featured video</div></yt-lockup-view-model>
    </ytd-rich-item-renderer>`).join("");
const richHome = `<ytd-browse page-subtype=home><ytd-rich-grid-renderer>
    <ytd-feed-filter-chip-bar-renderer>${["All","Music","Robotics","Podcasts","Football"].map(x=>"<yt-chip-cloud-chip-renderer>"+x+"</yt-chip-cloud-chip-renderer>").join("")}</ytd-feed-filter-chip-bar-renderer>
    <div id="contents">${gridItems}</div></ytd-rich-grid-renderer></ytd-browse>`;
const playlistFeed = `<ytd-browse page-subtype=playlists><ytd-rich-grid-renderer><div id="contents">
    ${[1,2,3,4,5].map(i=>`<ytd-rich-item-renderer>${historyArtwork(i)}
    <h3><a href="/playlist?list=list${i}">Collection ${i}</a></h3><span id="video-count">${i+1} videos</span></ytd-rich-item-renderer>`).join("")}
    </div></ytd-rich-grid-renderer></ytd-browse>`;
const centerPage = body=>youtube(centeredStyle+"<ytd-page-manager>"+body+"</ytd-page-manager>");
async function verifyWorkspace(p) {
    await p.locator(".ay-workspace").waitFor();
    const check = await p.evaluate(()=>{
        const shell = document.querySelector(".ay-workspace");
        const parent = shell.parentElement;
        return [document.querySelectorAll(".ay-workspace").length,shell.offsetWidth,parent.clientWidth,
            document.documentElement.scrollWidth-innerWidth,shell.querySelector(".ay-path").offsetHeight];
    });
    assert.equal(check[0],1);
    assert.ok(check[1] >= check[2]*0.85 && check[3]<=0 && check[4]<130,"workspace geometry "+check);
}

test("YouTube centered Home survives reload, delayed data, native return and renderer replacement",async t=>{
    const p = await open(t,yt+"/",centerPage(richHome),1884);
    await p.focusMode(true);
    await p.view("yt-home");
    const shell = p.locator(".ay-workspace");
    await verifyWorkspace(p);
    const scope = text=>shell.locator(".ay-scope").filter({hasText:text});
    await shell.locator(".ay-local").click();
    await scope("Programming").click();
    assert.equal(await shell.locator(".ay-pick").count(),2);
    await scope("Robotics").click();
    assert.equal(await shell.locator(".ay-pick").count(),1);
    await scope("All videos").click();
    assert.equal(await shell.locator(".ay-pick").count(),12);
    await shell.locator(".ay-feed").click();
    await p.getByRole("link",{name:"Unsorted item"}).waitFor();
    assert.equal(await worker.evaluate(async()=> (await chrome.storage.local.get("asterickFocusMode")).asterickFocusMode),true);
    await p.reload();
    await p.view("yt-home");
    await verifyWorkspace(p);
    assert.ok(await shell.locator(".ay-panes").isVisible());
    await shell.evaluate(n=>n.remove());
    await shell.waitFor();
    await p.evaluate(()=>document.querySelector("ytd-page-manager").replaceChildren());
    await p.view(null);
    await p.locator("ytd-page-manager").evaluate((n,html)=>n.innerHTML=html,richHome);
    await p.view("yt-home");
    await verifyWorkspace(p);
    await p.locator("#contents").evaluate(n=>n.insertAdjacentHTML("beforeend","<ytd-ad-slot-renderer>Sponsored</ytd-ad-slot-renderer>"));
    await p.waitForFunction(()=>!document.querySelector("#contents").inert);
    assert.ok(await p.getByText("Sponsored").isVisible());
    await shell.locator(".ay-off").click();
    await p.view(null);
    await p.reload();
    await p.locator("#asterick-host").waitFor({state:"attached"});
    assert.equal(await shell.count(),0);
});

test("YouTube Home and Explore keep topics horizontal and reachable across updates",async t=>{
    const more = ["Real Madrid","Travel","Gaming","Technology","Fitness","Podcasts","Live","Street food","Classical music","Mixes","Premier League","Data Structures"];
    const p = await open(t,yt+"/",centerPage(richHome),1884);
    await p.setViewportSize({width:1884,height:940});
    await p.evaluate(names=>{
        const chips = document.querySelector("ytd-feed-filter-chip-bar-renderer");
        const list = document.querySelector("#contents");
        for (const name of names) {
            const chip=document.createElement("yt-chip-cloud-chip-renderer");
            chip.textContent=name;
            chips.append(chip);
        }
        for (let i=0;i<57;i++) {
            const card=list.firstElementChild.cloneNode(true);
            card.querySelector("h3 a").textContent=names[i%names.length]+" highlights "+i;
            card.querySelectorAll("a").forEach(a=>a.href="/watch?v=extra"+i);
            list.append(card);
        }
    },more);
    await p.focusMode(true);
    await p.view("yt-home");
    const strip = p.locator(".ay-topics .ay-filters");
    const chips = p.locator("ytd-feed-filter-chip-bar-renderer");
    const left = p.getByRole("button",{name:"Previous topics"});
    const right = p.getByRole("button",{name:"More topics"});
    const capture = async name=>{
        if (!process.env.YT_QA) return;
        const dir=path.join(process.env.YT_QA,"screens");
        await fs.mkdir(dir,{recursive:true});
        await p.mouse.move(0,0);
        await p.screenshot({path:path.join(dir,"topics-"+name+".png")});
    };
    const check = async ()=>{
        await verifyWorkspace(p);
        assert.ok(await strip.evaluate(el=>el.scrollWidth>el.clientWidth && el.scrollHeight===el.clientHeight &&
            new Set(Array.from(el.children,n=>n.offsetTop)).size===1 &&
            el.getBoundingClientRect().bottom<=document.querySelector(".ay-results").getBoundingClientRect().top));
    };
    await check();
    assert.equal(await chips.isVisible(),false);
    assert.equal(await left.isDisabled(),true);
    await p.locator(".ay-count").filter({hasText:"69 loaded"}).waitFor();
    await capture("home-1884");
    await p.locator(".ay-local").click();
    await right.click();
    await p.waitForFunction(()=>document.querySelector(".ay-topics .ay-filters").scrollLeft>0);
    await left.click();
    await p.waitForFunction(()=>document.querySelector(".ay-topics .ay-filters").scrollLeft===0);
    await strip.locator(".ay-scope").first().press("End");
    await p.keyboard.press("Enter");
    const selected=strip.locator('[aria-pressed="true"]');
    const name=await selected.locator(".ay-scope-title").textContent();
    assert.equal(name,"Data Structures");
    await p.locator("#contents h3 a").last().evaluate(n=>n.textContent="Data Structures and algorithms");
    await selected.getByText("5 loaded").waitFor();
    assert.ok(await selected.evaluate(n=>n===document.activeElement && n.getBoundingClientRect().right<=n.parentElement.getBoundingClientRect().right+1));
    await capture("home-selected-1884");
    await p.keyboard.press("Home");
    await p.keyboard.press("ArrowRight");
    await p.keyboard.press("Enter");
    assert.equal(await selected.locator(".ay-scope-title").textContent(),"Music");
    await p.getByRole("button",{name:"YouTube filters"}).click();
    assert.ok(await chips.isVisible());
    await p.getByText("Back to Calm Focus").click();
    assert.equal(await selected.locator(".ay-scope-title").textContent(),"Music");
    await p.evaluate(()=>{
        history.pushState({},"","/feed/explore");
        document.querySelector("ytd-browse").setAttribute("page-subtype","explore");
    });
    await p.view("yt-explore");
    for (const width of [1366,1024,768,390,320]) {
        await p.setViewportSize({width,height:844});
        await check();
        if (width===390) await capture("explore-390");
    }
    await p.focusMode(false);
    await p.view(null);
    assert.ok(await chips.isVisible());
});

test("YouTube All videos crosses batches in both directions and topic links open full feeds",async t=>{
    const page=richHome.replace('<div id="contents">'+gridItems,
        '<div id="contents">'+gridItems+gridItems+'<ytd-continuation-item-renderer></ytd-continuation-item-renderer>');
    const p=await open(t,yt+"/",centerPage('<style>header::after{content:"";position:fixed;inset:56px 0 auto;height:56px;background:#101923}ytd-continuation-item-renderer{display:block;height:48px}</style>'+page),1908);
    await p.setViewportSize({width:1908,height:952});
    await p.focusMode(true);
    await p.view("yt-home");
    const rows=p.locator(".ay-rows");
    await p.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
    const top=await p.locator(".ay-bar").boundingBox();
    assert.ok(top.y>=112);
    await p.evaluate(()=>scrollTo(0,0));
    await p.evaluate(()=>{
        const more=document.querySelector("ytd-continuation-item-renderer");
        window.loads=0;
        const observer=new IntersectionObserver(entries=>{
            for (const e of entries) if (e.isIntersecting && e.intersectionRect.height>0) {
                window.loads++;
                for(let i=0;i<20;i++){
                    const clone=more.parentNode.firstElementChild.cloneNode(true);
                    clone.querySelector("h3 a").textContent="More recommendations "+i;
                    clone.querySelectorAll("a").forEach(a=>a.href="/watch?v=rec"+i);
                    more.before(clone);
                }
                more.remove();
                observer.disconnect();
            }
        });
        observer.observe(more);
    });
    const capture=async label=>{
        if (!process.env.YT_QA) return;
        const dir=path.join(process.env.YT_QA,"screens");
        await fs.mkdir(dir,{recursive:true});
        await p.screenshot({path:path.join(dir,"stream-home-"+label+".png")});
    };
    await rows.locator("canvas").first().waitFor();
    await capture("initial");
    assert.equal(await p.evaluate(()=>window.loads),0);
    const edge=down=>rows.evaluate((el,down)=>el.scrollTop=down ? el.scrollHeight : 0,down);
    await edge(true);
    await p.locator(".ay-count").filter({hasText:"7–24"}).waitFor();
    await edge(true);
    await p.locator(".ay-count").filter({hasText:"44 loaded"}).waitFor();
    await rows.getByText("More recommendations 0",{exact:true}).waitFor();
    assert.equal(await p.evaluate(()=>window.loads),1);
    assert.equal(await p.locator("[data-asterick-load]").count(),0);
    assert.equal(await p.locator(".ay-primary").getAttribute("href"),yt+"/watch?v=lesson0");
    await capture("next");
    for(let n=0;n<5;n++){
        await edge(false);
        await p.waitForTimeout(65);
    }
    await p.locator(".ay-count").filter({hasText:"1–18"}).waitFor();
    assert.equal(await p.evaluate(()=>scrollY),0);
    assert.equal(await rows.locator(".ay-row").count(),18);
    for(let n=0;n<6;n++){
        await edge(true);
        await p.waitForTimeout(65);
    }
    await p.locator(".ay-more").filter({hasText:"No more videos yet"}).waitFor();
    assert.equal(await p.evaluate(()=>window.loads),1);
    const url=yt+"/results?search_query=Football&sp=EgIQAQ%253D%253D";
    const results=Array.from({length:30},(_,i)=>videoCard(i).replaceAll("rich-item","video")).join("");
    fixture.set(url,'<!doctype html><meta charset=utf-8><link rel=icon href="data:,">'+centerPage(
        '<ytd-search><ytd-section-list-renderer><div id="contents">'+results+'</div></ytd-section-list-renderer></ytd-search>'));
    const link=p.locator("a.ay-scope").filter({hasText:"Football"});
    await link.click();
    await p.view("yt-explore");
    assert.equal(p.url(),url+"#asterick-topic");
    assert.equal(await p.locator(".ay-accent").textContent(),"Football");
    assert.match(await p.locator(".ay-count").textContent(),/^30 loaded/);
    assert.ok((await p.locator(".ay-topics").boundingBox()).y>=(await p.locator(".ay-bar").boundingBox()).y+40);
    assert.match(await p.locator(".ay-scope").filter({hasText:"Music"}).getAttribute("href"),/search_query=Music&/);
    await p.reload();
    await p.view("yt-explore");
    await p.locator(".ay-scope").filter({hasText:"All videos"}).click();
    await p.view("yt-home");
});

test("YouTube categories follow incoming and recycled titles without activating native chips",async t=>{
    const p = await open(t,yt+"/",centerPage(richHome));
    await p.evaluate(()=>{
        window.chipClicks = 0;
        document.querySelector("ytd-feed-filter-chip-bar-renderer").addEventListener("click",()=>chipClicks++);
    });
    await p.focusMode(true);
    await p.view("yt-home");
    const panel=p.locator(".ay-workspace");
    await panel.locator(".ay-local").click();
    await panel.locator(".ay-scope").filter({hasText:"Music"}).press("Enter");
    await panel.locator(".ay-next").press("Enter");
    const primary=panel.locator(".ay-primary");
    assert.equal(await primary.getAttribute("href"),yt+"/watch?v=lesson2");
    const feed=p.locator("#contents");
    for (let i=0;i<3;i++) {
        await feed.evaluate((list,i)=>{
            const card = document.createElement("ytd-rich-item-renderer");
            const heading = document.createElement("h3");
            const link = document.createElement("a");
            link.href="/watch?v=incoming"+i;
            link.textContent="C++ playlist "+i;
            heading.append(link);
            card.append(document.createElement("img"),heading);
            list.append(card);
        },i);
        await panel.locator(".ay-scope").filter({hasText:"Programming"}).getByText((3+i)+" loaded").waitFor();
        assert.equal(await primary.getAttribute("href"),yt+"/watch?v=lesson2");
        assert.equal(await panel.locator(".ay-count").textContent(),"5 loaded");
    }
    await feed.locator("h3 a").nth(2).evaluate(a=>{a.href="/watch?v=replaced";a.textContent="New book";});
    await panel.locator(".ay-count").filter({hasText:"4 loaded"}).waitFor();
    assert.equal(await primary.getAttribute("href"),yt+"/watch?v=lesson0");
    await panel.locator(".ay-scope").filter({hasText:"Programming"}).press("Enter");
    await panel.locator(".ay-collection").filter({hasText:"C++"}).getByRole("button").press("Enter");
    assert.equal(await primary.getAttribute("href"),yt+"/watch?v=incoming0");
    // The image can finish long after the card is inserted. Use distinct
    // dimensions so a stale preview from the previous card cannot pass.
    const previews=panel.locator(".ay-preview canvas");
    assert.equal(await previews.count(),0);
    for (let i=0;i<3;i++) {
        if (i) await panel.locator(".ay-next").press("Enter");
        const width=360+i;
        await feed.locator("ytd-rich-item-renderer").filter({hasText:"C++ playlist "+i}).locator("img")
            .evaluate((img,width)=>{
                const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="200"><rect width="100%" height="100%" fill="navy"/></svg>';
                img.src="data:image/svg+xml,"+encodeURIComponent(svg);
            },width);
        await panel.locator('.ay-preview canvas[width="'+width+'"]').waitFor({state:"attached"});
        assert.equal(await primary.getAttribute("href"),yt+"/watch?v=incoming"+i);
    }
    assert.equal(await panel.count(),1);
    assert.equal(await p.evaluate(()=>chipClicks),0);
    assert.equal(p.url(),yt+"/");
});

test("YouTube folded Home loads source-less thumbnails for the current page and restores native layout",async t=>{
    const lazy = richHome.replaceAll(/<img [^>]+>/g,
        '<yt-thumbnail-view-model><div style="transform:translateY(-50%)"><img class="ytCoreImageHost" alt=""></div></yt-thumbnail-view-model>');
    const p = await open(t,yt+"/",centerPage(lazy));
    const feed=p.locator("#contents");
    await feed.evaluate(list=>list.innerHTML+=list.innerHTML);
    await p.focusMode(true);
    await p.view("yt-home");
    // YouTube supplies no src until its own observer sees the thumbnail.
    // Install the observer only once the original grid is fully folded.
    assert.equal(await feed.evaluate(n=>n.offsetHeight),0);
    await p.evaluate(html=>{
        const template=document.createElement("template");
        template.innerHTML=html;
        const observer=new IntersectionObserver(entries=>{
            for (const entry of entries) if (entry.isIntersecting && entry.intersectionRect.height>0) {
                entry.target.src=template.content.firstChild.src;
                observer.unobserve(entry.target);
            }
        });
        document.querySelectorAll("#contents img").forEach(img=>observer.observe(img));
    },historyArtwork(2));
    const shell=p.locator(".ay-workspace");
    await shell.locator(".ay-preview canvas").waitFor();
    await p.waitForFunction(()=>document.querySelectorAll(".ay-rows canvas").length===18);
    assert.equal(await feed.locator("img[src]").count(),18);
    assert.equal(await feed.locator("[data-asterick-thumbnail]").count(),0);
    assert.equal(await p.evaluate(()=>scrollY),0);
    await shell.locator(".ay-rows").evaluate(el=>el.scrollTop=el.scrollHeight);
    await p.waitForFunction(()=>document.querySelectorAll("#contents img[src]").length===24);
    await p.waitForFunction(()=>document.querySelectorAll(".ay-rows canvas").length===18);
    assert.equal(await feed.locator("img[src]").count(),24);
    await shell.locator(".ay-local").click();
    await shell.locator(".ay-scope").filter({hasText:"Music"}).click();
    await shell.locator(".ay-collection canvas").first().waitFor();
    await feed.locator("img").first().evaluate(img=>img.replaceWith(new Image()));
    await feed.locator("[data-asterick-thumbnail]").waitFor({state:"attached"});
    await shell.locator(".ay-feed").click();
    assert.equal(await feed.locator("[data-asterick-thumbnail]").count(),0);
    await shell.locator(".ay-feed").click();
    await feed.locator("[data-asterick-thumbnail]").waitFor({state:"attached"});
    await p.focusMode(false);
    await p.view(null);
    assert.equal(await p.locator("[data-asterick-thumbnail],[data-asterick-source]").count(),0);
});

test("YouTube previews fit the native Search row and follow the channel header",async t=>{
    const card = '<ytd-video-renderer><ytd-thumbnail>'+historyArtwork(1)+
        '<ytd-thumbnail-overlay-time-status-renderer>15:2915:29</ytd-thumbnail-overlay-time-status-renderer></ytd-thumbnail>'+
        '<h3><a href="/watch?v=field">Field notes</a></h3></ytd-video-renderer>';
    const results = '<ytd-search style="display:flex;justify-content:center;overflow:auto"><div id="container" style="min-width:95%">'+card+'</div></ytd-search>';
    const p = await open(t,yt+"/results?search_query=field",centerPage(results));
    await p.focusMode(true);
    await p.view("yt-search");
    const preview=p.locator(".ay-preview canvas");
    await preview.waitFor();
    assert.equal(await p.locator(".ay-preview .ay-time").textContent(),"15:29");
    assert.ok(await p.locator(".ay-workspace").evaluate(n=>n.getBoundingClientRect().left>=0 &&
        n.getBoundingClientRect().right<=innerWidth && n.getBoundingClientRect().bottom<=n.nextElementSibling.getBoundingClientRect().top));
    await p.evaluate(card=>{
        history.pushState({},"","/@field/videos");
        document.querySelector("ytd-page-manager").innerHTML='<ytd-browse><div id="header" style="height:240px"><yt-page-header-renderer></yt-page-header-renderer></div>'+card+'</ytd-browse>';
    },card);
    await p.view("yt-channel");
    await preview.waitFor();
    assert.ok(await preview.evaluate(n=>n.getBoundingClientRect().top>=document.querySelector("#header").getBoundingClientRect().bottom));
});

test("YouTube History scroll stays in the workspace and native mode is reversible",async t=>{
    const p = await openHistory(t);
    await p.locator("#primary #contents").first().evaluate((list,html)=>list.insertAdjacentHTML("beforeend",html),
        Array.from({length:110},(_,i)=>historyVideo(i+20,"Long history "+i)).join(""));
    await p.focusMode(true);
    await p.view("yt-history");
    const panel = historyPanel(p);
    assert.equal(await panel.locator(".ay-scope[aria-pressed=true] .ay-scope-title").textContent(),"Today");
    await p.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
    assert.ok(await panel.evaluate(el=>el.getBoundingClientRect().bottom>0));
    assert.ok(await p.locator("#primary").evaluate(n=>!!n.closest("[inert]")));
    await panel.getByText("More items",{exact:true}).click();
    assert.match(await panel.locator(".ay-count").textContent(),/19–36/);
    await panel.locator(".ay-feed").click();
    assert.ok(await p.locator("#primary").evaluate(n=>!n.closest("[inert]")));
    await panel.getByText("Back to Calm Focus").click();
    assert.match(await panel.locator(".ay-count").textContent(),/19–36/);
    await p.focusMode(false);
    await p.view(null);
    assert.equal(await p.locator("[data-asterick-source],[inert]").count(),0);
});

test("YouTube centered Home and Playlists use the available width and restore native scroll",async t=>{
    const p = await open(t,yt+"/",centerPage(richHome),1884);
    const qa = process.env.YT_QA;
    if (qa) await fs.mkdir(path.join(qa,"screens"),{recursive:true});
    for (const [kind,route,body] of [["home","/",richHome],["library","/feed/playlists",playlistFeed]]) {
        await p.evaluate(([route,body])=>{
            history.pushState({},"",route);
            document.querySelector("ytd-page-manager").innerHTML=body;
        },[route,body]);
        for (const [width,height] of [[1884,940],[1440,900],[1366,768],[1024,768],[768,1024],[390,844],[320,720],[1920,1080]]) {
            await p.setViewportSize({width,height});
            const capture=async label=>{
                if (!qa) return;
                await p.evaluate(()=>scrollTo(0,0));
                await p.mouse.move(0,0);
                await p.screenshot({path:path.join(qa,"screens",kind+"-fixture-"+width+"-"+label+".png")});
            };
            await capture("native");
            await p.focusMode(true);
            await p.view("yt-"+kind);
            await verifyWorkspace(p);
            const shell=p.locator(".ay-workspace");
            await shell.locator(".ay-pick canvas").first().waitFor({state:"attached"});
            assert.equal(await p.locator("#contents").evaluate(n=>n.offsetHeight),0);
            if (kind==="home") {
                await shell.locator(".ay-local").click();
                await shell.locator(".ay-scope").filter({hasText:"Music"}).click();
            }
            await capture("enabled");
            if (kind==="home") {
                await shell.locator(".ay-collection").filter({hasText:"Soundtracks"}).waitFor();
                assert.equal(await shell.locator(".ay-primary").getAttribute("href"),yt+"/watch?v=lesson0");
                if (width>=1366) {
                    await shell.locator(".ay-next").click();
                    assert.equal(await shell.locator(".ay-primary").getAttribute("href"),yt+"/watch?v=lesson2");
                }
                await shell.locator(".ay-switch-list").click();
                assert.equal(await shell.locator(".ay-pick").count(),5);
                await shell.locator(".ay-switch-list").click();
                await shell.locator(".ay-pick").filter({hasText:"Indie"}).click();
            } else {
                await shell.locator(".ay-pick").nth(2).click();
                assert.match(await shell.locator(".ay-primary").getAttribute("href"),/playlist\?list=list3$/);
            }
            await shell.locator(".ay-headline").waitFor();
            await verifyWorkspace(p);
            if (qa && width===1440) {
                if (!await p.evaluate(()=>!!window.axe)) await p.addScriptTag({path:require.resolve("axe-core/axe.min.js")});
                const violations=await p.evaluate(async()=>(await axe.run(".ay-workspace")).violations.map(v=>[v.id,v.impact]));
                t.diagnostic(JSON.stringify({kind,violations}));
                assert.deepEqual(violations.filter(([,severity])=>["serious","critical"].includes(severity)),[]);
            }
            await capture("updated");
            await p.focusMode(false);
            await p.view(null);
            assert.equal(await p.locator("[data-asterick-source],[inert],.ay-workspace").count(),0);
            assert.ok(await p.locator("#contents").evaluate(n=>n.offsetHeight>0));
            await capture("restored");
        }
    }
});

const lesson = youtube(`<style>
    body{background:#0e141e;color:white} header{background:#131c29}
    ytd-app ytd-watch-flexy{display:grid;grid-template-columns:minmax(0,7fr) minmax(340px,3fr);gap:20px}
    video{display:block;width:100%;aspect-ratio:16/9;background:black}
    ytd-watch-metadata, ytd-comments, ytd-playlist-panel-renderer{display:block;padding:12px;margin-block:12px}
    h1{font-size:22px;margin:0} a{color:#bbe0ff} button,input,textarea,select{background:#1a2a3c;color:white;border:1px solid #91a3b9;padding:6px}
    #secondary{min-width:0} @media(max-width:960px){ytd-app ytd-watch-flexy{display:block} #secondary{display:none}}
    </style><ytd-watch-flexy video-id="lesson"><div id="primary">
    <div id="movie_player"><video muted controls></video></div>
    <ytd-watch-metadata><h1>Drawing a circle with vectors</h1>
    <div id="description"><button id="expand" aria-expanded="false">More</button>
    <div id="description-inline-expander" hidden>
    ${["Coordinates","Creating the origin","Radius and angle","Sine and cosine","Looping over points","Drawing the path","Final result"].map((name,i)=>
        `<ytd-macro-markers-list-item-renderer><a href="/watch?v=lesson${i ? "&t="+i+"s" : ""}&list=practice&index=2"><span id="title">${name}</span> <span id="time">0:0${i}</span></a></ytd-macro-markers-list-item-renderer><br>`).join("")}
    <ytd-video-description-transcript-section-renderer><button id="show">Show transcript</button></ytd-video-description-transcript-section-renderer>
    </div></div></ytd-watch-metadata>
    <ytd-comments id="comments"><textarea aria-label="Reply"></textarea></ytd-comments></div>
    <aside id="secondary"><div id="secondary-inner"><div id="panels">
    <ytd-transcript-renderer hidden><input aria-label="Find words"><select aria-label="Language"><option>English</option><option>Hindi</option></select></ytd-transcript-renderer>
    </div><div id="related"><ytd-playlist-panel-renderer><ytd-playlist-panel-video-renderer>
    <a href="/watch?v=next&list=practice&index=3">Next in series · Curves</a></ytd-playlist-panel-video-renderer></ytd-playlist-panel-renderer></div>
    </div></aside></ytd-watch-flexy>`);

async function openLesson(t) {
    const p = await open(t,yt+"/watch?v=lesson&list=practice&index=2",lesson);
    await p.evaluate(()=>{
        const section = document.querySelector("#description-inline-expander");
        document.querySelector("#expand").onclick = e=>{
            section.hidden = !section.hidden;
            e.target.setAttribute("aria-expanded",String(!section.hidden));
        };
        document.querySelector("#show").onclick = ()=>document.querySelector("ytd-transcript-renderer").hidden = false;
        window.seeks = [];
        section.onclick = e=>{
            const link = e.target.closest("a");
            if (!link) return;
            e.preventDefault();
            const seconds = parseInt(new URL(link.href).searchParams.get("t") || "0",10);
            seeks.push(seconds);
            document.querySelector("video").currentTime = seconds;
        };
    });
    return p;
}

test("YouTube study panel follows only supplied chapters and keeps native controls", async t => {
    const p = await openLesson(t);
    await p.focusMode(true);
    await p.view("yt-watch");
    const rows = p.locator(".ay-chapter");
    const panel = p.locator(".ay-workspace");
    assert.equal(await rows.count(),0);
    await p.locator("#expand").click();
    await rows.first().waitFor();
    assert.equal(await rows.count(),7);
    assert.match(await rows.nth(4).getAttribute("href"),/t=4s&list=practice&index=2$/);
    await rows.nth(4).press("Enter");
    assert.deepEqual(await p.evaluate(()=>seeks),[4]);
    const action = name=>panel.getByRole("button",{name,exact:true});
    await action("Transcript").click();
    assert.equal(await p.evaluate(()=>document.activeElement.id),"show");
    await p.keyboard.press("Enter");
    await p.getByLabel("Find words").fill("CANARY");
    await p.getByLabel("Language").selectOption("Hindi");
    await action("Hide panel").click();
    assert.ok(await rows.first().isHidden());
    await p.locator("ytd-watch-flexy").evaluate(el=>el.setAttribute("theater",""));
    await p.view(null);
    await p.locator("ytd-watch-flexy").evaluate(el=>el.removeAttribute("theater"));
    await p.view("yt-watch");
    assert.ok(await rows.first().isHidden());
    await action("Show panel").click();
    await action("Transcript").click();
    assert.ok(await p.getByLabel("Find words").evaluate(el=>el===document.activeElement));
    assert.equal(await p.locator("ytd-transcript-renderer").count(),1);
    assert.equal(await p.getByLabel("Find words").inputValue(),"CANARY");
    assert.equal(await p.getByLabel("Language").inputValue(),"Hindi");
    await action("Series").click();
    assert.ok(await p.locator("ytd-playlist-panel-renderer a").evaluate(el=>el===document.activeElement));
    await p.getByLabel("Reply").fill("CANARY");
    await p.setViewportSize({width:390,height:844});
    await p.locator("#primary .ay-workspace").waitFor();
    assert.ok(await p.getByLabel("Reply").evaluate(el=>el===document.activeElement));
    await p.evaluate(()=>{
        document.querySelector("#description-inline-expander").innerHTML =
          '<a href="/watch?v=lesson&t=0s">0:00</a> Start<br><a href="/watch?v=wrong&t=1s">0:01</a> Wrong<br>'+
          '<a href="https://example.org/watch?v=lesson&t=2s">0:02</a> External<br><a href="/watch?v=lesson&t=3s">0:04</a> Mismatch<br>'+
          '<a href="/watch?v=lesson&t=5s">0:05</a> दूसरा भाग';
    });
    await rows.filter({hasText:"दूसरा भाग"}).waitFor();
    assert.equal(await rows.count(),2);
    await p.evaluate(()=>{
        history.pushState({},"","/watch?v=another");
        document.querySelector("ytd-watch-flexy").setAttribute("video-id","another");
    });
    await p.view("yt-watch");
    assert.equal(await rows.count(),0);
    await p.evaluate(()=>history.back());
    await p.view(null);
    await p.evaluate(()=>document.querySelector("ytd-watch-flexy").setAttribute("video-id","lesson"));
    await rows.first().waitFor();
    await p.focusMode(false);
    await p.view(null);
    assert.equal(await p.getByLabel("Reply").inputValue(),"CANARY");
    assert.equal(await panel.count(),0);
});

test("YouTube study reads only the current collapsed chapter shelf and never clicks hidden links", async t=>{
    const p = await openLesson(t);
    await p.evaluate(()=>{
        const description = document.querySelector("#description-inline-expander");
        const shelf = document.createElement("ytd-structured-description-content-renderer");
        shelf.id = "structured-description";
        shelf.hidden = true;
        shelf.append(...description.childNodes);
        description.append(shelf);
        description.hidden = false;
        for (const item of shelf.querySelectorAll("ytd-macro-markers-list-item-renderer")) {
            const title = item.querySelector("#title");
            const details = document.createElement("div");
            details.id = "details";
            const a = document.createElement("a");
            a.href = item.querySelector("a").href;
            a.textContent = title.textContent;
            title.remove();
            details.append(a);
            item.append(details);
        }
        document.querySelector("#expand").onclick = e=>{
            shelf.hidden = false;
            e.target.hidden = true;
        };
    });
    await p.focusMode(true);
    await p.view("yt-watch");
    const rows = p.locator(".ay-chapter");
    await rows.first().waitFor();
    assert.equal(await rows.count(),7);
    await p.evaluate(()=>document.addEventListener("click",e=>{
        if (e.target.closest(".ay-chapter")) {
            window.nativeLink = !e.defaultPrevented;
            e.preventDefault();
        }
    },{once:true}));
    await rows.nth(1).click();
    assert.deepEqual(await p.evaluate(()=>[nativeLink,seeks]),[true,[]]);
    await p.locator(".ay-workspace").getByText("Transcript in description").click();
    assert.equal(await p.evaluate(()=>document.activeElement.id),"expand");
    await p.keyboard.press("Enter");
    await p.locator(".ay-workspace").getByRole("button",{name:"Transcript",exact:true}).waitFor();
    await rows.nth(1).click();
    assert.deepEqual(await p.evaluate(()=>seeks),[1]);
    await p.evaluate(()=>document.querySelector("#structured-description").inert = true);
    await rows.first().waitFor({state:"detached"});
    assert.equal(await p.locator(".ay-study-heading").isVisible(),false);
});

// A detached canvas captured by MediaRecorder can produce a header-only WebM
// in headless Chrome. Encode fixed JPEG frames locally with Playwright's FFmpeg.
let silentClip;
async function loadClip(p) {
    if (!silentClip) {
        const cache = path.resolve(chromium.executablePath(),"../../..");
        const bundle = (await fs.readdir(cache)).filter(n=>/^ffmpeg-\d+$/.test(n)).sort().at(-1);
        const encoder = process.env.FFMPEG_PATH || (bundle ? path.join(cache,bundle,
            process.platform === "win32" ? "ffmpeg-win64.exe" : process.platform === "darwin" ? "ffmpeg-mac" : "ffmpeg-linux") : "ffmpeg");
        const images = await p.evaluate(()=>{
            const c = document.createElement("canvas");
            c.width = 640; c.height = 360;
            const ctx = c.getContext("2d");
            return Array.from({length:24},(_,i)=>{
                ctx.fillStyle = "#101927";
                ctx.fillRect(0,0,640,360);
                ctx.lineWidth = 1;
                ctx.strokeStyle = "#30455e";
                ctx.beginPath();
                for (let x=0;x<640;x+=32) { ctx.moveTo(x,0); ctx.lineTo(x,360); }
                for (let y=0;y<360;y+=32) { ctx.moveTo(0,y); ctx.lineTo(640,y); }
                ctx.stroke();
                ctx.strokeStyle = "#8ed5f2";
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.arc(320,180,116,0,Math.PI*2);
                ctx.stroke();
                ctx.strokeStyle = "#ffbd74";
                ctx.beginPath();
                ctx.moveTo(320,180);
                ctx.lineTo(320+116*Math.cos(i*Math.PI/12),180-116*Math.sin(i*Math.PI/12));
                ctx.stroke();
                return c.toDataURL("image/jpeg",0.8).split(",")[1];
            });
        });
        const frames = images.map(s=>Buffer.from(s,"base64"));
        const dir = await fs.mkdtemp(path.join(require("node:os").tmpdir(),"asterick-clip-"));
        const file = path.join(dir,"lesson.webm");
        try {
            require("node:child_process").execFileSync(encoder,["-loglevel","error","-f","image2pipe","-r","12",
                "-vcodec","mjpeg","-i","pipe:0","-an","-c:v","libvpx-vp9","-pix_fmt","yuv420p",
                "-deadline","realtime","-cpu-used","8",file],
                {windowsHide:true,input:Buffer.concat(Array(8).fill(frames).flat())});
            silentClip = await fs.readFile(file,"base64");
        } finally {
            await fs.rm(file,{force:true});
            await fs.rmdir(dir);
        }
    }
    await p.evaluate(async data=>{
        const v = window.original = document.querySelector("video");
        v.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:"video/webm"}));
        v.muted = true;
        v.volume = 0.42;
        v.addTextTrack("captions","English","en").mode = "showing";
        await v.play();
    },silentClip);
    await p.waitForFunction(()=>original.duration >= 15 && Number.isFinite(original.duration));
}

test("YouTube real silent playback survives enable, disable and paused navigation", async t => {
    const p = await open(t,yt+"/watch?v=1",youtube(watch));
    await loadClip(p);
    await p.evaluate(()=>{original.playbackRate = 0.75;});
    const state = () => p.evaluate(()=>{
        const v = document.querySelector("video");
        return [v === window.original,v.currentSrc,v.paused,v.playbackRate,v.muted,v.textTracks[0].mode,!!document.fullscreenElement];
    });
    const before = await state();
    for (const on of [true,false]) {
        const time = await p.locator("video").evaluate(v=>v.currentTime);
        await p.focusMode(on);
        await p.view(on ? "yt-watch" : null);
        await p.waitForFunction(time=>document.querySelector("video").currentTime > time + 0.06,time);
        assert.deepEqual(await state(),before);
    }
    const paused = await p.evaluate(()=>{ original.pause(); return original.currentTime; });
    await p.focusMode(true);
    await p.evaluate(()=>original.requestFullscreen());
    await p.view(null);
    assert.ok(await p.evaluate(()=>document.fullscreenElement===original));
    await p.evaluate(()=>document.exitFullscreen());
    await p.view("yt-watch");
    await p.evaluate(()=>history.pushState({},"","/results"));
    await p.focusMode(false);
    await p.waitForTimeout(180);
    await p.view(null);
    assert.equal(await p.evaluate(()=>original.currentTime),paused);
    assert.equal((await state())[2],true);
});

for (const rate of [1,1.5]) test("YouTube study playback at "+rate+"x", async t=>{
    const p = await openLesson(t);
    await p.locator("#expand").click();
    await loadClip(p);
    const state = ()=>p.evaluate(()=>{
        const v = document.querySelector("video");
        return [v===original,v.currentSrc,v.duration,v.paused,v.muted,v.volume,v.playbackRate,v.textTracks[0].mode];
    });
    await p.evaluate(rate=>{
        original.playbackRate = rate;
        window.events = [];
        for (const type of ["loadstart","emptied","play","pause","seeking","waiting"])
            original.addEventListener(type,()=>events.push(type));
        window.start = [performance.now(),original.currentTime];
    },rate);
    const initial = await state();
    const geometry = await p.locator("video").boundingBox();
    await p.focusMode(true);
    await p.view("yt-watch");
    assert.deepEqual(await p.locator("video").boundingBox(),geometry);
    const list = p.locator(".ay-chapters");
    const rows = p.locator(".ay-chapter");
    await rows.last().focus();
    await p.waitForFunction(()=>original.currentTime>1.25);
    assert.ok(await rows.last().evaluate(el=>el===document.activeElement));
    await p.locator(".ay-follow").click();
    assert.ok(await p.evaluate(()=>document.activeElement.matches(".ay-chapter[aria-current=true]")));
    await p.locator(".ay-collapse").click();
    await p.setViewportSize({width:768,height:850});
    await p.locator("#primary .ay-collapse").waitFor();
    assert.ok(await list.isHidden());
    await p.locator(".ay-collapse").click();
    await list.waitFor();
    await p.setViewportSize({width:1366,height:768});
    await p.locator("#secondary .ay-chapters").waitFor();
    assert.deepEqual(await state(),initial);
    await p.focusMode(false);
    await p.view(null);
    const {drift,events,ms} = await p.evaluate(async()=>{
        const [clock,position] = start;
        await new Promise(resolve=>setTimeout(resolve,Math.max(0,5000-(performance.now()-clock))));
        const ms = performance.now()-clock;
        return {ms,events,drift:Math.abs(original.currentTime-position-ms*original.playbackRate/1000)};
    });
    t.diagnostic(JSON.stringify({rate,ms,drift,events}));
    assert.deepEqual(events,[]);
    assert.ok(drift <= 0.35);
    assert.deepEqual(await state(),initial);
    const paused = await p.evaluate(()=>{original.pause();return original.currentTime;});
    await p.focusMode(true);
    await p.view("yt-watch");
    await p.locator(".ay-collapse").click();
    await p.locator(".ay-collapse").click();
    assert.ok(await p.evaluate(t=>original.paused && Math.abs(original.currentTime-t)<=0.10,paused));
    await rows.nth(2).click();
    await p.waitForFunction(()=>original.currentTime===2 && !original.seeking);
    await p.locator('.ay-chapter[aria-current=true]').filter({hasText:"Radius and angle"}).waitFor();
    assert.deepEqual(await p.evaluate(()=>seeks),[2]);
    assert.ok(await p.evaluate(()=>original.paused));
});

test("YouTube study panel across viewport sizes", async t=>{
    const p = await openLesson(t);
    await loadClip(p);
    await p.evaluate(()=>{original.pause();original.currentTime=3;});
    await p.locator("#expand").click();
    const qa = process.env.YT_QA;
    if (qa) await fs.mkdir(path.join(qa,"screens"),{recursive:true});
    for (const [width,height] of [[1440,900],[1366,768],[1024,768],[768,1024],[390,844],[320,720],[1920,1080]]) {
        const capture = async label=>{
            if (qa) await p.screenshot({path:path.join(qa,"screens","watch-fixture-"+width+"-"+label+".png"),fullPage:true});
        };
        await p.setViewportSize({width,height});
        await p.evaluate(()=>scrollTo(0,0));
        const native = await p.locator("video").boundingBox();
        await capture("native");
        await p.focusMode(true);
        await p.view("yt-watch");
        await p.locator(".ay-chapter[aria-current=true]").waitFor();
        assert.deepEqual(await p.locator("video").boundingBox(),native);
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await capture("enabled");
        if (qa && width===1440) {
            await p.addScriptTag({path:require.resolve("axe-core/axe.min.js")});
            const issues = await p.evaluate(async()=>(await axe.run(".ay-workspace")).violations
                .map(v=>[v.id,v.impact,v.nodes[0].failureSummary]));
            t.diagnostic(JSON.stringify({issues}));
            assert.equal(issues.filter(([,impact])=>["serious","critical"].includes(impact)).length,0);
        }
        await p.locator(".ay-collapse").click();
        await p.evaluate(()=>scrollTo(0,0));
        await capture("collapsed");
        await p.focusMode(false);
        await p.view(null);
        assert.equal(await p.locator(".ay-workspace").count(),0);
        await capture("restored");
    }
});

const railUrl = "https://www.irctc.co.in/nget/";
test("IRCTC nested station controls and floating date label", async t => {
    const p = await open(t,railUrl+"train-search",`
        <app-jp-input><form>
        <span><p-autocomplete id=origin formcontrolname=origin><input name=origin></p-autocomplete><label>From</label></span>
        <span><p-autocomplete id=destination><input></p-autocomplete><label>To</label></span>
        <span><p-calendar id=jDate><input></p-calendar><label>Date</label></span>
        <button type=submit>Search</button></form></app-jp-input>`);
    await p.focusMode(true);
    await p.view("rail-search");
    await p.locator("#destination").evaluate(n=>n.removeAttribute("id"));
    await p.view(null);
    assert.equal((await p.send("ASTERICK_RUN_PAGE_SCAN")).report.components.length,0);
});
const form = `<main><h1>Find trains</h1><form>
    <fieldset><legend>Stations</legend>
    <label>From<input name=origin role=combobox aria-controls=choices></label>
    <button type=button id=swap>Swap</button><label>To<input name=destination role=combobox aria-controls=choices></label></fieldset>
    <fieldset><legend>Journey</legend><label>Date<input name=journeyDate aria-controls=calendar></label>
    <label>Class<select><option>SL</option><option>2A</option></select></label>
    <label>Quota<select><option>General</option><option>Priority</option></select></label></fieldset>
    <label><input type=checkbox>Accessible berth</label><p role=alert></p><button type=submit>Search</button>
    </form></main><div id=choices role=listbox hidden><div role=option>North A</div><div role=option>North B</div></div>
    <div id=calendar hidden><button>16 March</button></div>
    <script>
    const [from,to,date] = document.querySelectorAll("input");
    window.submits = 0;
    document.querySelector("form").onsubmit = e => {
        e.preventDefault(); submits++;
        document.querySelector("[role=alert]").textContent="Choose a later date";
    };
    for(const field of [from,to]) field.onkeydown = e => {
        if(e.key==="ArrowDown") choices.hidden=false;
        if(e.key==="Enter"){e.preventDefault();field.value=choices.children[field===from?0:1].textContent;choices.hidden=true;}
    };
    swap.onclick = () => [to.value,from.value]=[from.value,to.value];
    date.onclick = () => calendar.hidden=false;
    calendar.onclick = () => {date.value="16/03";calendar.hidden=true;};
    </script>`;
const train = i => `<app-train-avl-enq><div class=train-heading>Coastal Express 10${i}</div>
    <div class=journey><time>North A · 16 Mar 22:0${i}</time><span>Overnight</span><time>North B · 17 Mar 06:0${i}</time></div>
    <div class=availability>2A · ₹${i}00 · 16 Mar <span role=status>${i===1?"RAC":"Loading"}</span></div>
    <button disabled>Book ${i}</button></app-train-avl-enq>`;
const trains = '<style>app-train-list,app-train-avl-enq{display:block}</style><main><h1>North A to North B</h1><app-train-list>'+train(1)+train(2)+'</app-train-list></main>';
for (const width of [1440,390]) {
    test("IRCTC form preserves native events and excludes login " + width, async t => {
        const p = await open(t,railUrl+"train-search",form,width);
        await p.capture("rail-search-native");
        await p.focusMode(true);
        await p.view("rail-search");
        await p.capture("rail-search-on");
        await checkWidths(p);
        const stations = p.getByRole("combobox").and(p.locator("input"));
        for (const field of await stations.all()) {
            await field.press("ArrowDown");
            await field.press("Enter");
        }
        await p.locator("#swap").click();
        assert.equal(await stations.first().inputValue(),"North B");
        await p.locator("form select").first().selectOption("2A");
        await p.locator("form select").last().selectOption("Priority");
        await p.getByLabel("Date").click();
        await p.focusMode(false);
        await p.getByText("16 March").click();
        await p.capture("rail-search-restored");
        await p.focusMode(true);
        await p.getByText("Search",{exact:true}).click();
        assert.equal(await p.evaluate(()=>submits),1);
        assert.deepEqual(await p.locator("form select").evaluateAll(nodes=>nodes.map(n=>n.value)),["2A","Priority"]);
        assert.equal(await p.getByRole("alert").textContent(),"Choose a later date");
        await p.evaluate(()=>{
            const modal = document.createElement("dialog");
            modal.innerHTML="<h1>CANARY</h1><input type=password value=CANARY>";
            document.body.append(modal);
            modal.showModal();
        });
        await p.view(null);
        for (const type of ["ASTERICK_GET_PAGE_SCAN","ASTERICK_RUN_PAGE_SCAN"]) {
            const {report} = await p.send(type);
            assert.deepEqual(report.components,[]);
            assert.doesNotMatch(JSON.stringify(report),/CANARY|North B/);
        }
        assert.equal(await p.evaluate(()=>document.activeElement.type),"password");
        await p.keyboard.press("Escape");
        await p.view("rail-search");
        assert.equal(await p.getByLabel("Date").inputValue(),"16/03");
        await p.evaluate(()=>history.pushState({},"","/nget/booking/passenger-input"));
        await p.view(null);
    });
    test("IRCTC overnight records stay together " + width, async t => {
        const p = await open(t,railUrl+"booking/train-list",trains,width);
        await p.capture("rail-list-native");
        await p.focusMode(true);
        await p.view("rail-list");
        await p.capture("rail-list-on");
        await checkWidths(p);
        await p.evaluate(()=>{
            const list = document.querySelector("app-train-list");
            const row = list.lastElementChild;
            window.action = row.querySelector("button");
            row.querySelector("[role=status]").textContent = "WL 5";
            list.prepend(row);
        });
        await p.focusMode(false);
        await p.capture("rail-list-restored");
        const first = p.locator("app-train-avl-enq").first();
        assert.match(await first.textContent(),/102.*22:02.*17 Mar 06:02.*2A · ₹200 · 16 Mar WL 5.*Book 2/s);
        assert.ok(await first.evaluate(el=>el.querySelector("button")===action && action.disabled));
        assert.equal(await p.locator("app-train-list button").count(),2);
        await p.focusMode(true);
        await first.evaluate(el=>{
            el.querySelector("time").textContent = "North A · 17 Mar 22:02";
            el.querySelector("[role=status]").textContent = "Cancelled";
            el.nextElementSibling.hidden = true;
        });
        await p.view(null);
        await first.evaluate(el=>el.nextElementSibling.hidden = false);
        await p.view("rail-list");
        assert.match(await first.textContent(),/17 Mar 22:02.*Cancelled.*Book 2/s);
        await first.locator(".train-heading").evaluate(el=>el.remove());
        await p.view(null);
        await p.evaluate(()=>document.querySelector("app-train-list").innerHTML="<p role=alert>No service</p>");
        assert.ok(await p.getByRole("alert").isVisible());
    });
}

test("popup recovery before installation, repeat injection, widget and saved settings", async t => {
    const p = early;
    await p.bringToFront();
    const popup = async () => {
        const ready = context.waitForEvent("page");
        await worker.evaluate(() => chrome.tabs.create({active:false,url:chrome.runtime.getURL("popup/popup.html")}));
        const page = await ready;
        await page.waitForSelector("#focusToggle",{state:"attached",timeout:4000});
        await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("Connected"),null,{timeout:5000});
        return page;
    };
    const toolbar = await popup();
    t.after(async()=>{await p.close();await toolbar.close();await worker.evaluate(()=>chrome.storage.local.clear());});
    assert.equal(await p.locator("#asterick-host").count(),1);
    await toolbar.locator("#focusToggle").evaluate(el=>el.click());
    await p.waitForSelector("[data-asterick-view=wiki]",{timeout:4500});
    await worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
        const [files] = chrome.runtime.getManifest().content_scripts;
        for (let i=0; i<2; i++) await chrome.scripting.executeScript({target:{tabId:tab.id},files:files.js});
    });
    assert.equal(await p.locator("#asterick-host").count(),1);
    const widget = p.getByRole("button",{name:"Asterick settings"});
    await widget.click();
    await p.getByLabel("Calm Focus",{exact:true}).uncheck();
    await p.keyboard.press("Escape");
    assert.equal(await widget.getAttribute("aria-expanded"),"false");
    await p.reload();
    await p.locator("#asterick-host").waitFor({state:"attached"});
    await widget.click();
    await p.getByLabel("Calm Focus",{exact:true}).check();
    await p.keyboard.press("Escape");
    const next = await open(t,"https://hi.wikipedia.org/wiki/Second",wiki);
    await next.view("wiki");
    await next.send("FONT_SIZE",125);
    const size = await next.locator("p").first().evaluate(el=>el.style.fontSize);
    assert.ok(size);
    await next.focusMode(false);
    assert.equal(await next.locator("p").first().evaluate(el=>el.style.fontSize),size);
    await next.send("MASTER",false);
    assert.equal(await next.locator("p").first().evaluate(el=>el.style.fontSize),"");
});
test("repeated toggles, history, forced colors and actual 200% browser zoom", async t => {
    const p = await open(t,"https://en.wikipedia.org/wiki/Train",wiki);
    await p.emulateMedia({forcedColors:"active",reducedMotion:"reduce",colorScheme:"dark"});
    for (let i=0;i<10;i++) {
        await p.focusMode(true);
        await p.evaluate(i=>history.pushState({},"","/wiki/Train"+i),i);
        await p.view("wiki");
        assert.equal(await p.locator("[data-asterick-owned=contents]").count(),1);
        await p.focusMode(false);
    }
    await p.waitForTimeout(150);
    assert.equal(await p.locator("[data-asterick-view],[data-asterick-owned=contents],[data-asterick-current]").count(),0);
    await p.focusMode(true);
    await worker.evaluate(async()=>{
        const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
        await chrome.tabs.setZoom(tab.id,2);
    });
    await p.waitForFunction(()=>innerWidth===720);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await worker.evaluate(async()=>chrome.tabs.setZoom((await chrome.tabs.query({active:true}))[0].id,1));
});

test("reading anchor and selection survive independent spacing and a toggle", async t=>{
    const p = await open(t,"https://en.wikipedia.org/wiki/Context",wiki.replace("</main>", "<div style='height:2000px'></div></main>"));
    await p.focusMode(true);
    await p.send("LINE_SPACING",1.85);
    await p.evaluate(()=>{
        const para = document.querySelector("#Routes + p");
        para.scrollIntoView();
        const selection = getSelection();
        selection.setBaseAndExtent(para.firstChild,0,para.firstChild,9);
        window.line = document.caretRangeFromPoint(innerWidth/2,160);
        window.startY = line.getBoundingClientRect().top;
    });
    await p.focusMode(false);
    const [drift,selected,spacing] = await p.evaluate(()=>[
        Math.abs(line.getBoundingClientRect().top-startY), getSelection().toString(),
        document.querySelector("#Routes + p").style.lineHeight
    ]);
    assert.ok(drift < 4, "anchor moved " + drift);
    assert.equal(selected,"A railway");
    assert.equal(spacing,"1.85");
});
