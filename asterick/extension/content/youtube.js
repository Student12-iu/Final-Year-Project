/* YouTube Calm Focus. One route, one reversible view in the isolated world. */
(() => {
    "use strict";
    if (top !== window || window.AsterickSites ||
        !/(^|\.)(youtube\.com|youtube-nocookie\.com|youtubekids\.com)$/.test(location.hostname)) return;
    const desktop = /^(www\.)?youtube\.com$/.test(location.hostname);
    const all = (root, selector) => Array.from(root.querySelectorAll(selector));
    const own = "[data-asterick-owned]";
    const ignore = own+",#asterick-host,#movie_player,ytd-player,video,ytd-video-preview,ytd-live-chat-frame,yt-live-chat-app,[contenteditable],textarea,ytd-comments,ytd-notification-renderer";
    const unavailable = "[hidden],[inert]:not([data-asterick-source=folded]),[aria-hidden=true],"+own;
    const visible = el => !!el && !el.closest(unavailable) &&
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
    const excluded = "ytd-ad-slot-renderer,ytd-promoted-video-renderer,ytd-display-ad-renderer,[data-ad],[data-sponsored],ytd-player,ytd-live-chat-frame,[contenteditable],"+unavailable;
    let current, controller, observer, timer, frame, notify, turnOff, reason = "";
    let selections = new WeakMap();
    const outdatedHistory = new WeakSet();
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
        const pages = "ytd-browse,ytd-search,ytd-watch-flexy,ytd-shorts,ytd-post-page-renderer";
        const manager = app && single(app,"ytd-page-manager");
        const root = manager ? single(manager,":scope > :is("+pages+")") : app && single(app,pages);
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
        if (kind === "history") {
            if (root.hasAttribute("page-subtype") ? !root.matches("[page-subtype=history]") :
                !root.querySelector("ytd-item-section-renderer h2,ytd-browse-feed-actions-renderer")) return;
            if (all(root,"ytd-message-renderer,ytd-background-promo-renderer,ytd-sign-in-promo-renderer")
                .some(n=>visible(n) && !n.closest(cards))) {
                reason = "History message · original layout kept";
                return;
            }
        }
        if (kind === "post") return root.querySelector("ytd-backstage-post-renderer,ytd-post-renderer") && {root,kind};
        const list = root.querySelectorAll(cards+",ytm-shorts-lockup-view-model");
        if (!list.length) {
            const prompt = kind === "home" && root.matches("[page-subtype=home]") &&
                visible(root.querySelector("ytd-rich-grid-renderer ytd-feed-nudge-renderer h2 #title")) &&
                visible(app.querySelector("ytd-masthead input:not([type=hidden],[type=file])"));
            if (!prompt && !(kind === "channel" && root.querySelector("ytd-backstage-post-renderer"))) {
                reason = "No loaded items · original layout kept";
                return;
            }
        }
        const topic = kind === "search" && location.hash === "#asterick-topic" &&
            params.get("search_query")?.trim().slice(0,100);
        return topic ? {root,kind:"explore",topic,list} : {root,kind,list};
    }

    function dispose() {
        const old = current;
        current = null;
        if (!old) return;
        const active = old.shell.contains(document.activeElement);
        old.abort.abort();
        old.stopLoading?.();
        old.topicResize?.disconnect();
        clearThumbnails(old);
        old.releaseSource?.();
        old.progressObserver?.disconnect();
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
                current.video !== data.video || current.topic !== data.topic || !current.shell.isConnected) dispose();
            if (data) {
                const {root,kind} = data;
                const type = "yt-"+kind;
                if (!current) {
                    const shell = owned("section","workspace");
                    shell.setAttribute("aria-label","Calm Focus · "+names[kind]);
                    current = {root,kind,type,topic:data.topic,video:data.video,shell,abort:new AbortController(),
                        options:videoOptions(),undo:mark(root,"view",type),gate:mark(document.documentElement,"calm",type)};
                    const channelHeader = kind === "channel" && root.querySelector(":scope > #header");
                    if (channelHeader) channelHeader.after(shell);
                    else if (kind === "shorts") root.before(shell);
                    else if (kind !== "watch") root.prepend(shell);
                }
                reason = "";
                current.clearOptions = current.options(current);
                if (kind === "watch") study(current);
                else if (data.list?.length) {
                    browse(current,data.list);
                    if (current) syncSource(current);
                }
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
        if (current && (!current.shell.isConnected || !current.root.isConnected)) {
            queue();
            return;
        }
        for (const record of records) {
            const el = record.target.nodeType === 1 ? record.target : record.target.parentElement;
            if (!el || el.closest(ignore+",ytd-transcript-segment-list-renderer")) continue;
            if (record.type === "characterData" && !el.closest("h2,h3,#video-title,#metadata-line,yt-formatted-string,#description,#description-inline-expander,ytd-item-section-header-renderer,ytd-thumbnail-overlay-time-status-renderer")) continue;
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
            for (const event of ["pageshow","popstate","hashchange","fullscreenchange","yt-navigate-finish","loadedmetadata",
                "enterpictureinpicture","leavepictureinpicture","asterick:page-scan-complete"]) window.addEventListener(event,queue,options);
            window.addEventListener("pagehide",invalidate,options);
            for (const event of ["yt-navigate-start","yt-account-changed","yt-auth-user-changed"]) {
                window.addEventListener(event,()=>{
                    if (current?.kind !== "history") return;
                    if (event !== "yt-navigate-start") {
                        for (const item of current.items || []) outdatedHistory.add(item.node);
                    }
                    dispose();
                    reason = "Checking the current YouTube page";
                    notify();
                },options);
            }
            window.addEventListener("resize",queue,options);
            window.navigation?.addEventListener("currententrychange",invalidate,options);
            // Image load events stop at Document, even in the capture phase.
            document.addEventListener("load", e=>{
                if (e.target.matches?.("img") && e.target.closest(cards+",ytm-shorts-lockup-view-model")) queue();
            },options);
            observer = new MutationObserver(changed);
            observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,
                attributeFilter:["hidden","inert","aria-hidden","href","page-subtype","video-id","theater","fullscreen",
                    "miniplayer","active","is-active","is-shorts","open","is-casting","aria-valuenow","selected","expanded","is-expanded","visibility"]});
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
                if (node !== shelf || !button.isConnected ||
                    (button.nextElementSibling !== node && !current?.shell.contains(button))) release(node);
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
                    queue();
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
        const original = button("Turn off Calm Focus",e=>{
            if (e.isTrusted && view === current) turnOff();
        },"off");
        original.title = "Turn off Calm Focus on all tabs";
        bar.append(view.path,original);
        return bar;
    }
    function minimal(view) {
        if (view.mode === "native") return;
        view.stopLoading?.();
        view.topicResize?.disconnect();
        clearThumbnails(view);
        view.releaseSource?.();
        view.shell.removeAttribute("data-native");
        view.nativeOpen = false;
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
        if (node.closest(excluded+",[data-asterick-fold=media]") || node.parentElement.closest(cards) ||
            node.querySelector("ytd-ad-slot-renderer,ytd-promoted-sparkles-web-renderer,ytd-badge-supported-renderer[is-ad]")) return;
        const link = node.querySelector("a#video-title[href],h3 a[href],a.yt-lockup-metadata-view-model__title[href],a#playlist-title[href],a#main-link[href],a[href^='/shorts/']");
        const type = destination(link);
        if (!type || link.closest(excluded)) return;
        const title = label(link.querySelector("#channel-title #text,#channel-title,#video-title") || link) || link.getAttribute("title")?.trim() ||
            (type === "Short" && label(node.querySelector("h3")));
        if (!title) return;
        const by = type === "Channel" ? "" : label(node.querySelector("ytd-channel-name #text") ||
            node.querySelector("ytd-channel-name,#channel-name,#byline,.yt-content-metadata-view-model__metadata-row,.ytContentMetadataViewModelMetadataRow"));
        const meta = label(node.querySelector("#metadata-line,#video-count,.yt-content-metadata-view-model__metadata-row + .yt-content-metadata-view-model__metadata-row"));
        const badge = label(node.querySelector("ytd-badge-supported-renderer,yt-badge-shape,#privacy-stats"));
        const image = node.querySelector("ytd-thumbnail img,yt-thumbnail-view-model img,a#thumbnail img,yt-collection-thumbnail-view-model img,ytm-shorts-lockup-view-model img") ||
            all(node,"img").find(img=>type === "Channel" || !img.closest("yt-avatar-shape,yt-avatar-stack-view-model,#avatar,#channel-thumbnail,ytd-channel-name"));
        // Some renderers repeat the same timestamp for accessibility.
        const duration = label(node.querySelector("ytd-thumbnail-overlay-time-status-renderer #text,.yt-badge-shape__text,.ytBadgeShapeText") ||
            node.querySelector("ytd-thumbnail-overlay-time-status-renderer")).replace(/^(\d+(?::\d{2}){1,2})\s*\1$/,"$1");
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
    // A native image may have no URL until YouTube's intersection observer
    // sees it. Only expose the image boxes needed by the current results
    // page and preview. Never scroll or activate a card, or invent a URL.
    const missingImages = new WeakMap();
    function clearThumbnails(view) {
        view.pendingImages?.forEach(release=>release());
    }
    function syncThumbnails(view) {
        if (view.nativeOpen) return clearThumbnails(view);
        const pending = view.pendingImages ||= new Map();
        const wanted = new Set(all(view.shell,".ay-missing").map(el=>missingImages.get(el)).filter(Boolean));
        pending.forEach((release,img)=>{ if (!wanted.has(img)) release(); });
        for (const img of wanted) {
            if (pending.has(img) || !img.isConnected || view.expiredImages?.has(img)) continue;
            // The modern thumbnail crops via a transformed wrapper which
            // would otherwise keep a fixed image trapped below the fold.
            const wrapper = img.parentElement;
            const target = wrapper.matches("yt-thumbnail-view-model > div,yt-img-shadow") && wrapper.childElementCount===1 ? wrapper : img;
            const undo = mark(target,"thumbnail","pending");
            const release = ()=>{
                clearTimeout(timeout);
                undo();
                pending.delete(img);
            };
            const timeout = setTimeout(()=>{
                (view.expiredImages ||= new WeakSet()).add(img);
                release();
            },8000);
            pending.set(img,release);
        }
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
        } else {
            const missing = element("span","missing");
            missing.setAttribute("aria-hidden","true");
            if (item.image) missingImages.set(missing,item.image);
            box.append(missing);
        }
        if (item.duration) box.append(element("span","time",item.duration));
        return box;
    }
    function direct(item, text, cls) {
        const a = element("a",cls,text);
        a.href = item.href;
        const verify = e => {
            if (!a.isConnected || !item.link.isConnected || item.link.href !== a.href || !destination(item.link)) {
                e.preventDefault();
                queue();
            }
        };
        a.onclick = a.onauxclick = verify;
        return a;
    }
    // A History card is one occurrence, not one video ID. Keep the native
    // URL and date caption, including YouTube's time zone and language.
    function historyCard(item) {
        const {node,link,type} = item;
        if (outdatedHistory.has(node) || !["Video","Short"].includes(type) || !visible(link) ||
            node.closest("#secondary,ytd-watch-next-secondary-results-renderer,ytd-browse-feed-actions-renderer")) return;
        const group = node.closest("ytd-item-section-renderer");
        if (!group && !node.closest("ytd-section-list-renderer")) return;
        const heading = group?.querySelector(":scope > h2,:scope > #header #title,:scope > #header h2,"+
            ":scope > ytd-item-section-header-renderer #title,:scope > #header yt-section-header-view-model h2");
        item.scope = visible(heading) ? label(heading) : "";
        const bar = node.querySelector("ytd-thumbnail-overlay-resume-playback-renderer #progress,"+
            "#progress[role=progressbar],.ytThumbnailOverlayProgressBarHostWatchedProgressBar");
        let value = NaN;
        if (bar && !bar.closest(excluded)) {
            if (bar.hasAttribute("aria-valuenow")) {
                const min = Number(bar.getAttribute("aria-valuemin") ?? 0);
                const max = Number(bar.getAttribute("aria-valuemax") ?? 100);
                const now = bar.getAttribute("aria-valuenow").trim();
                if (now && max > min) value = 100*(Number(now)-min)/(max-min);
            } else if (bar.style.width.endsWith("%")) value = parseFloat(bar.style.width);
        }
        item.bar = bar;
        item.menu = all(node,"ytd-menu-renderer button,button[aria-haspopup=menu]").find(visible);
        item.progress = value >= 0 && value <= 100 ? Number(value.toFixed(2))+"%" : "";
        const url = new URL(link.href);
        const raw = url.searchParams.get("t") ?? url.searchParams.get("start");
        const elapsed = /^\d+s?$/.test(raw) ? parseInt(raw,10) : 0;
        const duration = /^(?:\d+:)?\d{1,2}:[0-5]\d$/.test(item.duration)
            ? item.duration.split(":").reduce((n,x)=>n*60+Number(x),0) : 0;
        // A painted percentage alone never supplies a timestamp. Only trust a
        // matching native watch destination and consistent progress evidence.
        if (url.pathname === "/watch" && elapsed > 0 && elapsed < duration &&
            value > 0 && value < 100 && Math.abs(100*elapsed/duration-value) <= 1 &&
            url.searchParams.getAll("t").length+url.searchParams.getAll("start").length === 1) {
            item.elapsed = elapsed;
            item.remaining = duration-elapsed;
            const zero = all(node,"a[href]").find(a=>{
                if (!visible(a) || destination(a) !== "Video") return false;
                const other = new URL(a.href);
                return other.pathname === "/watch" && ["v","list","index"].every(k=>other.searchParams.get(k) === url.searchParams.get(k)) &&
                    /^(0s?)$/.test(other.searchParams.get("t") ?? other.searchParams.get("start"));
            });
            if (zero) {
                item.zero = zero;
                item.zeroHref = zero.href;
            }
        }
        return item;
    }

    function historyTools(view,bar,tools) {
        view.progressObserver = new MutationObserver(queue);
        view.openShorts = new WeakSet();
        view.rowSources = new WeakMap();
        view.format = "";
        view.search.placeholder = "Find in loaded history";
        view.search.setAttribute("aria-label",view.search.placeholder);
        view.search.autocomplete = "off";
        view.search.spellcheck = false;
        const formats = element("div","formats");
        formats.setAttribute("role","group");
        formats.setAttribute("aria-label","History type");
        for (const [key,name] of [["","All"],["Video","Videos"],["Short","Shorts"]]) {
            const choice = button(name,()=>{
                view.format = key;
                view.page = 0;
                view.selected = null;
                for (const child of formats.children) child.setAttribute("aria-pressed",String(child === choice));
                renderList(view,true);
            },"format");
            choice.setAttribute("aria-pressed",String(!key));
            formats.append(choice);
        }
        tools.after(formats);
        // Do not copy the site's query or activate any account action.
        const shortcuts = [
            ["YouTube history search","ytd-browse-feed-actions-renderer input:not([type=hidden]),ytd-history-search-renderer input"],
            ["History controls","ytd-browse-feed-actions-renderer button,ytd-browse-feed-actions-renderer a[href]"]
        ];
        view.refreshTools = ()=>{
            for (const entry of shortcuts) {
                const [name,selector] = entry;
                const target = all(view.root,selector).find(n=>visible(n) && !n.disabled);
                if (!target && entry[2]) {
                    if (document.activeElement === entry[2]) focus(view.search);
                    entry[2].remove();
                    entry[2] = null;
                } else if (target && !entry[2]) {
                    const btn = button(name,()=>{
                        const control = all(view.root,selector).find(n=>visible(n) && !n.disabled);
                        if (control) sourceMode(view,true,control);
                    },"native");
                    entry[2] = btn;
                    bar.insertBefore(btn,bar.lastChild);
                }
            }
        };
    }

    function historyRows(view,items,entries) {
        const grouped = document.createDocumentFragment();
        const rows = [...entries.children];
        let previous;
        for (let i=0; i<items.length; i++) {
            const first = items[i];
            if (!view.scope && first.scope && first.scope !== previous) {
                const heading = element("li","date");
                heading.append(element("h4","date-label",first.scope));
                grouped.append(heading);
            }
            previous = first.scope;
            if (first.type !== "Short") {
                grouped.append(rows[i]);
                continue;
            }
            const start = i;
            while (items[i+1]?.type === "Short" && items[i+1].scope === first.scope &&
                items[i+1].order === items[i].order+1) i++;
            const wrapper = element("li","run");
            const disclosure = element("details","shorts");
            const summary = element("summary","summary");
            view.rowSources.set(summary,first.node);
            const count = i-start+1;
            summary.append(element("strong","short-count",count+(count===1 ? " Short" : " Shorts")));
            const strip = element("span","strip");
            strip.setAttribute("aria-hidden","true");
            for (const item of items.slice(start,Math.min(i+1,start+4))) {
                if (item.image) strip.append(artwork(item,false));
            }
            summary.append(strip);
            const list = element("ol","short-list");
            list.append(...rows.slice(start,i+1));
            disclosure.append(summary,list);
            disclosure.open = view.openShorts.has(first.node);
            disclosure.ontoggle = ()=>{
                if (disclosure.open) view.openShorts.add(first.node);
                else view.openShorts.delete(first.node);
            };
            wrapper.append(disclosure);
            grouped.append(wrapper);
        }
        return grouped;
    }

    function clockLabel(seconds) {
        const hours = Math.floor(seconds/3600);
        const minutes = Math.floor(seconds/60)%60;
        return (hours ? hours+":"+String(minutes).padStart(2,"0") : minutes)+":"+String(seconds%60).padStart(2,"0");
    }

    // Keep the native list in its original parent. Clipping a verified source
    // preserves lazy renderers and continuations, while inert removes the
    // duplicate tab stops. The original is always reachable from the header.
    const protectedContent = "ytd-ad-slot-renderer,ytd-promoted-video-renderer,ytd-display-ad-renderer,"+
        "ytd-promoted-sparkles-web-renderer,[data-sponsored],[data-ad],ytd-enforcement-message-view-model,"+
        "ytd-consent-bump-v2-lightbox,ytd-alert-with-button-renderer,[role=alert],[role=dialog],ytd-player,#movie_player";
    function syncSource(view) {
        const {kind,items,root} = view;
        if (!items?.length) return;
        if (kind === "home") {
            const toggle = root.querySelector("[data-asterick-owned=media-choice]");
            if (toggle && !view.shell.contains(toggle)) view.scopeList.append(toggle);
        }
        let list;
        if (kind === "history" || kind === "library" || kind === "playlist" || kind === "home" || kind === "explore") {
            const renderer = items[0].node.closest("ytd-rich-grid-renderer,ytd-section-list-renderer,ytd-playlist-video-list-renderer");
            list = renderer?.querySelector(":scope > #contents") || renderer;
            if (kind === "history") list = items[0].node.closest("ytd-two-column-browse-results-renderer") ||
                list || items[0].node.closest("#primary");
        }
        if (list && (!root.contains(list) || list.contains(view.shell) || list.querySelector(protectedContent) ||
            !items.every(item=>list.contains(item.node)))) list = null;
        if (view.nativeOpen) list = null;
        if (list?.contains(document.activeElement)) {
            // On re-enable the previously selected native title may still have
            // focus. Transfer that link, but never take focus from an editor.
            const index = view.matches.findIndex(item=>item.link === document.activeElement);
            if (index < 0) list = null;
            else {
                select(view,index,false);
                const row = view.rows.querySelector(".ay-pick[aria-pressed=true]");
                focus(row?.closest("details:not([open])")?.querySelector("summary") || row || view.feed);
                if (list.contains(document.activeElement)) list = null;
            }
        }
        if (view.folded === list && (!list || list.inert)) return;
        view.releaseSource?.();
        if (!list || list.inert || list.hasAttribute("data-asterick-source")) return;
        const restore = mark(list,"source","folded");
        list.inert = true;
        view.folded = list;
        view.releaseSource = ()=>{
            if (list.dataset.asterickSource === "folded") list.inert = false;
            restore();
            view.folded = view.releaseSource = null;
        };
    }

    function sourceMode(view,open,target) {
        if (current !== view) return;
        view.stopLoading?.();
        view.nativeOpen = open;
        view.shell.toggleAttribute("data-native",open);
        view.feed.textContent = open ? "Back to Calm Focus" : "Original layout";
        syncThumbnails(view);
        if (open) view.releaseSource?.();
        focus(view.feed);
        if (!open) syncSource(view);
        if (open && target?.isConnected && visible(target)) jump(target);
        else view.shell.scrollIntoView({block:"start",behavior:"instant"});
    }

    // Only use labels found on this feed. Topic matches are local filters.
    // The actual YouTube chips retain ownership of network-backed filtering.
    const subjects = [
        ["Programming",/\b(programming|coding|javascript|typescript|python|java|html|css|react js|dsa|leetcode|algorithms?|data structures?|vs code|sql|node\.js)\b|\bc\+\+(?!\w)/i],
        ["Music",/\b(music|songs?|lyrics?|soundtracks?|lofi|lo-fi|remix|album|concert|acoustic|jukebox|singer)\b|संगीत|गाना/i],
        ["Podcasts",/\b(podcast|podcasts|interview)\b/i],
        ["Football",/\b(football|soccer|premier league|champions league|fifa|la liga|uefa)\b|फुटबॉल/i],
        ["Cricket",/\b(cricket|ipl|t20|odi|wicket|icc)\b|क्रिकेट/i],
        ["Food",/\b(food|cooking|recipe|recipes|baking|cuisine|kitchen|street food|chef)\b|रेसिपी|खाना/i],
        ["Gaming",/\b(games?|gaming|gameplay|walkthrough|minecraft|valorant|gta|esports)\b/i],
        ["Film & TV",/\b(movie|movies|trailer|cinema|film|sitcom|anime|netflix|marvel|episode)\b/i],
        ["Technology",/\b(technology|tech|smartphone|laptop|iphone|android|artificial intelligence|machine learning|chatgpt)\b/i],
        ["Learning",/\b(course|lecture|lesson|tutorial|maths?|science|physics|chemistry|history|learn|exam)\b/i],
        ["Travel",/\b(travel|trip|itinerary|tourism|hiking|trekking)\b/i],
        ["Fitness",/\b(fitness|workout|gym|yoga|bodybuilding)\b/i]
    ];
    const isExplorer = kind=>kind === "home" || kind === "explore";
    // Public "Filters → Videos" link. The fragment tells Calm Focus to
    // keep the Explore layout. No searches are run until a link is followed.
    function topicLink(name) {
        const link = element("a","scope");
        link.href = name ? "/results?search_query="+encodeURIComponent(name)+"&sp=EgIQAQ%253D%253D#asterick-topic" : "/";
        link.title = name ? "Explore "+name+" videos on YouTube" : "Return to YouTube Home";
        return link;
    }
    function feedTopics(root) {
        const chips = all(root,"ytd-feed-filter-chip-bar-renderer :is(yt-chip-cloud-chip-renderer,yt-chip-view-model,[role=tab]),"+
            "yt-chip-cloud-renderer yt-chip-cloud-chip-renderer");
        // The native strip is collapsed while local topics are shown.
        return [...new Set(chips.filter(chip=>!chip.closest(unavailable)).map(label)
            .filter(s=>s.length>2 && s.length<=48 && !/^(all|custom feed)$/i.test(s)))];
    }
    function groupFeed(items,topics) {
        const categories = new Map();
        for (const item of items) {
            const text = (item.title+" "+item.by).normalize("NFKC");
            const words = text.toLocaleLowerCase().split(/[^\p{L}\p{M}\p{N}+#]+/u).join(" ");
            const groups = new Set();
            if (item.scope && item.scope !== item.type) groups.add(item.scope);
            for (const topic of topics) {
                const key = topic.normalize("NFKC").toLocaleLowerCase().split(/[^\p{L}\p{M}\p{N}+#]+/u).join(" ");
                if (key.trim() && (" "+words+" ").includes(" "+key+" ")) groups.add(topic);
            }
            for (const [name,pattern] of subjects) {
                if (pattern.test(text) && ![...groups].some(g=>g.toLowerCase()===name.toLowerCase())) groups.add(name);
            }
            if (item.type !== "Video" && item.type !== "Playlist") groups.add(item.type === "Short" ? "Shorts" : item.type+"s");
            categories.set(item,groups);
        }
        return categories;
    }

    function browse(view,nodes) {
        const items = [];
        for (const node of nodes) {
            const item = readCard(node,view.kind);
            if (!item) continue;
            if (view.topic && (item.type !== "Video" ||
                node.closest("ytd-secondary-search-container-renderer,ytd-reel-shelf-renderer,ytd-shelf-renderer"))) continue;
            if (view.kind === "history") {
                if (!historyCard(item)) continue;
                item.order = items.length;
            }
            items.push(item);
        }
        if (!items.length) {
            if (view.kind === "home" && view.root.querySelector("ytd-feed-nudge-renderer")) return minimal(view);
            dispose();
            reason = "No verified results · original layout kept";
            return;
        }
        if (view.mode !== "browse") createBrowser(view);
        const extend = view.continuous && items.length>view.items.length &&
            view.rows.scrollTop>0 && view.rows.scrollHeight-view.rows.clientHeight-view.rows.scrollTop < view.rows.clientHeight*.65;
        if (view.stopLoading && (items.length !== view.items.length || !view.loader.isConnected)) view.stopLoading();
        view.refreshTools?.();
        if (view.nativeTopics) view.nativeTopics.hidden = !view.root.querySelector("ytd-feed-filter-chip-bar-renderer");
        const topics = isExplorer(view.kind) ? feedTopics(view.root) : [];
        const topicKey = JSON.stringify(topics);
        if (view.topicKey === topicKey && view.items && items.length === view.items.length && items.every((item,i)=>
            Object.keys(item).length === Object.keys(view.items[i]).length &&
            Object.keys(item).every(k=>item[k] === view.items[i][k]))) return;
        view.topicKey = topicKey;
        if (!view.topic && (isExplorer(view.kind) || view.kind === "library")) view.categories = groupFeed(items,topics);
        view.items = items;
        if (view.kind === "history" && !view.initialDate) {
            view.scope = items[0].scope;
            view.initialDate = true;
        }
        if (view.progressObserver) {
            view.progressObserver.disconnect();
            for (const item of items) if (item.bar) view.progressObserver.observe(item.bar,{
                attributeFilter:["style","aria-valuemin","aria-valuemax"]
            });
            view.status.textContent = "";
        }
        renderList(view);
        if (extend && view.start+pageSize<view.matches.length) shiftFeed(view,pageSize/2);
    }
    function topicRow(view,bar) {
        const {scopeList,filters} = view;
        const track = element("div","topics");
        const previous = button("‹",()=>page(-1),"topic-arrow");
        const next = button("›",()=>page(1),"topic-arrow");
        previous.setAttribute("aria-label","Previous topics");
        next.setAttribute("aria-label","More topics");
        const rtl = ()=>getComputedStyle(filters).direction === "rtl";
        function page(step) {
            filters.scrollBy({left:step*(rtl() ? -1 : 1)*Math.max(1,filters.clientWidth-48),behavior:"instant"});
        }
        function update() {
            const remaining = filters.scrollWidth-filters.clientWidth;
            const offset = Math.abs(filters.scrollLeft);
            previous.disabled = offset <= 1;
            next.disabled = offset >= remaining-1;
        }
        filters.onscroll = update;
        // A count or the selection tick can widen the focused chip after
        // a refresh. Only scroll the strip, never the YouTube page.
        filters.addEventListener("focusin",e=>{
            const chip = e.target.getBoundingClientRect();
            const box = filters.getBoundingClientRect();
            const delta = Math.min(0,chip.left-box.left-6) || Math.max(0,chip.right-box.right+6);
            if (delta) filters.scrollBy({left:delta,behavior:"instant"});
        });
        filters.onkeydown = e=>{
            if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
            const index = [...filters.children].indexOf(e.target);
            if (index<0) return;
            const step = rtl() ? -1 : 1;
            const last = filters.childElementCount-1;
            const target = {Home:0,End:last,ArrowLeft:index-step,ArrowRight:index+step}[e.key];
            if (typeof target !== "number") return;
            e.preventDefault();
            filters.children[Math.max(0,Math.min(target,last))].focus();
        };
        track.append(previous,filters,next);
        scopeList.append(track);
        view.topicResize = new ResizeObserver(update);
        view.topicResize.observe(filters);
        view.updateTopics = update;
        view.nativeTopics = button("YouTube filters",()=>{
            const strip = view.root.querySelector("ytd-feed-filter-chip-bar-renderer");
            if (strip) sourceMode(view,true,strip.querySelector('[role=tab],button,a[href],[tabindex="0"]') || strip);
        },"native-topics");
        view.nativeTopics.title = "Show the original YouTube topic filters";
        bar.insertBefore(view.nativeTopics,view.feed);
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
        const feed = view.feed = button("Original layout",()=>sourceMode(view,!view.nativeOpen),"feed");
        feed.title = "Switch layouts on this page without changing your saved preference";
        bar.insertBefore(feed,bar.lastChild);
        if (isExplorer(view.kind)) {
            topicRow(view,bar);
            if (!view.topic) {
                const local = button("Filter loaded",()=>{
                    view.local = !view.local;
                    local.setAttribute("aria-pressed",String(view.local));
                    view.scope = "";
                    view.collection = null;
                    view.page = view.start = 0;
                    view.selected = null;
                    renderList(view,true);
                },"local");
                local.setAttribute("aria-pressed","false");
                local.title = "Limit topic buttons to videos already loaded on this page";
                tools.append(local);
            }
            startFeed(view);
            view.switchList = button("List videos",()=>{
                view.flat = !view.flat;
                view.page = 0;
                renderList(view,true);
            },"switch-list");
            tools.append(view.switchList);
        }
        if (view.kind === "history") historyTools(view,bar,tools);
        view.shell.replaceChildren(bar,body);
        view.page = 0;
        view.status = element("span","sr");
        view.status.setAttribute("role","status");
        view.shell.append(view.status);
    }
    // A collection is a local index into the already-loaded cards. No
    // playlist or additional videos are fabricated to populate it.
    const collections = new Map([
        ["Music",[
            ["Soundtracks",/\b(soundtracks?|scores?|ost)\b/i],
            ["Indie",/\bindie\b/i],["Live sessions",/\b(concert|live|session)\b/i],
            ["Playlists",/\b(playlist|mix|jukebox)\b/i],["Acoustic",/\bacoustic\b/i],
            ["Lyrics",/\blyrics?\b/i]
        ]],
        ["Programming",[
            ["JavaScript",/\b(javascript|typescript|react|node\.js)\b/i],
            ["Java",/\bjava\b/i],["Python",/\bpython\b/i],
            ["C++",/\bc\+\+(?!\w)/i],
            ["Data structures",/\b(data structures?|dsa|algorithms?)\b/i],
            ["Web development",/\b(html|css|web development)\b/i]
        ]],
        ["Football",[
            ["Highlights",/\bhighlights?\b/i],["Interviews",/\binterview\b/i],
            ["Analysis",/\b(analysis|tactics)\b/i]
        ]],
        ["Food",[
            ["Baking",/\bbaking\b/i],["Street food",/\bstreet food\b/i],["Recipes",/\brecipes?\b/i]
        ]]
    ]);
    function collectionRows(view,matches,old,announce) {
        const {scope,rows} = view;
        const rules = collections.get(scope);
        const sections = new Map();
        if (rules && matches.length > 1) {
            for (const item of matches) {
                const name = rules.find(([,pattern])=>pattern.test(item.title))?.[0] ||
                    (item.type === "Playlist" ? "Playlists" : "More "+scope.toLowerCase());
                if (!sections.has(name)) sections.set(name,[]);
                sections.get(name).push(item);
            }
        }
        view.switchList.hidden = sections.size < 2;
        view.switchList.textContent = view.flat ? "Group videos" : "List videos";
        if (sections.size < 2 || view.flat) return false;
        const keys = [...sections.keys()];
        const focused = [...rows.querySelectorAll(".ay-pick")].indexOf(document.activeElement);
        const scroll = rows.scrollTop;
        function activate(key,action) {
            view.collection = key;
            view.collectionIndex = keys.indexOf(key);
            view.matches = sections.get(key);
            view.page = 0;
            const previous = action ? -1 : view.matches.findIndex(i=>i.node===old?.node && i.href===old?.href);
            select(view,Math.max(0,previous),action);
        }
        rows.replaceChildren(...keys.map(name=>{
            const group = sections.get(name);
            const li = element("li","collection");
            const pick = button("",()=>activate(name,true),"pick");
            const cover = group.find(item=>item.src) || group.find(item=>item.image);
            if (cover) pick.append(artwork(cover,false));
            pick.append(element("strong","collection-title",name),element("span","collection-size",group.length+" loaded"));
            li.append(pick);
            return li;
        }));
        rows.scrollTop = announce ? 0 : scroll;
        view.count.textContent = matches.length+" loaded";
        view.pager.replaceChildren();
        activate(sections.has(view.collection) ? view.collection : keys[0],false);
        if (focused >= 0) focus(rows.children[focused]?.firstChild || view.search);
        if (announce) view.status.textContent = view.count.textContent;
        return true;
    }

    const pageSize = 18;
    // Keep a bounded window of rows. Shift it by half a page so a visible
    // anchor survives in either direction, including with variable title heights.
    function shiftFeed(view,step) {
        const {rows,start,matches} = view;
        const next = Math.max(0,Math.min(matches.length-pageSize,start+step));
        if (next===start) return;
        const anchor = Math.max(start,next);
        const before = rows.children[anchor-start].getBoundingClientRect().top;
        view.start = next;
        renderList(view);
        rows.scrollTop += rows.children[anchor-next].getBoundingClientRect().top-before;
        view.lastY = rows.scrollTop;
    }
    function loadNext(view) {
        if (view.stopLoading || view !== current || view.nativeOpen || !view.continuous) return;
        const card = view.items[0].node;
        const renderer = card.closest("ytd-rich-grid-renderer") || card.closest("ytd-section-list-renderer");
        const loader = renderer?.querySelector(":scope > :is(#contents,#continuations) > ytd-continuation-item-renderer,:scope > ytd-continuation-item-renderer");
        if (!loader || loader.closest("[hidden]") || loader.querySelector(protectedContent)) {
            view.status.textContent = "No more videos available. Check the original layout for YouTube controls.";
            view.more.textContent = "No more videos yet · Retry";
            return;
        }
        // On a user scroll, let YouTube's own intersection observer see
        // the next-page sentinel. Never move it out of the source list.
        view.loader = loader;
        const undo = mark(loader,"load","next");
        view.status.textContent = "Loading more videos";
        view.more.textContent = "Loading…";
        view.more.disabled = true;
        const timer = setTimeout(()=>{
            view.stopLoading();
            view.more.textContent = "Try again";
            view.status.textContent = "No new videos arrived. Try again or use the original layout.";
        },10000);
        view.stopLoading = ()=>{
            clearTimeout(timer);
            undo();
            view.loader = view.stopLoading = null;
            view.more.disabled = false;
            view.more.textContent = "Load more";
            view.status.textContent = "";
        };
    }
    function startFeed(view) {
        const {rows} = view;
        view.start = view.lastY = 0;
        view.rowSources = new WeakMap();
        rows.tabIndex = 0;
        view.more = button("Load more",()=>loadNext(view),"more");
        rows.onscroll = ()=>{
            if (current!==view || !view.continuous || view.nativeOpen) return;
            const y = rows.scrollTop;
            const delta = y-view.lastY;
            view.lastY = y;
            const gap = rows.scrollHeight-rows.clientHeight-y;
            if (delta>0 && gap<rows.clientHeight*.65) {
                if (view.start+pageSize<view.matches.length) shiftFeed(view,pageSize/2);
                else loadNext(view);
            } else if (delta<0 && y<rows.clientHeight*.65 && view.start>0) {
                shiftFeed(view,-pageSize/2);
            }
        };
    }
    function renderList(view, announce = false) {
        const {items,scopeList,rows,kind,filters} = view;
        const remembered = selections.get(view.root);
        const old = view.selected || remembered;
        const scopes = new Map([["",items.length]]);
        if (view.topic) {
            scopes.set(view.topic,items.length);
            for (const [topic] of subjects) if (!scopes.has(topic)) scopes.set(topic,0);
        } else for (const item of items) {
            for (const group of view.categories?.get(item) || [item.scope]) if (group) scopes.set(group,(scopes.get(group)||0)+1);
        }
        if (!scopes.has(view.scope)) view.scope = "";
        const focused = document.activeElement;
        const index = [...rows.querySelectorAll("button,a,summary")].indexOf(focused);
        const source = view.rowSources?.get(focused);
        const activeScope = [...filters.children].indexOf(focused);
        const focusedName = activeScope >= 0 && focused.querySelector(".ay-scope-title")?.textContent;
        const offset = filters.scrollLeft;
        const allLabel = {history:"All dates",library:"All playlists",playlist:"All items",search:"All results",subscriptions:"All creators"}[kind] || "All videos";
        const fragment = document.createDocumentFragment();
        for (const [name,count] of scopes) {
            if (scopes.size === 2 && name === "Video" && count === items.length) continue;
            if (isExplorer(kind) && !view.local && (name || view.topic)) {
                const link = topicLink(name);
                link.append(element("span","scope-title",name || allLabel));
                if (name===view.topic) link.setAttribute("aria-current","page");
                fragment.append(link);
                continue;
            }
            const entry = button("",()=>{
                view.scope = name;
                view.collection = null;
                view.flat = false;
                view.page = 0;
                view.selected = null;
                renderList(view,true);
                focus(filters.querySelector('[aria-pressed=true]'));
            },"scope");
            const total = element("small","sub",isExplorer(kind) ? String(count) : count+" loaded");
            if (isExplorer(kind)) total.append(element("span","sr"," loaded"));
            entry.append(element("span","scope-title",name || allLabel),total);
            if (isExplorer(kind)) entry.title = (name || allLabel)+" · "+count+" loaded";
            entry.setAttribute("aria-pressed",String(view.scope === name));
            fragment.append(entry);
        }
        filters.replaceChildren(fragment);
        if (isExplorer(kind)) {
            filters.scrollLeft = offset;
            if (activeScope>=0) {
                const same = [...filters.children].find(btn=>btn.firstElementChild.textContent===focusedName);
                focus(same || filters.querySelector('[aria-pressed=true],[aria-current=page]'));
            }
            view.updateTopics();
        } else if (activeScope >= 0) focus(filters.children[activeScope] || filters.firstElementChild);
        const query = view.search.value.trim().toLocaleLowerCase();
        const matches = items.filter(i=>(!view.format || i.type === view.format) &&
            (!view.scope || (view.categories ? view.categories.get(i).has(view.scope) : i.scope === view.scope)) && (!query ||
            (i.title+" "+i.by).toLocaleLowerCase().includes(query)));
        view.continuous = isExplorer(kind) && !view.local && !query;
        if (!view.continuous) view.stopLoading?.();
        if (view.switchList && collectionRows(view,matches,old,announce)) return;
        view.collection = null;
        const previous = matches.findIndex(i=>i.node === old?.node && i.href === old?.href);
        if (previous >= 0 && !announce) view.page = Math.floor(previous/pageSize);
        if (view.page*pageSize >= matches.length) view.page = 0;
        if (view.continuous) view.start = Math.max(0,Math.min(view.start,matches.length-pageSize));
        const start = view.continuous ? view.start : view.page * pageSize;
        view.count.textContent = matches.length+" loaded"+(matches.length>pageSize ? " · "+(start+1)+"–"+Math.min(start+pageSize,matches.length) : "");
        const entries = document.createDocumentFragment();
        const pageItems = matches.slice(start,start+pageSize);
        for (const [n,item] of pageItems.entries()) {
            const li = element("li","row");
            const pick = button("",()=>select(view,start+n,true),"pick");
            pick.setAttribute("aria-label","Preview "+item.title);
            const info = element("span","info");
            info.append(element("strong","title",item.title),element("span","sub",[item.by,item.badge].filter(Boolean).join(" · ") || item.type));
            if (kind === "history") {
                info.firstChild.dir = "auto";
                if (item.progress) {
                    const meter = element("span","meter");
                    meter.style.setProperty("--ay-watched",item.progress);
                    meter.setAttribute("aria-hidden","true");
                    info.append(meter);
                    pick.setAttribute("aria-label","Preview "+item.title+" · "+item.progress+" watched");
                }
            }
            pick.append(artwork(item,false),info);
            li.append(pick,direct(item,"↗","visit"));
            view.rowSources?.set(pick,item.node);
            view.rowSources?.set(li.lastChild,item.node);
            li.lastChild.setAttribute("aria-label","Open "+item.title);
            entries.append(li);
        }
        const scroll = rows.scrollTop;
        rows.replaceChildren(kind === "history" ? historyRows(view,pageItems,entries) : entries);
        rows.scrollTop = announce ? 0 : scroll;
        view.lastY = rows.scrollTop;
        if (index >= 0) {
            const controls = all(rows,"button,a,summary");
            const same = source && controls.find(el=>el.className === focused.className && view.rowSources.get(el) === source);
            focus(same || (view.continuous ? rows : controls[index]) || view.search);
        }
        view.matches = matches;
        view.pager.replaceChildren();
        if (view.continuous) {
            if (start+pageSize>=matches.length) view.pager.append(view.more);
        } else if (matches.length > pageSize) {
            for (const delta of [-1,1]) {
                const page = button(delta<0 ? "Earlier items" : "More items",()=>{
                    view.page += delta;
                    renderList(view,true);
                    jump(rows.querySelector("summary,button"));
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
            clearThumbnails(view);
        } else {
            const initial = kind === "history" ? Math.max(0,pageItems.findIndex(i=>i.type !== "Short")) : 0;
            select(view,previous >= 0 && (view.continuous || previous >= start && previous < start+pageSize) ? previous : start+initial,false);
        }
        if (announce) view.status.textContent = view.count.textContent;
    }
    function select(view,index,action) {
        const item = view.matches[index];
        if (!item || current !== view) return;
        if (view.continuous && action && (index<view.start || index>=view.start+pageSize)) {
            view.start = Math.max(0,index-pageSize/2);
            view.selected = item;
            renderList(view);
        } else if (!view.continuous && !view.collection && Math.floor(index/pageSize) !== view.page) {
            view.selected = item;
            view.page = Math.floor(index/pageSize);
            renderList(view);
        }
        view.selected = item;
        if (["home","search","channel","explore"].includes(view.kind))
            selections.set(view.root,{node:item.node,href:item.href});
        const {rows,detail,shell} = view;
        const local = view.collection ? view.collectionIndex : view.continuous ? index-view.start : index%pageSize;
        const picks = rows.querySelectorAll(".ay-pick");
        picks.forEach((pick,i)=>pick.setAttribute("aria-pressed",String(i === local)));
        const disclosure = picks[local]?.closest("details");
        if (disclosure && (action || !rows.querySelector(":scope > .ay-row"))) disclosure.open = true;
        const prevFocus = detail.contains(document.activeElement) ? document.activeElement.className : null;
        const history = view.kind === "history";
        const prefix = history || view.kind === "library" ? "You   /   " : "";
        const trail = view.collection ? view.scope+"   /   " : "";
        view.path.replaceChildren(document.createTextNode(prefix+names[view.kind]+"   /   "+trail),
            element("span","accent",view.topic || view.collection || view.scope || (isExplorer(view.kind) ? "All videos" :
                view.kind === "library" ? item.title : item.scope || "Loaded items")));
        const back = button("← Back to results",()=>{
            shell.removeAttribute("data-detail");
            if (disclosure) disclosure.open = true;
            jump(picks[local]);
        },"back");
        const title = element("h3","headline",item.title);
        title.dir = "auto";
        detail.replaceChildren(back,artwork(item,true),title);
        syncThumbnails(view);
        const meta = [item.by,item.meta,item.badge].filter(Boolean);
        if (meta.length) detail.append(element("p","meta",meta.join("  ·  ")));
        if (item.progress) {
            const progress = element("progress","progress");
            progress.max = 100;
            progress.value = parseFloat(item.progress);
            progress.setAttribute("aria-label","Watched");
            const watched = history && item.progress === "100%" ? "Completed" : item.progress+" watched";
            detail.append(progress,element("span","sub",watched));
        }
        if (history && item.elapsed) {
            const times = element("div","times");
            times.append(element("span","elapsed",clockLabel(item.elapsed)+" / "+item.duration),
                element("span","remaining",clockLabel(item.remaining)+" left"));
            detail.append(times);
        }
        const actionLabel = item.type === "Playlist" ? "Open playlist" : item.type === "Channel" ? "Open channel" :
            history ? (item.elapsed ? "Resume" : item.type === "Short" ? "Open Short" : "Open video") : "Play";
        const actions = element("div","actions");
        actions.append(direct(item,actionLabel,"primary"));
        if (item.zero) actions.append(direct({link:item.zero,href:item.zeroHref},"Start over","restart"));
        const source = button("Show in YouTube",()=>{if(item.link.isConnected) sourceMode(view,true,item.link);},"source");
        actions.append(source);
        if (history) {
            const menu = item.menu;
            if (menu) {
                source.textContent = "More options on YouTube";
                source.onclick = ()=>{ if (menu.isConnected && visible(menu)) sourceMode(view,true,menu); };
            }
        }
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
            if (view.continuous && picks[local]) {
                const box=rows.getBoundingClientRect(), row=picks[local].getBoundingClientRect();
                if (row.top<box.top || row.bottom>box.bottom) rows.scrollTop+=row.top-box.top;
            }
            shell.setAttribute("data-detail","");
            view.status.textContent = "Preview · "+item.title;
            if (!prevFocus && getComputedStyle(back).display !== "none") jump(title);
        }
        if (prevFocus) focus([...detail.querySelectorAll("button,a")].find(el=>el.className===prevFocus && !el.disabled) || title);
    }

    // Prefer the structured chapter shelf, then a named list of timestamps
    // in this video's description. Preserve the complete YouTube destination.
    function chapters(root, videoId) {
        const description = root.querySelector("ytd-watch-metadata #description-inline-expander") ||
            root.querySelector("ytd-watch-metadata #description, #info #description");
        if (!description || !videoId) return [];
        const entries = [];
        function collect(link, time, name) {
            if (!name || name.length > 180 || destination(link) !== "Video" ||
                !/^(?:\d+:)?\d{1,2}:[0-5]\d$/.test(time)) return;
            const url = new URL(link.href);
            if (url.pathname !== "/watch" || url.searchParams.get("v") !== videoId) return;
            const seconds = time.split(":").reduce((n,x)=>n*60+Number(x),0);
            const raw = url.searchParams.get("t") ?? url.searchParams.get("start") ?? "0";
            if (!/^\d+s?$/.test(raw) || parseInt(raw,10) !== seconds ||
                (entries.length && seconds <= entries.at(-1).seconds)) return;
            entries.push({link,href:link.href,seconds,time,name});
        }
        const marker = "ytd-macro-markers-list-item-renderer";
        for (const item of description.querySelectorAll(marker)) {
            // YouTube preloads the current lesson's chapter shelf inside the
            // collapsed structured description. Only allow that exact disclosure.
            const blocked = item.closest(excluded);
            if (blocked && (!blocked.matches("ytd-structured-description-content-renderer#structured-description[hidden]") ||
                blocked.parentElement.closest(excluded) || blocked.matches("[inert],[aria-hidden=true]"))) continue;
            const link = item.querySelector("a[href]");
            const title = item.querySelector("#details a[href], #title");
            collect(link,label(item.querySelector("#time")),label(title));
        }
        if (entries.length >= 2 && entries[0].seconds === 0) return entries;
        entries.length = 0;
        for (const link of description.querySelectorAll("a[href]")) {
            if (link.closest(excluded+","+marker)) continue;
            let sibling = link.nextSibling;
            if (!sibling && link.parentElement.matches("span")) sibling = link.parentElement.nextSibling;
            if (!sibling || (sibling.nodeType !== Node.TEXT_NODE && !sibling.matches?.("span,b,strong"))) continue;
            const line = sibling.nodeType === Node.TEXT_NODE ? sibling.data : label(sibling);
            collect(link,label(link),line.split(/\r?\n/)[0].replace(/^[\s:·|–—-]+/,"").trim());
        }
        return entries.length >= 2 && entries[0].seconds === 0 ? entries : [];
    }

    function watchActions(root) {
        const actions = [];
        const expand = all(root,"ytd-watch-metadata #expand").find(visible);
        for (const [name,selector] of [
            ["Transcript","ytd-transcript-renderer, ytd-transcript-search-panel-renderer"],
            ["Series","ytd-playlist-panel-renderer:has(ytd-playlist-panel-video-renderer)"],
            ["Live chat","ytd-live-chat-frame"],
            ["Description","ytd-watch-metadata #description, #info #description"],
            ["Comments","ytd-comments#comments"]
        ]) {
            let target = all(root,selector).find(visible);
            if (!target && name === "Transcript") {
                target = all(root,"ytd-video-description-transcript-section-renderer button").find(visible);
                if (!target && expand && root.querySelector("ytd-watch-metadata #structured-description[hidden] ytd-video-description-transcript-section-renderer button")) {
                    actions.push({name:"Transcript in description",target:expand});
                }
            }
            if (name === "Description" && expand) {
                if (actions.some(item=>item.target === expand)) continue;
                target = expand;
            }
            if (target) actions.push({name,target});
        }
        return actions;
    }

    function createStudy(view,videoId) {
        const {shell,video,abort,root} = view;
        const bar = header(view);
        const body = element("div","study-body");
        const list = element("ol","chapters");
        list.setAttribute("aria-label","Chapters");
        const actions = element("div","jumps");
        const heading = element("h3","study-heading","Chapters");
        const saved = selections.get(root);
        body.hidden = saved?.video === video && saved.videoId === videoId && saved.collapsed;
        const collapse = button(body.hidden ? "Show panel" : "Hide panel",()=>{
            body.hidden = !body.hidden;
            selections.set(root,{video,videoId,collapsed:body.hidden});
            collapse.textContent = body.hidden ? "Show panel" : "Hide panel";
            collapse.setAttribute("aria-expanded",String(!body.hidden));
        },"collapse");
        collapse.setAttribute("aria-expanded",String(!body.hidden));
        const follow = button("Follow playback",()=>{
            const active = list.querySelector("[aria-current=true]");
            if (!active) return;
            if (list.scrollHeight > list.clientHeight) {
                list.scrollTop = active.parentElement.offsetTop - (list.clientHeight - active.offsetHeight)/2;
                focus(active);
            } else jump(active);
        },"follow");
        const timeline = element("div","timeline");
        timeline.append(heading,follow);
        body.append(timeline,list,actions);
        bar.insertBefore(collapse,bar.lastChild);
        shell.replaceChildren(bar,body);
        const panel = {list,actions,timeline,heading,body,collapse,entries:[],targets:[],active:null};
        // No document queries, playhead writes, focus changes or forced
        // scrolling on timeupdate. Only crossed boundaries change the DOM.
        panel.track = () => {
            const seconds = video.currentTime;
            let left = 0, right = panel.entries.length;
            while (left < right) {
                const mid = (left + right) >>> 1;
                if (panel.entries[mid].seconds <= seconds) left = mid+1;
                else right = mid;
            }
            const active = panel.entries[left-1]?.anchor;
            if (active === panel.active) return;
            panel.active?.removeAttribute("aria-current");
            active?.setAttribute("aria-current","true");
            panel.active = active;
        };
        video.addEventListener("timeupdate",panel.track,{signal:abort.signal});
        view.root.addEventListener("click",event=>{
            if (event.target.closest?.("ytd-watch-metadata #expand, ytd-watch-metadata #collapse")) queue();
        },{capture:true,signal:abort.signal});
        return panel;
    }

    function study(view) {
        const {root,shell} = view;
        // Keep native panels (chat, transcript, playlist) ahead of us. The
        // secondary column can disappear or be replaced during a resize.
        const side = root.querySelector("#secondary-inner") || root.querySelector("#secondary");
        const metadata = root.querySelector("ytd-watch-metadata,#info");
        const parent = visible(side) ? side : metadata.parentElement;
        if (shell.parentElement !== parent) {
            const before = document.activeElement;
            const next = parent === side ? side.querySelector(":scope > #related") : metadata.nextSibling;
            parent.insertBefore(shell,next);
            if (shell.contains(before)) focus(before);
        }
        const videoId = new URLSearchParams(location.search).get("v");
        const entries = chapters(root,videoId);
        const targets = watchActions(root);
        const panel = view.panel ||= createStudy(view,videoId);
        const {list,actions,body,collapse,timeline} = panel;
        const hasPanel = entries.length || targets.length;
        const before = document.activeElement;
        collapse.toggleAttribute("hidden",!hasPanel);
        body.toggleAttribute("hidden",!hasPanel || collapse.getAttribute("aria-expanded") === "false");
        timeline.toggleAttribute("hidden",!entries.length);
        list.toggleAttribute("hidden",!entries.length);
        actions.toggleAttribute("hidden",!targets.length);
        if (entries.length !== panel.entries.length || entries.some((entry,i)=>{
            const old = panel.entries[i];
            return old.link !== entry.link || old.href !== entry.href || old.name !== entry.name;
        })) {
            const scroll = list.scrollTop;
            const index = panel.entries.findIndex(entry=>entry.anchor === before);
            panel.entries = entries;
            panel.heading.textContent = "Chapters · "+entries.length+" loaded";
            list.replaceChildren(...entries.map(entry=>{
                const row = element("li");
                const a = entry.anchor = direct(entry,"","chapter");
                a.append(element("span","stamp",entry.time),element("span","chapter-name",entry.name));
                a.lastChild.dir = "auto";
                a.addEventListener("click",e=>{
                    if (e.defaultPrevented || e.button || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
                    if (!e.isTrusted || view !== current || !root.contains(entry.link) ||
                        new URLSearchParams(location.search).get("v") !== videoId ||
                        (root.hasAttribute("video-id") && root.getAttribute("video-id") !== videoId)) {
                        e.preventDefault();
                        return;
                    }
                    // Let the real timestamp handler decide whether and how to seek.
                    if (visible(entry.link)) {
                        e.preventDefault();
                        entry.link.click();
                    }
                });
                row.append(a);
                return row;
            }));
            list.scrollTop = scroll;
            panel.track();
            if (index >= 0) focus(entries[index]?.anchor || collapse);
        }
        if (targets.length !== panel.targets.length || targets.some((item,i)=>
            item.target !== panel.targets[i].target || item.name !== panel.targets[i].name)) {
            const index = [...actions.children].indexOf(before);
            panel.targets = targets;
            actions.replaceChildren(...targets.map(({name,target})=>button(name,()=>{
                if (view !== current || !visible(target) || !target.isConnected) return;
                const control = target.matches("button,a[href],[tabindex]") ? target :
                    all(target,"input:not(:disabled),a[href],button:not(:disabled),[tabindex='0']").find(visible);
                jump(control || target);
            },"jump")));
            if (index >= 0) focus(actions.children[index] || collapse);
        }
        if (before && (!before.isConnected || before === collapse && !hasPanel) &&
            document.activeElement === document.body) focus(view.path);
    }
})();
