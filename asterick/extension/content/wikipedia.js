// The navigator indexes the page in place. Reading, editing, citations and search
// remain in the original document. No article text leaves the content script.
(() => {
    "use strict";
    if (window !== top || window.AsterickWiki ||
        !/^[a-z][a-z0-9-]*(?:\.m)?\.wikipedia\.org$/.test(location.hostname)) return;

    const owned = "[data-asterick-owned]";
    const privateNodes = "input,select,textarea,form,[role=textbox],[contenteditable],dialog,[aria-modal=true]";
    const ignore = owned + "," + privateNodes + ",[hidden],[inert],[aria-hidden=true],.mw-editsection,.navbox,.metadata,nav";
    const all = (node, css) => Array.from(node.querySelectorAll(css));
    function text(node, limit = 120) {
        if (!node || node.closest(ignore) || node.querySelector(privateNodes + ",[hidden]")) return "";
        const str = node.innerText?.replace(/\s+/g, " ").trim() || "";
        return str.length <= limit ? str : str.slice(0, limit - 1) + "…";
    }
    // Trim only the local preview. Keep notes, pronunciation and links in the article.
    function excerpt(node) {
        if (!node || node.closest(ignore) || node.querySelector(privateNodes)) return "";
        const copy = node.cloneNode(true);
        for (const n of all(copy, "sup.reference,.mw-ref,.ext-phonos,.mw-editsection,style,script,.noprint,[hidden],[aria-hidden=true]")) n.remove();
        const str = copy.textContent.replace(/\s+/g," ").replace(/\s*\(\s*\)/g,"").replace(/\s+([,.;])/g,"$1").trim();
        if (str.length <= 260) return str;
        const cut = str.slice(0,260);
        const end = cut.lastIndexOf(". ");
        return end > 80 ? cut.slice(0,end+1) : cut.replace(/\s+\S*$/,"") + "…";
    }
    function chapterIcon(name) {
        const icon = document.createElementNS("http://www.w3.org/2000/svg","svg");
        icon.setAttribute("viewBox","0 0 48 48");
        icon.setAttribute("aria-hidden","true");
        const line = document.createElementNS(icon.namespaceURI,"path");
        const shapes = [
            [/geograph|climate|environment|भूगोल/i,"M3 38 17 13 30 38ZM24 26 32 14 46 38H30M13 21l4 3 4-3M36 5a4 4 0 1 0 .01 0"],
            [/populat|demograph|statistics|econom/i,"M6 40h36M10 34V23h6v11M21 34V13h6v21M32 34V6h6v28"],
            [/history|historical|इतिहास/i,"M5 17 24 6l19 11ZM6 41h36M9 36h30M12 22v10m8 0V22m8 0v10m8 0V22"],
            [/reference|source|link|reading/i,"M14 6h23v36H11a4 4 0 0 1 0-8h26M7 38V11a5 5 0 0 1 5-5M15 15h14m-14 7h10"]
        ];
        line.setAttribute("d",shapes.find(([pattern])=>pattern.test(name))?.[1] ||
            "M24 13Q14 7 4 10v27q10-3 20 3 10-6 20-3V10q-10-3-20 3v27M10 18l8 1m-8 6 8 1m12-7 8-1m-8 8 8-1");
        icon.append(line);
        return icon;
    }
    function el(tag, cls, content) {
        const item = document.createElement(tag);
        if (cls) item.className = "aw-" + cls;
        if (content) item.textContent = content;
        return item;
    }
    function button(label, action, cls = "button") {
        const b = el("button", cls, label);
        b.type = "button";
        b.addEventListener("click", action);
        return b;
    }
    let releaseFocus;
    function go(target) {
        releaseFocus?.();
        if (!target?.isConnected) return;
        for (let p = target.parentElement; p; p = p.parentElement) {
            if (p.matches("details:not([open])")) p.open = true;
        }
        const temp = !target.hasAttribute("tabindex") && target.tabIndex < 0;
        if (temp) target.tabIndex = -1;
        target.focus({preventScroll:true});
        if (temp) {
            releaseFocus = () => {
                target.removeEventListener("blur",releaseFocus);
                if (target.getAttribute("tabindex") === "-1") target.removeAttribute("tabindex");
                releaseFocus = null;
            };
            target.addEventListener("blur",releaseFocus,{once:true});
        }
        target.scrollIntoView({block:"start", behavior:"instant"});
    }

    function detect(path, changed, current) {
        const params = new URLSearchParams(location.search);
        const action = params.get("action") || "view";
        if (["diff","oldid","veaction","curid","preview","section","undo","useskin"].some(k => params.has(k)) ||
            document.body.matches(".ve-activated,.mw-editform,.action-edit,.action-submit") ||
            document.querySelector("#editform,.ve-ui-surface,.mw-diff")) return;
        // Keep history controls and discussions native. No revision or comment indexing.
        if (action === "history" || document.body.matches(".action-history")) {
            const history = document.querySelector("#mw-content-text #pagehistory");
            if (history && document.body.matches(".ns-0") && action === "history")
                return {root:history, type:"wiki-history", headings:[]};
            return;
        }
        if (action !== "view") return;
        if (location.hostname === "www.wikipedia.org" && path === "/") {
            const root = document.querySelector(".central-featured");
            if (root && document.querySelector("#search-form #searchInput")) {
                return {root, type:"wiki-portal", headings:[]};
            }
            return;
        }
        const main = document.querySelector("#mw-content-text");
        if (!main) return;
        const results = main.querySelector(".mw-search-results");
        if ((results || main.querySelector("#mw-search-top-table,.mw-search-form-wrapper")) && (/^\/wiki\/Special(%3A|:)Search$/i.test(path) ||
            (path === "/w/index.php" && (params.has("search") || params.get("title") === "Special:Search")) ||
            document.body.classList.contains("mw-special-Search"))) {
            return {root:results || main, type:results ? "wiki-search" : "wiki-start", headings:[]};
        }
        const title = document.querySelector("h1#firstHeading");
        const isCategory = document.body.matches(".ns-14") && main.querySelector("#mw-pages,#mw-subcategories");
        const isAllPages = document.body.matches(".mw-special-Allpages") && main.querySelector(".mw-allpages-chunk");
        if (title && (isCategory || isAllPages)) {
            return {root:main, title, type:"wiki-directory", headings:[]};
        }
        const articlePath = /^\/wiki\/.+/.test(path) || (path === "/w/index.php" && params.has("title") && document.body.matches(".ns-0"));
        if (!articlePath || document.body.matches(".mw-specialpage,.ns-special")) return;
        if (document.body.matches(".ns-1") && title && main.querySelector(".mw-parser-output")) {
            return {root:main, title, type:"wiki-talk", headings:[]};
        }
        const file = document.body.matches(".ns-6") && main.querySelector("#file");
        const guide = document.body.matches(".ns-12,.ns-100,.ns-4");
        if (!guide && !file && !document.body.matches(".ns-0") &&
            (/:|%3a/i.test(path) || document.body.matches("[class*='ns-']"))) return;
        const root = file || main.matches(".mw-parser-output") ? main :
            main.querySelector(".mw-parser-output:not(.mw-parser-output .mw-parser-output)");
        if (!root || !title || !root.getClientRects().length || root.closest(ignore) ||
            !(title.compareDocumentPosition(root) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
        const type = main.querySelector("#mp-topbanner") || document.body.matches(".page-Main_Page,.mw-mainpage")
            ? "wiki-home" : "wiki";
        if (current?.root === root && current.type === type && changed.length && changed.length < 32 &&
            changed.every(n => n !== document && (n.closest("sup.reference,.mw-editsection,img,.mw-references-wrap") ||
                (!root.contains(n) && !n.contains(root) && !n.closest("#firstHeading,#vector-toc,#toc"))))) {
            return {root, type};
        }
        const headings = all(root,"h2,h3").filter(h => !h.closest(ignore + ",table,aside,figure,.mw-collapsed") &&
            h.getClientRects().length && !h.querySelector(privateNodes));
        if (!file && !headings.length && !root.querySelector("p,table.wikitable,figure,ul,ol")) return;
        return {root, title, type, headings};
    }

    function imageURL(img) {
        if (!img || (img.hasAttribute("width") && Number(img.getAttribute("width")) < 65) ||
            img.closest(ignore + ",.flagicon,.icon,.mw-kartographer-map,.mw-ref") ||
            img.matches(".mwe-math-fallback-image-inline,.mwe-math-fallback-image-display") ||
            (img.width && img.width < 65) || (img.height && img.height < 40)) return "";
        try {
            const url = new URL(img.currentSrc || img.getAttribute("src") || "", location.href);
            // Reuse only thumbnails already referenced by the page.
            if (url.protocol === "https:" && /^(upload|thumb)\.wikimedia\.org$/.test(url.hostname) &&
                !url.username && !url.password && !/[?&](?:token|key|session)=/i.test(url.search)) return url.href;
        } catch { /* missing image */ }
        return "";
    }

    function indexPage({root, headings, type}) {
        const rows = [], media = [], tables = [];
        const add = (target, name, sub = false) => {
            const record = {target, name, sub, blurb:"", image:"", children:[]};
            rows.push(record);
            return record;
        };
        if (type === "wiki-directory") {
            const selector = ".mw-category-group li > a[href],.CategoryTreeItem a[href]:not(.CategoryTreeToggle),.mw-allpages-chunk > li > a[href]";
            for (const a of all(root,selector)) {
                if (a.origin !== location.origin || !a.getClientRects().length) continue;
                const name = text(a);
                if (!name) continue;
                const row = add(a,name);
                row.blurb = text(a.closest("#mw-pages,#mw-subcategories")?.querySelector("h2"));
                row.link = true;
            }
            return {rows,media,tables};
        }
        if (type === "wiki-search") {
            for (const heading of all(root,".mw-search-result-heading")) {
                // An alternate title can include a second link for the same hit.
                const a = heading.querySelector("a[href]");
                const name = text(a);
                if (!name) continue;
                const entry = add(a, name);
                const result = a.closest("li") || a.parentElement;
                entry.blurb = text(result.querySelector(".searchresult"), 260);
                entry.result = result;
                entry.image = imageURL(result.querySelector("img"));
            }
            return {rows, media, tables};
        }
        const disambiguation = root.querySelector("#disambigbox,.mw-disambig-page,.dmbox-disambig") ||
            document.body.matches(".mw-disambig,[class*='_disambiguation']");
        const selected = new Set(headings);
        let parent, entry;
        if (type !== "wiki-home" || !headings.length) {
            parent = entry = add(root, document.documentElement.lang === "mr" ? "परिचय" : "Overview");
        }
        const seen = new Set();
        for (const node of root.querySelectorAll("h2,h3,p,#file img,figure img,img.mw-file-element[width],.infobox img,.thumb img,.gallery img,.mp-contains-float img,table.wikitable")) {
            if (selected.has(node)) {
                const name = text(node.querySelector(".mw-headline") || node);
                if (!name) continue;
                const child = node.tagName === "H3" && !!parent;
                entry = add(node, name, child);
                if (child) parent.children.push(entry);
                else parent = entry;
            } else if (node.matches("table.wikitable") && !node.closest(ignore) && !node.querySelector(privateNodes)) {
                tables.push(node);
            } else if (!entry) {
                continue;
            } else if (node.tagName === "P") {
                if (!entry.blurb && !node.closest("table,figure,.hatnote,.shortdescription,.mw-empty-elt")) {
                    entry.blurb = excerpt(node);
                }
            } else if (node.tagName === "IMG" && media.length < 160) {
                const url = imageURL(node);
                if (!url || seen.has(url)) continue;
                seen.add(url);
                const figure = node.closest("figure,.thumb,.gallerybox");
                const caption = text(figure?.querySelector("figcaption,.thumbcaption,.gallerytext"), 300) ||
                    node.alt || node.closest("a")?.title || entry.name;
                media.push({url, node, caption});
                entry.image ||= url;
                parent.image ||= url;
            }
        }
        if (disambiguation) {
            for (const row of rows) {
                const list = row.target.closest(".mw-heading")?.nextElementSibling || row.target.nextElementSibling;
                if (list?.matches("ul,ol")) {
                    row.options = all(list,":scope > li > a:first-child").filter(a =>
                        a.origin === location.origin && a.pathname.startsWith("/wiki/") && !a.classList.contains("new"));
                    row.optionKey = row.options.map(a=>a.href+" "+a.textContent).join("\n");
                    if (row.options.length) row.blurb = "";
                }
            }
        }
        return {rows, media, tables};
    }

    // Keep the original table in place. Hiding a nonmatching row is reversible
    // even when MediaWiki moves the row during native sorting.
    function tableControl(table) {
        const tools = el("div","tools");
        tools.dataset.asterickOwned = "wiki-table";
        const label = text(table.caption) || "Data table";
        const expand = button("Expand table", () => {
            const wide = table.toggleAttribute("data-asterick-wide");
            expand.setAttribute("aria-pressed", String(wide));
            expand.textContent = wide ? "Fit table" : "Expand table";
            go(tools);
        });
        const filter = el("input","filter");
        filter.type = "search";
        filter.placeholder = "Filter rows";
        filter.setAttribute("aria-label", "Filter rows · " + label);
        const count = el("span","count");
        count.setAttribute("role","status");
        const hidden = new Set();
        const numbered = new Set();
        const reset = () => {
            hidden.forEach(row => row.removeAttribute("data-asterick-filtered"));
            hidden.clear();
            numbered.forEach(row => row.removeAttribute("data-asterick-number"));
            numbered.clear();
            count.textContent = "";
        };
        let timer;
        function apply() {
            reset();
            const q = filter.value.toLocaleLowerCase().trim();
            if (!q) return;
            let total = 0, position = 0;
            for (const body of table.tBodies) {
                for (const row of body.rows) {
                    if (!row.querySelector("td") || row.matches(".sortbottom") ||
                        row.querySelector(privateNodes)) continue;
                    total++;
                    // CSS counters normally renumber filtered tables from one.
                    // Capture positions in the current native sort order first.
                    const ranked = table.classList.contains("static-row-numbers") &&
                        !row.classList.contains("static-row-numbers-norank");
                    if (ranked) position++;
                    if (!row.textContent.toLocaleLowerCase().includes(q)) {
                        hidden.add(row);
                        row.setAttribute("data-asterick-filtered","");
                    } else if (ranked) {
                        row.setAttribute("data-asterick-number", String(position));
                        numbered.add(row);
                    }
                }
            }
            count.textContent = (total - hidden.size) + " of " + total;
        }
        filter.addEventListener("input", () => {
            clearTimeout(timer);
            timer = setTimeout(apply, 125);
        });
        tools.append(expand);
        if (!table.querySelector("tbody [rowspan]:not([rowspan='1'])")) {
            tools.append(filter, count);
        }
        // A site can clone the enhanced subtree on client-side navigation.
        // A copied toolbar has no event handlers and must be retired.
        if (table.previousElementSibling?.matches('[data-asterick-owned="wiki-table"]')) {
            table.previousElementSibling.remove();
            table.removeAttribute("data-asterick-wide");
            for (const row of table.querySelectorAll("[data-asterick-number]")) row.removeAttribute("data-asterick-number");
            for (const row of table.querySelectorAll("[data-asterick-filtered]")) row.removeAttribute("data-asterick-filtered");
            if (table.hasAttribute("data-asterick-tab")) table.removeAttribute("tabindex");
        }
        const focusable = !table.hasAttribute("tabindex");
        if (focusable) table.setAttribute("data-asterick-tab","");
        if (focusable) table.tabIndex = 0;
        table.before(tools);
        return {
            tools,
            refresh() { if (filter.value) apply(); },
            close() {
                clearTimeout(timer);
                table.removeAttribute("data-asterick-tab");
                reset();
                table.removeAttribute("data-asterick-wide");
                if (focusable && table.getAttribute("tabindex") === "0") table.removeAttribute("tabindex");
                tools.remove();
            }
        };
    }

    function nativeSearch() {
        const css = "#mw-search-top-table input[type=search],#searchInput,#search-form input[type=search],.vector-search-box input[type=search]";
        const inputs = all(document,css).filter(n => !n.disabled && n.getClientRects().length);
        const target = inputs.find(n => n.closest("#mw-search-top-table")) || inputs[0];
        if (target) go(target);
        else document.querySelector(".search-toggle,.minerva-search-form button")?.click();
    }

    function directory(shell) {
        const languages = new Map();
        const names = new Intl.DisplayNames(["en"],{type:"language"});
        for (const a of all(document,".central-featured-lang a[href],#js-lang-lists a[href]")) {
            try {
                const url = new URL(a.href);
                if (url.protocol !== "https:" || !/^[a-z][a-z0-9-]*\.wikipedia\.org$/.test(url.host) ||
                    url.username || url.password) continue;
                const code = url.hostname.split(".")[0];
                const label = (a.querySelector("strong") || a).textContent.trim();
                if (!label) continue;
                const terms = [code,label,a.title];
                try { terms.push(names.of(code)); } catch { /* legacy code */ }
                languages.set(code,{href:url.href,label,code,terms:terms.join(" ").toLowerCase()});
            } catch { /* malformed portal link */ }
        }
        if (!languages.size) return;
        const panel = el("div","languages");
        const field = el("input","filter");
        field.type = "search";
        field.placeholder = "Find a language, e.g. Marathi";
        field.setAttribute("aria-label","Find a Wikipedia language");
        const links = el("div","actions");
        const status = el("span","count");
        status.setAttribute("role","status");
        field.addEventListener("input", () => {
            const q = field.value.trim().toLowerCase();
            links.replaceChildren();
            const found = q ? [...languages.values()].filter(l => l.terms.includes(q)) : [];
            status.textContent = !q ? "" : found.length ? found.length+" found" : "No match. Try a language code.";
            for (const lang of found.slice(0,12)) {
                const link = el("a","jump",lang.label);
                link.href = lang.href;
                link.lang = lang.code;
                link.dir = "auto";
                links.append(link);
            }
            if (found.length>12) status.textContent = "12 of "+found.length+" · type more to narrow";
        });
        field.addEventListener("keydown",e => {
            if (!e.isComposing && e.key==="Enter" && links.childElementCount===1) links.firstElementChild.click();
        });
        panel.append(field,status,links);
        shell.append(panel);
    }

    function create(restore) {
        const shell = el("section","shell");
        shell.dataset.asterickOwned = "wiki";
        shell.setAttribute("aria-label", "Wikipedia Calm Focus");
        const bar = el("div","bar");
        const modes = el("div","modes");
        const body = el("div","body");
        const title = el("strong","brand","✦  Calm Focus");
        const toggle = button("Read", () => chooseMode("read"));
        const gallery = button("Visual chapters", () => chooseMode("gallery"));
        const map = button("Section map", () => chooseMode("map"));
        const reset = button("Restore original", restore, "restore");
        modes.append(gallery,map,toggle);
        bar.append(title,modes,reset);
        shell.append(bar,body);
        const finder = el("input","filter");
        finder.type = "search";
        finder.placeholder = "Find a section";
        finder.setAttribute("aria-label","Find a section");
        const deck = el("div","deck");
        const info = el("div","info");
        const actions = el("div","actions");
        const count = el("span","count");
        count.setAttribute("aria-live","polite");
        const previous = button("←", () => move(-1));
        const next = button("→", () => move(1));
        previous.setAttribute("aria-label","Previous group");
        next.setAttribute("aria-label","Next group");
        const pager = el("div","pager");
        pager.append(previous,count,next);
        const toolbar = el("div","toolbar");
        toolbar.append(finder,pager,actions);
        body.append(toolbar,deck,info);
        const tables = new Map();
        const hiddenHits = new Set();
        function clearHits() {
            hiddenHits.forEach(n => n.removeAttribute("data-aw-miss"));
            hiddenHits.clear();
        }
        const searchButton = button("Search Wikipedia",nativeSearch,"search");
        let mode = "gallery", selected, start = 0, model, page, dialog;
        const groups = 5;
        const back = button("↑ Calm Focus", () => go(shell), "back");
        back.dataset.asterickOwned = "wiki-back";
        back.hidden = true;
        const visibility = new IntersectionObserver(entries => {
            const box = entries.at(-1).boundingClientRect;
            back.hidden = box.bottom >= 0 || !shell.isConnected;
        });
        // Keep the return control outside the container that establishes the grid.
        document.body.append(back);
        visibility.observe(shell);
        const matches = () => {
            const q = finder.value.toLocaleLowerCase().trim();
            return model.rows.filter(r => q ? (r.result ? r.name+" "+r.blurb : r.name).toLocaleLowerCase().includes(q) : !r.sub);
        };
        function chooseMode(value) {
            mode = value;
            if (mode === "read") clearHits();
            body.hidden = value === "read";
            for (const [control,key] of [[gallery,"gallery"],[map,"map"],[toggle,"read"]]) {
                control.setAttribute("aria-pressed",String(value === key));
            }
            if (!body.hidden) draw();
        }
        function move(direction) {
            start += groups * direction;
            selected = null;
            draw();
        }
        finder.addEventListener("keydown", e => {
            if (e.isComposing || e.key !== "Enter" || !selected) return;
            e.preventDefault();
            go(selected.target);
        });
        finder.addEventListener("input", () => { start = 0; selected = null; draw(); });

        function showSources() {
            const notes = all(page.root,"ol.references > li,ol.mw-references > li");
            const indexed = notes.filter(n=>!n.closest(ignore) && !n.querySelector(privateNodes)).map(n => ({
                node:n, label:(n.querySelector(".reference-text,.mw-reference-text") || n).innerText.trim()
            }));
            const panel = el("dialog","viewer");
            panel.dataset.asterickOwned = "wiki-sources";
            panel.setAttribute("aria-label","Article sources");
            const field = el("input","filter");
            field.type = "search";
            field.placeholder = "Find a source or author";
            field.setAttribute("aria-label",field.placeholder);
            const tools = el("div","toolbar");
            const status = el("span","count");
            status.setAttribute("role","status");
            const list = el("div","sources");
            let start = 0;
            const prev = button("Previous", () => {start-=8; render();});
            const next = button("Next", () => {start+=8; render();});
            const close = button("Close", () => panel.close());
            tools.append(field,status,prev,next,close);
            function render() {
                const q = field.value.toLocaleLowerCase().trim();
                const hits = indexed.filter(item=>item.label.toLocaleLowerCase().includes(q));
                prev.disabled = start === 0;
                next.disabled = hits.length <= start+8;
                status.textContent = hits.length ? (start+1)+"–"+Math.min(start+8,hits.length)+" of "+hits.length : "No matching sources";
                list.replaceChildren();
                for (const item of hits.slice(start,start+8)) {
                    const label = item.label.length>230 ? item.label.slice(0,229)+"…" : item.label;
                    list.append(button(label || "View footnote", () => {
                        panel.close();
                        go(item.node);
                    }, "source"));
                }
                list.scrollTop = 0;
            }
            field.addEventListener("input", () => {start=0;render();});
            field.addEventListener("keydown", e => {
                if (e.key === "Escape" && !e.isComposing) {e.preventDefault(); panel.close(); return;}
                if (!e.isComposing && e.key === "Enter") list.firstElementChild?.click();
            });
            panel.append(tools,list);
            panel.addEventListener("close",()=>{panel.remove(); if (dialog===panel) dialog=null;});
            render();
            dialog = panel;
            document.body.append(panel);
            panel.showModal();
        }

        function showMedia(index) {
            if (!dialog) {
                dialog = el("dialog","viewer");
                dialog.dataset.asterickOwned = "wiki-media";
                dialog.setAttribute("aria-label","Article media");
                const viewer = dialog;
                viewer.addEventListener("close", () => { viewer.remove(); if (dialog===viewer) dialog=null; });
                document.body.append(dialog);
            }
            const item = model.media[index];
            const controls = el("div","toolbar");
            const frame = el("div","frame");
            const image = el("img","zoom");
            image.src = item.url;
            image.alt = item.caption;
            image.addEventListener("error", () => frame.replaceChildren("Preview unavailable. Open the original figure."));
            const size = button("Zoom in", () => {
                const zoomed = frame.classList.toggle("aw-zoomed");
                size.textContent = zoomed ? "Fit image" : "Zoom in";
            });
            frame.tabIndex = 0;
            frame.append(image);
            const close = button("Close", () => dialog.close());
            const step = d => showMedia((index + d + model.media.length) % model.media.length);
            dialog.onkeydown = e => {
                if (e.altKey || e.ctrlKey || e.metaKey || frame.classList.contains("aw-zoomed") || model.media.length<2) return;
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                    e.preventDefault();
                    step(e.key === "ArrowRight" ? 1 : -1);
                }
            };
            if (model.media.length > 1) controls.append(button("Previous", () => step(-1)),
                el("span","count",(index+1)+" / "+model.media.length), button("Next", () => step(1)));
            controls.append(size, button("Original figure", () => {dialog.close(); go(item.node);}), close);
            dialog.replaceChildren(controls, frame, el("p","caption",item.caption));
            if (!dialog.open) dialog.showModal();
            close.focus();
        }
        function preview(row) {
            selected = row;
            info.replaceChildren();
            if (!row) return;
            const copy = el("div","copy");
            const number = String(start + all(deck,"button").findIndex(b => b.getAttribute("aria-pressed") === "true") + 1).padStart(2,"0");
            copy.append(el("span","eyebrow",number + "  /  Selected preview"), el("strong","topic",row.name));
            if (row.blurb) copy.append(el("p","summary",row.blurb));
            if (row.options?.length) {
                const options = el("div","actions");
                for (const a of row.options) {
                    const link = el("a","jump",text(a));
                    link.href = a.href;
                    options.append(link);
                }
                copy.append(options);
            }
            if (row.children.length) {
                const links = el("div","actions");
                for (const child of row.children) links.append(button(child.name, () => go(child.target),"child"));
                copy.append(links);
            }
            copy.append(button(page.type === "wiki-search" ? "Go to result →" : row.link ? "Show in list →" : "Read section →",
                () => go(row.target),"primary"));
            info.append(copy);
            const index = row.image ? model.media.findIndex(m => m.url === row.image) : -1;
            if ((row.result || row.link) && row.target.origin === location.origin && row.target.protocol === "https:") {
                const link = el("a","jump",row.link ? "Open page" : "Open result");
                link.href = row.target.href;
                copy.append(link);
            }
            if (index >= 0) {
                const zoom = button("", () => showMedia(index), "thumb");
                const photo = el("img","preview");
                photo.alt = model.media[index].caption;
                photo.loading = "lazy";
                photo.addEventListener("error", () => zoom.remove());
                photo.src = row.image;
                zoom.append(photo,el("span","enlarge","Enlarge image"));
                info.append(zoom);
            }
        }

        // Use real measured centres so lines meet the buttons after zoom,
        // text wrapping and direction changes. The narrow layout is a list.
        function connect() {
            const svg = deck.querySelector("svg");
            if (!svg || !svg.getClientRects().length) return;
            const rect = svg.getBoundingClientRect();
            const centre = node => {
                const box = node.getBoundingClientRect();
                return [box.x - rect.x + box.width/2, box.y - rect.y + box.height/2];
            };
            const [cx,cy] = centre(deck.querySelector(".aw-hub"));
            const lines = all(deck,".aw-node").map(node => {
                const [x,y] = centre(node);
                const middle = (x + cx) / 2;
                const line = document.createElementNS(svg.namespaceURI,"path");
                line.setAttribute("d", "M "+x+" "+y+" C "+middle+" "+y+", "+middle+" "+cy+", "+cx+" "+cy);
                return line;
            });
            svg.replaceChildren(...lines);
        }
        const sizing = new ResizeObserver(connect);

        function draw() {
            sizing.disconnect();
            deck.replaceChildren();
            const list = matches();
            clearHits();
            if (page.type === "wiki-search" && finder.value.trim()) {
                const hits = new Set(list);
                for (const row of model.rows) {
                    if (!hits.has(row)) {
                        hiddenHits.add(row.result);
                        row.result.setAttribute("data-aw-miss","");
                    }
                }
            }
            if (start >= list.length) start = 0;
            const entries = list.slice(start,start+groups);
            previous.disabled = start === 0;
            next.disabled = start+groups >= list.length;
            count.textContent = list.length ? (start+1)+"–"+(start+entries.length)+" / "+list.length : "No matches";
            if (!entries.includes(selected)) selected = entries[0];
            deck.className = mode === "map" ? "aw-deck aw-map" : "aw-deck aw-gallery";
            if (entries.length === 0) {
                preview(null);
                const clear = button("Clear filter", () => {
                    finder.value = "";
                    draw();
                    finder.focus();
                });
                if (finder.value) info.append(el("span","note",page.type === "wiki-search" || page.type === "wiki-directory" ?
                    "No matching entries on this page." : "No matching sections."),clear);
                return;
            }
            if (mode === "map") {
                const hub = el("strong","hub",text(page.title,70).replace(/ \(disambiguation\)$/i,"") || (page.type === "wiki-search" ? "Results" : "Sections"));
                const lines = document.createElementNS("http://www.w3.org/2000/svg","svg");
                lines.setAttribute("aria-hidden","true");
                deck.append(lines, hub);
            }
            entries.forEach((row,i) => {
                const card = button("", () => {
                    for (const other of deck.querySelectorAll("button")) {
                        other.setAttribute("aria-pressed", String(other === card));
                    }
                    preview(row);
                },mode === "map" ? "node" : "tile");
                card.setAttribute("aria-pressed",String(row === selected));
                if (mode === "gallery") {
                    card.append(chapterIcon(row.name));
                    if (row.image) {
                        const image = el("img","photo");
                        if (/\.svg|[_.-](?:map|chart|diagram|graph)[_.-]/i.test(row.image)) {
                            card.classList.add("aw-figure");
                        }
                        image.alt = "";
                        image.loading = "lazy";
                        image.addEventListener("error", () => {
                            image.remove();
                            card.classList.remove("aw-figure");
                        });
                        image.src = row.image;
                        card.append(image);
                    }
                    card.append(el("span","number",String(start+i+1).padStart(2,"0")));
                }
                card.append(el("span","name",row.name));
                deck.append(card);
            });
            if (mode === "map") {
                sizing.observe(deck);
                for (const node of all(deck,".aw-node,.aw-hub")) sizing.observe(node);
            }
            preview(selected);
        }

        function update(state) {
            page = state;
            if (!shell.isConnected) {
                const spot = state.type === "wiki-portal" ? document.querySelector(".central-textlogo") : state.root;
                (spot || state.root).before(shell);
            }
            if (state.type === "wiki-talk" || state.type === "wiki-history") {
                body.hidden = modes.hidden = true;
                if (!shell.querySelector(".aw-search")) {
                    bar.insertBefore(searchButton,reset);
                    title.textContent = state.type === "wiki-talk" ? "✦  Discussion" : "✦  Revision history";
                }
                return;
            }
            if (state.type === "wiki-portal" || state.type === "wiki-start") {
                if (!shell.querySelector(".aw-search")) {
                    bar.insertBefore(searchButton,reset);
                    if (state.type === "wiki-portal") directory(shell);
                    else shell.append(el("p","hint",state.root.querySelector(".mw-search-nonefound") ?
                        "No results. Try fewer words or check the spelling." : "Enter a title or keywords in Wikipedia’s search field."));
                }
                modes.hidden = body.hidden = true;
                return;
            }
            finder.placeholder = state.type === "wiki-search" ? "Filter these results" : "Find a section";
            if (state.type === "wiki-directory") finder.placeholder = "Find a page in this list";
            finder.setAttribute("aria-label",finder.placeholder);
            const data = indexPage(state);
            if (state.type === "wiki-directory" && !data.rows.length) {
                modes.hidden = body.hidden = true;
                if (!shell.querySelector(".aw-search")) bar.insertBefore(searchButton,reset);
                model = null;
                return;
            }
            modes.hidden = false;
            for (const [table, control] of tables) {
                if (data.tables.includes(table) && control.tools.isConnected) control.refresh();
                else {control.close(); tables.delete(table);}
            }
            for (const table of data.tables) {
                if (!tables.has(table)) tables.set(table, tableControl(table));
            }
            data.hasSources = Boolean(state.root.querySelector("ol.references > li,ol.mw-references > li"));
            // Do not replace the active control on unrelated page mutations.
            if (model && data.hasSources === model.hasSources && ["rows","media","tables"].every(k => data[k].length === model[k].length) &&
                data.rows.every((r,i) => ["target","name","image","blurb","sub"].every(k => r[k] === model.rows[i][k])) &&
                data.rows.every((r,i) => (r.options?.length || 0) === (model.rows[i].options?.length || 0) &&
                    r.optionKey === model.rows[i].optionKey) &&
                data.media.every((m,i) => m.node === model.media[i].node && m.url === model.media[i].url && m.caption === model.media[i].caption) &&
                data.tables.every((t,i) => t === model.tables[i])) return;
            const active = document.activeElement;
            const focus = deck.contains(active) ? all(deck,"button").indexOf(active) : -1;
            selected = data.rows.find(r => r.target === selected?.target);
            dialog?.close();
            model = data;
            actions.replaceChildren();
            if (data.media.length) actions.append(button("Media · "+data.media.length, () => showMedia(0)));
            if (data.tables.length) {
                const select = el("select","select");
                select.setAttribute("aria-label","Jump to a data table");
                select.add(new Option("Tables · "+data.tables.length,""));
                data.tables.forEach((table,i) => select.add(new Option(text(table.caption,65) || "Table "+(i+1),String(i))));
                select.addEventListener("change", () => {
                    const target = tables.get(model.tables[Number(select.value)]);
                    if (target && select.value !== "") go(target.tools);
                    select.value = "";
                });
                actions.append(select);
            }
            if (data.hasSources) actions.append(button("Sources",showSources));
            if (state.type === "wiki-directory") {
                gallery.textContent = "Pages";
                map.textContent = "Page map";
                toggle.textContent = "List";
                actions.append(searchButton);
            }
            if (state.type === "wiki-search") {
                actions.append(searchButton);
                gallery.textContent = "Results";
                map.textContent = "Result map";
                toggle.textContent = "List";
            }
            chooseMode(mode);
            if (focus >= 0) (all(deck,"button")[focus] || finder).focus({preventScroll:true});
        }
        function close() {
            visibility.disconnect();
            back.remove();
            clearHits();
            dialog?.close();
            sizing.disconnect();
            releaseFocus?.();
            dialog?.remove();
            for (const control of tables.values()) control.close();
            tables.clear();
            if (shell.contains(document.activeElement)) {
                const target = page.title || document.querySelector("#searchInput");
                const had = target?.hasAttribute("tabindex");
                if (target && !had) target.tabIndex = -1;
                target?.focus({preventScroll:true});
                if (target && !had) target.removeAttribute("tabindex");
            }
            shell.remove();
        }
        return {update, close};
    }
    window.AsterickWiki = {detect, create};
})();
