/* One active template per top-level tab. Native controls always stay in place. */
(() => {
    "use strict";
    if (window !== top || window.AsterickSites) return;
    const host = location.hostname;
    const site = /^[a-z][a-z0-9-]*(?:\.m)?\.wikipedia\.org$/.test(host) ? "Wikipedia"
        : host === "timesofindia.indiatimes.com" ? "Times of India"
        : host === "www.irctc.co.in" ? "IRCTC" : "";
    if (!site) return;

    const all = (root, selector) => Array.from(root.querySelectorAll(selector));
    const visible = el => !!el && !el.closest('[hidden],[inert],[aria-hidden="true"],[data-asterick-owned]') &&
        el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
    function single(root, selector) {
        const matches = all(root, selector).filter(visible);
        return matches.length === 1 ? matches[0] : null;
    }

    // Track only our own attribute writes. A newer site value wins on teardown.
    function mark(node, key, value) {
        const name = "data-asterick-" + key;
        const before = node.getAttribute(name);
        if (before !== value) node.setAttribute(name, value);
        return () => {
            if (node.getAttribute(name) !== value) return;
            if (before === null) node.removeAttribute(name);
            else node.setAttribute(name, before);
        };
    }

    function owned(tag, name) {
        const element = document.createElement(tag);
        element.dataset.asterickOwned = name;
        return element;
    }

    // Hold the same visible line through a reflow, without editing the selection.
    function anchor() {
        if (scrollY < 8 || !["Wikipedia", "Times of India"].includes(site)) return;
        const y = Math.min(160, innerHeight / 3);
        const range = document.caretRangeFromPoint(innerWidth / 2, y);
        if (!range?.startContainer.parentElement?.closest("p,li,h2,h3,blockquote,[data-articlebody]")) return;
        const before = range.getBoundingClientRect().top;
        return () => {
            if (!range.startContainer.isConnected) return;
            const delta = range.getBoundingClientRect().top - before;
            if (Math.abs(delta) > 1) scrollBy({top: delta, behavior: "instant"});
        };
    }

    const detectors = {};
    let current, controller, observer, timer, frame, notify, restoreOriginal;
    const dirty = new Set();
    function dispose() {
        current?.cleanup?.();
        current?.unmark();
        current?.ungate();
        current = null;
    }
    function reconcile() {
        frame = 0;
        if (!controller) return;
        const changed = [...dirty];
        dirty.clear();
        let restore;
        try {
            const next = detectors[site]?.(location.pathname, changed);
            if (next?.root !== current?.root || next?.type !== current?.type) {
                restore = anchor();
                // A replacement may be a clone of the marked Wikipedia root.
                if (site === "Wikipedia" && current && next?.root !== current.root &&
                    next?.root.getAttribute("data-asterick-view") === current.type) {
                    next.root.removeAttribute("data-asterick-view");
                }
                dispose();
                if (next?.root.isConnected) {
                    current = {type: next.type, root: next.root, render: next.render,
                        path: location.pathname, unmark: mark(next.root, "view", next.type),
                        ungate: mark(document.documentElement, "calm", next.type)};
                }
            }
            if (current) current.cleanup = current.render?.(next) || current.cleanup;
        } catch {
            dispose();
        }
        restore?.();
        notify(current?.type || "");
    }

    function queue(root = document) {
        if (!controller) return;
        if (dirty.size < 32) dirty.add(root);
        if (timer || frame) return;
        timer = setTimeout(() => {
            timer = 0;
            frame = requestAnimationFrame(reconcile);
        }, 64);
    }

    function mutations(records) {
        if (site === "IRCTC" && current && privateRail()) {
            dispose();
            notify("");
        }
        for (const record of records) {
            const el = record.target.nodeType === 1 ? record.target : record.target.parentElement;
            if (!el || el.closest("#asterick-host,[data-asterick-owned],#movie_player,ytd-player,ytd-video-preview,[contenteditable],textarea")) continue;
            if (record.type === "characterData" && !el.closest("h2,h3,.mw-search-result-heading,#firstHeading")) continue;
            if (site === "Wikipedia" && record.type === "attributes" && record.attributeName === "class" &&
                el.closest("#vector-toc,#toc,.vector-header-container,.mw-editsection,.mw-references-wrap")) continue;
            if (record.type === "childList" && [...record.addedNodes, ...record.removedNodes]
                .every(n => n.nodeType === 1 && n.matches("[data-asterick-owned],#asterick-host"))) continue;
            queue(el);
            if (dirty.size === 32) break;
        }
    }

    window.AsterickSites = {
        site,
        get type() { return current?.type || ""; },
        setEnabled(enabled, callback, restore) {
            restoreOriginal = restore;
            if (enabled === !!controller) return;
            notify = callback;
            if (!enabled) {
                controller.abort();
                controller = null;
                observer.disconnect();
                clearTimeout(timer);
                cancelAnimationFrame(frame);
                timer = frame = 0;
                dirty.clear();
                const restore = anchor();
                dispose();
                restore?.();
                return;
            }
            controller = new AbortController();
            const signal = controller.signal;
            const hint = () => queue();
            for (const event of ["pageshow", "hashchange", "popstate", "asterick:page-scan-complete",
                "yt-navigate-finish", "fullscreenchange"]) window.addEventListener(event, hint, {signal});
            window.navigation?.addEventListener("currententrychange", () => {
                if (current && location.pathname !== current.path) {
                    dispose();
                    notify("");
                }
                queue();
            }, {signal});
            observer = new MutationObserver(mutations);
            observer.observe(document.documentElement, {subtree: true, childList: true,
                characterData: site === "Wikipedia", attributeFilter: ["id","hidden","aria-hidden","role",
                    "class","open","href","aria-modal","theater","fullscreen","miniplayer","active",
                    "is-shorts","page-subtype","type","formcontrolname","itemprop","data-articlebody",
                    ...(site === "IRCTC" ? ["style","name","aria-labelledby","aria-label","autocomplete"] : [])]});
            reconcile();
        }
    };

    detectors.Wikipedia = (path, changed) => {
        const next = window.AsterickWiki?.detect(path, changed, current);
        if (!next || !next.headings) return next;
        if (current?.root === next.root && current.type === next.type) return next;

        const contents = wikiContents();
        const explorer = window.AsterickWiki.create(() => restoreOriginal?.());
        let resetContents;
        function cleanup() {
            explorer.close();
            resetContents?.();
        }
        next.render = state => {
            if (state.headings) {
                try {
                    if (state.type === "wiki") resetContents = contents(state);
                    explorer.update(state);
                } catch (error) {
                    cleanup();
                    throw error;
                }
            }
            return cleanup;
        };
        return next;
    };

    function wikiContents() {
        let nav, list, toc, active, undo, spy;
        const entries = new Map();
        function update() {
            const items = [...entries.values()];
            const item = items.filter(i => i.heading.getBoundingClientRect().top <= 118).pop();
            if (item === active) return;
            undo?.();
            active = item;
            undo = item && markCurrent(item.link);
        }
        function markCurrent(link) {
            const clear = mark(link, "current", "");
            const added = !link.hasAttribute("aria-current");
            if (added) link.setAttribute("aria-current", "location");
            return () => {
                clear();
                if (added && link.getAttribute("aria-current") === "location") link.removeAttribute("aria-current");
            };
        }
        function reset() {
            if (nav?.contains(document.activeElement)) {
                const target = active?.heading || document.getElementById("firstHeading");
                if (target) {
                    const added = !target.hasAttribute("tabindex");
                    if (added) target.tabIndex = -1;
                    target.focus({preventScroll:true});
                    if (added) target.removeAttribute("tabindex");
                }
            }
            nav?.remove();
            nav = list = active = null;
            undo?.();
            spy?.disconnect();
            entries.clear();
        }
        return ({root, headings}) => {
            if (!headings) return reset;
            const native = document.querySelector("#vector-toc:has(a[href^='#']),#toc:has(a[href^='#']),nav[role=doc-toc]");
            const sections = [];
            for (const heading of headings) {
                const target = heading.id ? heading : heading.querySelector(".mw-headline[id]");
                if (!target || document.getElementById(target.id) !== target) continue;
                const text = (heading.querySelector(".mw-headline") || heading).innerText.trim();
                if (text) sections.push({target, heading, text});
            }
            if (toc !== native || (nav && (!nav.isConnected || sections.length < 3))) reset();
            toc = native;
            if (!toc && sections.length < 3) return reset;
            if (!toc && !nav) {
                nav = owned("details", "contents");
                nav.open = false;
                const summary = document.createElement("summary");
                summary.textContent = "Contents";
                list = document.createElement("nav");
                list.setAttribute("aria-label", "Article sections");
                nav.append(summary, list);
                root.before(nav);
            }
            const links = new Map();
            for (const a of toc?.querySelectorAll('a[href^="#"]') || []) {
                try { links.set(decodeURIComponent(a.hash.slice(1)), a); } catch { /* malformed anchor */ }
            }
            spy ||= new IntersectionObserver(update, {rootMargin: "-112px 0px 0px 0px"});
            const old = new Map(entries);
            entries.clear();
            for (const {target, heading, text} of sections) {
                const previous = old.get(heading);
                const link = toc ? links.get(target.id) : previous?.link || document.createElement("a");
                if (!link) continue;
                if (list) {
                    if (link.textContent !== text) link.textContent = text;
                    const href = "#" + encodeURIComponent(target.id);
                    if (link.getAttribute("href") !== href) link.setAttribute("href", href);
                    if (list.children[entries.size] !== link) list.insertBefore(link, list.children[entries.size] || null);
                }
                if (!previous) spy.observe(heading);
                entries.set(heading, previous?.link === link ? previous : {heading, link});
                old.delete(heading);
            }
            for (const {heading, link} of old.values()) {
                spy.unobserve(heading);
                if (list) link.remove();
            }
            update();
            return reset;
        };
    }

    detectors["Times of India"] = path => {
        if (/\/(?:videos?|photogallery|photos|scorecard|subscribe|login|account)(?:\/|$)/i.test(path)) return;
        const root = single(document, "main,[role=main]") ||
            (!document.querySelector("main,[role=main]") && single(document, "#toi-article-container"));
        if (!root) return;
        const headline = root.querySelector("h1,[itemprop=headline]");
        const updates = root.querySelectorAll('[itemprop=liveBlogUpdate]:has(time):has(p), article:has(time):has(p)');
        if (/liveblog/i.test(path) || root.querySelector("[itemprop=liveBlogUpdate]")) {
            if (visible(headline) && updates.length >= 2) return {root, type:"news-live"};
            return;
        }
        const bodies = all(root, '[data-articlebody="1"],[itemprop=articleBody],.article-body');
        if (bodies.length || /articleshow/i.test(path)) {
            const body = bodies.find(visible);
            const story = body?.closest("article,[role=article]") || root;
            if (!body || !visible(story.querySelector("h1,[itemprop=headline]")) ||
                !story.querySelector("time,[itemprop=datePublished],[itemprop=author],[rel=author],.byline") ||
                body.querySelectorAll("p,br,.id-r-component.br").length < 2) return;
            return {root, type:"news-story"};
        }
        if (root.querySelector("article p + p") || !root.querySelector("section h2,section h3")) return;
        const destinations = new Set();
        for (const a of root.querySelectorAll("section a[href*='/articleshow/']")) {
            if (a.hostname !== host || !visible(a) || !(a.closest("h2,h3,h4") || a.querySelector("h2,h3,h4"))) continue;
            destinations.add(a.pathname);
            if (destinations.size >= 3) return {root, type:path === "/" ? "news-home" : "news-section"};
        }
    };


    function privateRail() {
        const sensitive = 'dialog[open],[aria-modal=true],[role=dialog],app-login,app-captcha,app-passenger-input,' +
            'input[type=password],input[autocomplete="one-time-code"],[autocomplete^="cc-"],[id*="captcha" i],iframe[src*="captcha" i]';
        return all(document,sensitive).some(visible);
    }

    detectors.IRCTC = path => {
        if (privateRail() || (location.hash && !/^#[\w-]*$/.test(location.hash)) ||
            /passenger|login|captcha|otp|payment|reservation/i.test(location.search + location.hash)) return;
        if (/^\/nget\/train-search\/?$/.test(path)) {
            const forms = all(document,"form").filter(form => {
                if (!visible(form) || !visible(form.querySelector("button[type=submit],input[type=submit],button.search_btn"))) return false;
                const journey = form.closest("app-jp-input,app-train-search");
                if (!journey && !form.closest("main,[role=main]") && !form.querySelector("p-autocomplete")) return false;
                // PrimeNG can put the semantic ID, label and formControlName on
                // different wrappers. Count actual linked inputs, never wrappers.
                const control = (key, selector) => {
                    const identity = '[formcontrolname="' + key + '" i],[name="' + key + '" i],#' + key +
                        (key === "journeyDate" ? ",#jDate" : "");
                    const inputs = all(form,selector).filter(input => {
                        if (input.form !== form || !visible(input)) return false;
                        const field = input.closest(identity);
                        if (!field || !form.contains(field)) return false;
                        const widget = input.closest("p-autocomplete,p-calendar,p-datepicker");
                        const floatLabel = widget?.parentElement;
                        return input.labels?.length || input.hasAttribute("aria-label") ||
                            document.getElementById(input.getAttribute("aria-labelledby")) ||
                            widget?.hasAttribute("aria-label") ||
                            (floatLabel?.querySelector(":scope > label") && floatLabel.querySelectorAll("input:not([type=hidden])").length === 1) ||
                            (journey && widget && widget.matches(identity) && input.hasAttribute("placeholder"));
                    });
                    return inputs.length === 1 ? inputs[0] : null;
                };
                const station = 'input[role=combobox],input[aria-autocomplete],p-autocomplete input';
                const from = control("origin",station);
                const to = control("destination",station);
                return from && to && from !== to && control("journeyDate","input");
            });
            if (forms.length === 1) return {root:forms[0],type:"rail-search"};
        }
        if (/^\/nget\/booking\/train-list\/?$/.test(path)) {
            const root = single(document, "app-train-list");
            if (!root) return;
            const groups = all(root,"app-train-avl-enq").filter(visible);
            if (groups.length < 2 || !groups.every(group =>
                !group.querySelector("app-train-avl-enq") &&
                group.querySelectorAll(".train-heading,[itemprop=trainName]").length === 1 &&
                group.querySelectorAll(".time,time").length >= 2 &&
                group.querySelector("app-train-avl, .link, .availability, table, [role=status]"))) return;
            return {root,type:"rail-list"};
        }
    };
})();
