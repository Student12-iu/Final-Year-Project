/* YouTube Calm Focus. One route, one reversible view in the isolated world. */
(() => {
    "use strict";
    if (top !== window || window.AsterickSites ||
        !/(^|\.)(youtube\.com|youtube-nocookie\.com|youtubekids\.com)$/.test(location.hostname)) return;
    const desktop = /^(www\.)?youtube\.com$/.test(location.hostname);
    const all = (root, selector) => Array.from(root.querySelectorAll(selector));
    const own = "[data-asterick-owned]";
    const ignore = own+",#asterick-host,#movie_player,ytd-player,video,ytd-video-preview,ytd-live-chat-frame,yt-live-chat-app,[contenteditable],textarea,ytd-comments,ytd-notification-renderer";
    const visible = el => !!el && !el.closest("[hidden],[inert],[aria-hidden=true],"+own) &&
        el.getClientRects().length && getComputedStyle(el).visibility !== "hidden";
    function single(root, selector) {
        const found = all(root, selector).filter(visible);
        return found.length === 1 ? found[0] : null;
    }
    function mark(node, key, value) {
        const name = "data-asterick-" + key;
        const old = node.getAttribute(name);
        node.setAttribute(name,value);
        return () => {
            if (node.getAttribute(name) !== value) return;
            if (old == null) node.removeAttribute(name);
            else node.setAttribute(name,old);
        };
    }
    function element(tag, cls, text) {
        const el = document.createElement(tag);
        if (cls) el.className = "ay-" + cls;
        if (text) el.textContent = text;
        return el;
    }
    function owned(tag, name) {
        const el = element(tag,name);
        el.dataset.asterickOwned = name;
        return el;
    }
    function button(name, click, cls = "button") {
        const el = element("button",cls,name);
        el.type = "button";
        el.onclick = click;
        return el;
    }
    function label(el) {
        if (!el || el.closest(ignore) || el.querySelector("input,textarea,[contenteditable]")) return "";
        return el.textContent.trim().replace(/\s+/g," ").slice(0,500);
    }
    function focus(el) {
        if (!el?.isConnected) return;
        const added = !el.hasAttribute("tabindex") && el.tabIndex < 0;
        if (added) el.tabIndex = -1;
        el.focus({preventScroll:true});
        if (added) el.removeAttribute("tabindex");
    }
    function jump(el) {
        focus(el);
        el.scrollIntoView({block:"center",behavior:"instant"});
    }

    const kinds = new Map([
        ["/","home"],["/results","search"],["/watch","watch"],["/playlist","playlist"],
        ["/feed/history","history"],["/feed/playlists","library"],["/feed/library","library"],
        ["/feed/you","library"],["/feed/subscriptions","subscriptions"],
        ["/feed/explore","explore"],["/gaming","explore"],["/learning","explore"],
        ["/feed/trending","explore"],["/feed/news","explore"]
    ]);
    const names = {home:"Explore",explore:"Explore",search:"Search",watch:"Watch",history:"Watch history",
        playlist:"Playlist",library:"Playlists",subscriptions:"Subscriptions",channel:"Channel",shorts:"Shorts",post:"Post"};
    const cards = "ytd-video-renderer,ytd-rich-item-renderer,ytd-grid-video-renderer,yt-lockup-view-model,ytd-playlist-renderer,ytd-grid-playlist-renderer,ytd-playlist-video-renderer,ytd-channel-renderer,ytd-reel-item-renderer,yt-shorts-lockup-view-model,ytd-movie-renderer";
    const excluded = "ytd-ad-slot-renderer,ytd-promoted-video-renderer,ytd-display-ad-renderer,[data-ad],[data-sponsored],ytd-player,ytd-live-chat-frame,[contenteditable],[hidden],[inert],[aria-hidden=true],"+own;
    let current, controller, observer, timer, frame, notify, turnOff, reason = "";
    let selections = new WeakMap();
    function detect() {
        const path = location.pathname;
        let kind = kinds.get(path);
        if (/^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)(\/|$)/.test(path)) kind = "channel";
        if (/^\/shorts\/[\w-]+/.test(path)) kind = "shorts";
        if (/^\/post\/[\w-]+/.test(path)) kind = "post";
        reason = "Original layout kept on this page";
        if (!kind || !desktop) return;
        reason = "Native player or dialog active";
        if (document.fullscreenElement || document.pictureInPictureElement ||
            document.querySelector("dialog[open],ytd-miniplayer[active],ytd-app[is-miniplayer-active],ytd-consent-bump-v2-lightbox") ||
            visible(document.querySelector("ytd-enforcement-message-view-model, ytd-player-error-message-renderer"))) return;
        reason = "Waiting for a supported YouTube layout";
        const app = single(document,"ytd-app");
        const root = app && single(app,"ytd-browse,ytd-search,ytd-watch-flexy,ytd-shorts,ytd-post-page-renderer");
        if (!root || !(root.closest("ytd-page-manager,main,[role=main]") || root.querySelector("#primary,main,[role=main]"))) return;
        const tag = {search:"ytd-search",watch:"ytd-watch-flexy",shorts:"ytd-shorts",post:"ytd-browse,ytd-post-page-renderer"}[kind] || "ytd-browse";
        if (!root.matches(tag)) return;
        const params = new URLSearchParams(location.search);
        if (kind === "watch") {
            const video = root.querySelector("#movie_player video,ytd-player video");
            if (!video || !root.querySelector("ytd-watch-metadata h1,#info h1") ||
                (root.hasAttribute("video-id") && root.getAttribute("video-id") !== params.get("v"))) return;
            if (root.matches("[theater],[miniplayer],[fullscreen],[is-casting]") || video.remote?.state === "connected") {
                reason = "Native player mode active";
                return;
            }
            return {root,kind,video};
        }
        if (kind === "shorts") return root.querySelector("ytd-reel-video-renderer[is-active] video") && {root,kind};
        if (kind === "home" && root.matches("[page-subtype]:not([page-subtype=home])")) return;
        if (kind === "channel" && !root.querySelector("yt-page-header-renderer,ytd-c4-tabbed-header-renderer,ytd-channel-header-renderer")) return;
        if (kind === "playlist" && (!params.has("list") || !root.querySelector("ytd-playlist-video-list-renderer"))) return;
        if (kind === "history" && !root.matches("[page-subtype=history]") && !root.querySelector("ytd-item-section-renderer h2")) return;
        if (kind === "post") return root.querySelector("ytd-backstage-post-renderer,ytd-post-renderer") && {root,kind};
        const list = root.querySelectorAll(cards);
        if (!list.length) {
            const prompt = kind === "home" && root.matches("[page-subtype=home]") &&
                visible(root.querySelector("ytd-rich-grid-renderer ytd-feed-nudge-renderer h2 #title")) &&
                visible(app.querySelector("ytd-masthead input:not([type=hidden],[type=file])"));
            if (!prompt && !(kind === "channel" && root.querySelector("ytd-backstage-post-renderer"))) {
                reason = "No loaded items · original layout kept";
                return;
            }
        }
        return {root,kind,list};
    }

    function dispose() {
        const old = current;
        current = null;
        if (!old) return;
        const active = old.shell.contains(document.activeElement);
        old.abort.abort();
        old.clearOptions?.();
        old.shell.remove();
        old.undo();
        old.gate();
        if (active) focus(old.selected?.link?.isConnected ? old.selected.link : old.root.querySelector("h1, a[href], button") || old.root);
    }
    function reconcile() {
        frame = timer = 0;
        if (!controller) return;
        try {
            const data = detect();
            if (!data || current?.root !== data.root || current.kind !== data.kind ||
                current.video !== data.video || !current.shell.isConnected) dispose();
            if (data) {
                const {root,kind} = data;
                const type = "yt-"+kind;
                if (!current) {
                    const shell = owned("section","workspace");
                    shell.setAttribute("aria-label","Calm Focus · "+names[kind]);
                    current = {root,kind,type,video:data.video,shell,abort:new AbortController(),
                        options:videoOptions(),undo:mark(root,"view",type),gate:mark(document.documentElement,"calm",type)};
                    const target = kind === "watch" && root.querySelector("#secondary-inner,#secondary");
                    if (target) target.prepend(shell);
                    else if (kind === "watch") root.querySelector("ytd-watch-metadata,#info").after(shell);
                    else if (kind !== "shorts") root.prepend(shell);
                    else root.before(shell);
                }
                reason = "";
                current.clearOptions = current.options(current);
                if (kind === "watch") study(current);
                else if (data.list?.length) browse(current,data.list);
                else minimal(current);
            }
        } catch {
            dispose();
            reason = "Layout unavailable · original page kept";
        }
        notify();
    }
    function queue() {
        if (!controller || timer || frame) return;
        timer = setTimeout(() => {
            timer = 0;
            frame = requestAnimationFrame(reconcile);
        },60);
    }
    function invalidate() {
        dispose();
        reason = "Checking the current YouTube page";
        notify();
        queue();
    }
    function changed(records) {
        for (const record of records) {
            const el = record.target.nodeType === 1 ? record.target : record.target.parentElement;
            if (!el || el.closest(ignore)) continue;
            if (record.type === "characterData" && !el.closest("h2,h3,#video-title,#metadata-line,yt-formatted-string")) continue;
            if (record.type === "childList" && [...record.addedNodes,...record.removedNodes].every(n=>n.matches?.(own+",#asterick-host"))) continue;
            queue();
            return;
        }
    }
    window.AsterickSites = {
        site:"YouTube",
        get type() { return current?.type || ""; },
        get reason() { return reason; },
        setEnabled(enabled, callback, off) {
            if (enabled === !!controller) return;
            if (!enabled) {
                controller.abort();
                controller = null;
                observer?.disconnect();
                clearTimeout(timer);
                cancelAnimationFrame(frame);
                timer = frame = 0;
                selections = new WeakMap();
                dispose();
                reason = "";
                return;
            }
            controller = new AbortController();
            const options = {signal:controller.signal,capture:true};
            notify = callback;
            turnOff = off;
            if (!desktop) { reason = "Original layout kept in this YouTube app"; return; }
            for (const event of ["pageshow","popstate","hashchange","fullscreenchange","yt-navigate-finish",
                "enterpictureinpicture","leavepictureinpicture","asterick:page-scan-complete"]) window.addEventListener(event,queue,options);
            window.addEventListener("pagehide",invalidate,options);
            window.navigation?.addEventListener("currententrychange",invalidate,options);
            window.addEventListener("load", e=>{
                if (e.target.matches?.("img") && e.target.closest(cards)) queue();
            },options);
            observer = new MutationObserver(changed);
            observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,
                attributeFilter:["hidden","inert","aria-hidden","href","page-subtype","video-id","theater","fullscreen",
                    "miniplayer","active","is-active","is-shorts","open","is-casting","aria-valuenow","selected"]});
            reconcile();
        }
    };
    function videoOptions() {
        function candidate(root, selector) {
            const matches = all(root, selector).filter(node => buttons.has(node) || visible(node));
            return matches.length === 1 ? matches[0] : null;
        }
        const buttons = new Map();
        function release(node) {
            const entry = buttons.get(node);
            entry.undo?.();
            if (document.activeElement === entry.button) {
                node.querySelector("a[href]")?.focus({preventScroll:true});
            }
            entry.button.remove();
            buttons.delete(node);
        }
        return ({root,type}) => {
            let shelf, label;
            if (type === "yt-home") {
                shelf = candidate(root, 'ytd-rich-shelf-renderer[is-shorts]:has(a[href^="/shorts/"])');
                label = "Shorts shelf";
            } else if (type === "yt-watch") {
                shelf = candidate(root, '#related ytd-watch-next-secondary-results-renderer:has(ytd-compact-video-renderer)');
                label = "recommendations";
            }
            if (shelf?.querySelector("video[autoplay],ytd-playlist-panel-renderer,ytd-live-chat-frame,ytd-engagement-panel-section-list-renderer,[role=dialog],ytd-ad-slot-renderer")) shelf = null;
            for (const [node,{button}] of buttons) {
                if (node !== shelf || button.nextElementSibling !== node) release(node);
            }
            if (shelf && !buttons.has(shelf)) {
                const button = owned("button","media-choice");
                button.type = "button";
                const entry = {button};
                function describe() {
                    button.textContent = (entry.undo ? "Show " : "Hide ") + label;
                    button.setAttribute("aria-expanded", String(!entry.undo));
                }
                button.onclick = () => {
                    if (entry.undo) {
                        entry.undo();
                        entry.undo = null;
                    } else {
                        button.focus({preventScroll:true});
                        entry.undo = mark(shelf,"fold","media");
                    }
                    describe();
                };
                describe();
                shelf.before(button);
                buttons.set(shelf, entry);
            }
            return () => { for (const node of buttons.keys()) release(node); };
        };
    }

    function header(view) {
        const bar = element("div","bar");
        view.path = element("h2","path",names[view.kind]);
        const original = button("Original layout",e=>{
            if (e.isTrusted && view === current) turnOff();
        },"off");
        original.title = "Turn off Calm Focus on all tabs";
        bar.append(view.path,original);
        return bar;
    }
    function minimal(view) {
        if (view.mode === "native") return;
        view.mode = "native";
        view.items = [];
        view.selected = null;
        view.shell.replaceChildren(header(view));
    }

    // Only allow consumer destinations. Keep the full native URL, including
    // playlist position, clip, and start parameters, for the current view.
    function destination(link) {
        if (!link) return;
        let url;
        try { url = new URL(link.href); } catch { return; }
        if (url.origin !== location.origin || url.protocol !== "https:" || url.username || url.password) return;
        const path = url.pathname;
        if (path === "/watch" && /^[\w-]+$/.test(url.searchParams.get("v") || "")) return "Video";
        if (path === "/playlist" && /^[\w-]+$/.test(url.searchParams.get("list") || "")) return "Playlist";
        if (/^\/shorts\/[\w-]+/.test(path)) return "Short";
        if (/^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)\/?$/.test(path)) return "Channel";
        if (/^\/(live|clip)\/[\w-]+/.test(path)) return "Video";
    }
    function readCard(node,kind) {
        if (node.closest(excluded) || node.parentElement.closest(cards) ||
            node.querySelector("ytd-ad-slot-renderer,ytd-promoted-sparkles-web-renderer,ytd-badge-supported-renderer[is-ad]")) return;
        const link = node.querySelector("a#video-title[href],h3 a[href],a.yt-lockup-metadata-view-model__title[href],a#playlist-title[href],a#main-link[href],a[href^='/shorts/']");
        const type = destination(link);
        if (!type || link.closest(excluded)) return;
        const title = label(link.querySelector("#channel-title,#video-title") || link) || link.getAttribute("title")?.trim();
        if (!title) return;
        const by = label(node.querySelector("ytd-channel-name,#channel-name,.yt-content-metadata-view-model__metadata-row"));
        const meta = label(node.querySelector("#metadata-line,#video-count,.yt-content-metadata-view-model__metadata-row + .yt-content-metadata-view-model__metadata-row"));
        const badge = label(node.querySelector("ytd-badge-supported-renderer,yt-badge-shape,#privacy-stats"));
        const image = node.querySelector("img");
        const duration = label(node.querySelector("ytd-thumbnail-overlay-time-status-renderer,.yt-badge-shape__text"));
        const group = node.closest("ytd-shelf-renderer,ytd-item-section-renderer,ytd-rich-shelf-renderer");
        const section = group && label(group.querySelector(":scope > h2,:scope > #header #title,:scope > #header h2,:scope > ytd-item-section-header-renderer #title"));
        const progress = node.querySelector("ytd-thumbnail-overlay-resume-playback-renderer #progress,#progress[role=progressbar]");
        const percent = progress?.style.width || (progress?.hasAttribute("aria-valuenow") ? progress.getAttribute("aria-valuenow")+"%" : "");
        const position = label(node.querySelector("#index"));
        const scope = kind === "subscriptions" ? by : section || (kind !== "history" ? type : "");
        return {node,link,title,type,by,meta,badge,image,duration,scope,position,href:link.href,
            progress:/^(\d{1,2}(\.\d+)?|100)%$/.test(percent) ? percent : "",
            src:image?.complete && image.naturalWidth > 2 ? image.currentSrc : ""};
    }
    function artwork(item,large) {
        const box = element("div","art");
        if (item.src) {
            // Draw only pixels already loaded by the native thumbnail. Never
            // request another URL or read canvas data back from the page.
            const canvas = element("canvas");
            canvas.width = Math.min(item.image.naturalWidth,large ? 1280 : 320);
            canvas.height = Math.min(960,Math.round(canvas.width*item.image.naturalHeight/item.image.naturalWidth));
            canvas.getContext("2d")?.drawImage(item.image,0,0,canvas.width,canvas.height);
            canvas.setAttribute("aria-hidden","true");
            box.append(canvas);
        } else box.append(element("span","missing",item.type));
        if (item.duration) box.append(element("span","time",item.duration));
        return box;
    }
    function direct(item, text, cls) {
        const a = element("a",cls,text);
        a.href = item.href;
        const verify = e => {
            if (!item.link.isConnected || item.link.href !== a.href || !destination(item.link)) {
                e.preventDefault();
                queue();
            }
        };
        a.onclick = a.onauxclick = verify;
        return a;
    }
    function browse(view,nodes) {
        const items = [];
        for (const node of nodes) {
            const item = readCard(node,view.kind);
            if (item) items.push(item);
        }
        if (!items.length) {
            if (view.kind === "home" && view.root.querySelector("ytd-feed-nudge-renderer")) return minimal(view);
            dispose();
            reason = "No verified results · original layout kept";
            return;
        }
        if (view.mode === "browse" && items.length === view.items.length && items.every((item,i)=>
            Object.keys(item).every(k=>item[k] === view.items[i][k]))) return;
        if (view.mode !== "browse") createBrowser(view);
        view.items = items;
        renderList(view);
    }
    function createBrowser(view) {
        view.mode = "browse";
        const body = element("div","panes");
        const scopeName = {history:"When",library:"Library",playlist:"Playlist",search:"Results",subscriptions:"Creators",channel:"Uploads"}[view.kind] || "Topics";
        view.scope = "";
        view.scopeList = element("nav","scopes");
        view.scopeList.setAttribute("aria-label",scopeName);
        view.scopeList.append(element("h3","heading",scopeName));
        view.filters = element("div","filters");
        view.scopeList.append(view.filters);
        const results = element("section","results");
        const tools = element("div","tools");
        view.count = element("strong","count");
        const search = element("input","find");
        search.type = "search";
        search.placeholder = "Find in loaded items";
        search.setAttribute("aria-label",search.placeholder);
        view.search = search;
        const clear = button("Clear",()=>{ search.value = ""; search.focus(); update(); });
        function update() {
            clear.hidden = !search.value;
            view.page = 0;
            renderList(view);
        }
        clear.hidden = true;
        search.oninput = e=>{if (!e.isComposing) update();};
        search.oncompositionend = update;
        tools.append(search,clear);
        view.rows = element("ol","rows");
        view.rows.setAttribute("aria-label","Loaded items");
        view.pager = element("div","pager");
        results.append(tools,view.count,view.rows,view.pager);
        view.detail = element("section","preview");
        view.detail.setAttribute("aria-label","Preview");
        body.append(view.scopeList,results,view.detail);
        const bar = header(view);
        const feed = button("Browse original feed",()=>{
            const first = view.items[0];
            if (first?.link.isConnected) jump(first.link);
        });
        bar.insertBefore(feed,bar.lastChild);
        view.shell.replaceChildren(bar,body);
        view.page = 0;
        view.status = element("span","sr");
        view.status.setAttribute("role","status");
        view.shell.append(view.status);
    }
    const pageSize = 18;
    function renderList(view, announce = false) {
        const {items,scopeList,rows,kind,filters} = view;
        const remembered = selections.get(view.root);
        const old = view.selected || remembered;
        const scopes = new Map([["",items.length]]);
        for (const item of items) if (item.scope) scopes.set(item.scope,(scopes.get(item.scope)||0)+1);
        if (!scopes.has(view.scope)) view.scope = "";
        const focused = document.activeElement;
        const index = [...rows.querySelectorAll("button")].indexOf(focused);
        const activeScope = [...filters.children].indexOf(focused);
        const allLabel = {history:"All dates",library:"All playlists",playlist:"All items",search:"All results",subscriptions:"All creators"}[kind] || "All videos";
        const fragment = document.createDocumentFragment();
        for (const [name,count] of scopes) {
            if (scopes.size === 2 && name === "Video" && count === items.length) continue;
            const entry = button("",()=>{
                view.scope = name;
                view.page = 0;
                view.selected = null;
                renderList(view,true);
                focus(filters.querySelector('[aria-pressed=true]'));
            },"scope");
            entry.append(element("span","scope-title",name || allLabel),element("small","sub",count+" loaded"));
            entry.setAttribute("aria-pressed",String(view.scope === name));
            fragment.append(entry);
        }
        filters.replaceChildren(fragment);
        if (activeScope >= 0) focus(filters.children[activeScope] || filters.firstElementChild);
        const query = view.search.value.trim().toLocaleLowerCase();
        const matches = items.filter(i=>(!view.scope || i.scope === view.scope) && (!query ||
            (i.title+" "+i.by).toLocaleLowerCase().includes(query)));
        const previous = matches.findIndex(i=>i.node === old?.node && i.href === old?.href);
        if (previous >= 0 && !announce) view.page = Math.floor(previous/pageSize);
        if (view.page*pageSize >= matches.length) view.page = 0;
        const start = view.page * pageSize;
        view.count.textContent = matches.length+" loaded"+(matches.length>pageSize ? " · "+(start+1)+"–"+Math.min(start+pageSize,matches.length) : "");
        const entries = document.createDocumentFragment();
        for (const [n,item] of matches.slice(start,start+pageSize).entries()) {
            const li = element("li","row");
            const pick = button("",()=>select(view,start+n,true),"pick");
            pick.setAttribute("aria-label","Preview "+item.title);
            const info = element("span","info");
            info.append(element("strong","title",item.title),element("span","sub",[item.by,item.badge].filter(Boolean).join(" · ") || item.type));
            pick.append(artwork(item,false),info);
            li.append(pick,direct(item,"↗","visit"));
            li.lastChild.setAttribute("aria-label","Open "+item.title);
            entries.append(li);
        }
        const scroll = rows.scrollTop;
        rows.replaceChildren(entries);
        rows.scrollTop = announce ? 0 : scroll;
        if (index >= 0) focus(rows.children[index]?.firstChild || view.search);
        view.matches = matches;
        view.pager.replaceChildren();
        if (matches.length > pageSize) {
            for (const delta of [-1,1]) {
                const page = button(delta<0 ? "Earlier items" : "More items",()=>{
                    view.page += delta;
                    renderList(view,true);
                    focus(rows.firstChild.firstChild);
                });
                page.disabled = view.page+delta < 0 || (view.page+delta)*pageSize >= matches.length;
                view.pager.append(page);
            }
        }
        if (!matches.length) {
            view.selected = null;
            view.shell.removeAttribute("data-detail");
            view.detail.replaceChildren(element("p","sub","No matching loaded items. Clear the filter or choose another group."));
            view.path.textContent = names[kind];
        } else select(view,previous >= start && previous < start+pageSize ? previous : start,false);
        if (announce) view.status.textContent = view.count.textContent;
    }
    function select(view,index,action) {
        const item = view.matches[index];
        if (!item || current !== view) return;
        if (Math.floor(index/pageSize) !== view.page) {
            view.selected = item;
            view.page = Math.floor(index/pageSize);
            renderList(view);
        }
        view.selected = item;
        if (["home","search","channel","explore"].includes(view.kind))
            selections.set(view.root,{node:item.node,href:item.href});
        const {rows,detail,shell} = view;
        const local = index%pageSize;
        for (const [i,row] of [...rows.children].entries()) row.firstChild.setAttribute("aria-pressed",String(i === local));
        const prevFocus = detail.contains(document.activeElement) ? document.activeElement.className : null;
        view.path.replaceChildren(document.createTextNode(names[view.kind]+"   /   "),
            element("span","accent",view.scope || item.scope || "Loaded items"));
        const back = button("← Back to results",()=>{
            shell.removeAttribute("data-detail");
            jump(rows.children[local].firstChild);
        },"back");
        const title = element("h3","headline",item.title);
        title.dir = "auto";
        detail.replaceChildren(back,artwork(item,true),title);
        const meta = [item.by,item.meta,item.badge].filter(Boolean);
        if (meta.length) detail.append(element("p","meta",meta.join("  ·  ")));
        if (item.progress) {
            const progress = element("progress","progress");
            progress.max = 100;
            progress.value = parseFloat(item.progress);
            progress.setAttribute("aria-label","Watched");
            detail.append(progress,element("span","sub",item.progress+" watched"));
        }
        const actionLabel = item.type === "Playlist" ? "Open playlist" : item.type === "Channel" ? "Open channel" :
            view.kind === "history" ? "Open video" : "Play";
        const actions = element("div","actions");
        actions.append(direct(item,actionLabel,"primary"),
            button("Show in YouTube",()=>{if(item.link.isConnected) jump(item.link);},"source"));
        detail.append(actions);
        if (view.matches.length>1) {
            const nav = element("div","pager");
            for (const delta of [-1,1]) {
                const btn = button(delta<0 ? "‹" : "›",()=>select(view,index+delta,true),delta<0?"previous":"next");
                btn.setAttribute("aria-label",delta<0?"Previous preview":"Next preview");
                btn.disabled = !view.matches[index+delta];
                if (delta>0) nav.append(element("span","sub",(index+1)+" of "+view.matches.length));
                nav.append(btn);
            }
            detail.append(nav);
        }
        if (action) {
            shell.setAttribute("data-detail","");
            view.status.textContent = "Preview · "+item.title;
            if (!prevFocus && getComputedStyle(back).display !== "none") jump(title);
        }
        if (prevFocus) focus([...detail.querySelectorAll("button,a")].find(el=>el.className===prevFocus && !el.disabled) || title);
    }

    function study(view) { minimal(view); }
})();
