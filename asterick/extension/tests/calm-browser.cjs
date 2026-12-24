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
    assert.ok(await p.locator("html.asterick-calm-mode").count());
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
            assert.equal(await p.getByRole("link",{name:"Route 48",exact:true}).getAttribute("href"),"/watch?v=48");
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

test("YouTube real silent playback survives enable, disable and paused navigation", async t => {
    const p = await open(t,yt+"/watch?v=1",youtube(watch));
    await p.evaluate(async () => {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        const recorder = new MediaRecorder(canvas.captureStream(20), {mimeType:"video/webm"});
        const chunks = [];
        recorder.ondataavailable = e => chunks.push(e.data);
        const stopped = new Promise(resolve => recorder.onstop = resolve);
        recorder.start();
        for (let i=0; i<40; i++) {
            ctx.fillStyle = i%2 ? "#123" : "#345";
            ctx.fillRect(0,0,300,150);
            await new Promise(resolve => setTimeout(resolve,50));
        }
        recorder.stop();
        await stopped;
        const v = window.original = document.querySelector("video");
        v.src = URL.createObjectURL(new Blob(chunks,{type:"video/webm"}));
        v.muted = true;
        v.playbackRate = 0.75;
        v.addTextTrack("captions","English","en").mode = "showing";
        await v.play();
    });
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
