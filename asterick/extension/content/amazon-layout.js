/* Adapt native page bodies. Amazon continues to own links, forms and widget state. */
(() => {
    "use strict";
    if (window.AsterickAmazonLayout || !/^(www\.)?amazon\.(in|com)$/.test(location.hostname)) return;

    const paySelector = ".top-desktop:has(.slot-desktop-card, #onep-instrument-widget)";
    const catalogSelector = ".octopus-page-style, #brixlayer-page-content, #zg, #slots-container, .alm-storefront-outside-desktop-zones, .sns-page-content";
    const directorySelector = "main, [role=main], #a-page, #wishlist-page, #ordersContainer, #checkoutDisplayPage, #sc-retail-cart-container";
    const excluded = "header, footer, nav, [role=navigation], #navbar, #navFooter, #nav-access, #nav-assist, #rhf, #hmenu-container, #nav-flyout-anchor, [data-asterick-owned], [role=dialog], .a-popover, [role=tablist], form, [hidden], .aok-hidden";
    const transport = ".a-carousel-container, [aria-roledescription=carousel], [class*=carousel i], [class*=scroller i], [class*=slider i]";
    const directoryMark = "data-asterick-directory";
    let controls, payRoot, catalogBar, categorySignature, filterButton;
    let directories = new Set();
    const text = node => node?.textContent.trim().replace(/\s+/g, " ") || "";
    const element = (tag, className) => Object.assign(document.createElement(tag), {className});

    function clearPay() {
        payObserver.disconnect();
        payRoot?.querySelectorAll("[data-asterick-filtered]").forEach(n => n.removeAttribute("data-asterick-filtered"));
        controls?.remove();
        controls = payRoot = null;
    }

    function filterPay() {
        const query = controls.querySelector("input").value.trim().toLocaleLowerCase();
        let count = 0;
        for (const group of payRoot.querySelectorAll(".dashboard-icon-container-desktop-new")) {
            const heading = text(group.querySelector(".regular-slot-header-desktop")).toLocaleLowerCase();
            let matches = 0;
            const cards = group.querySelectorAll(".slot-desktop-card");
            for (const card of cards) {
                const match = !query || heading.includes(query) || text(card).toLocaleLowerCase().includes(query);
                card.toggleAttribute("data-asterick-filtered", !match);
                if (match) matches++;
            }
            group.toggleAttribute("data-asterick-filtered", Boolean(query && cards.length && !matches));
            count += matches;
        }
        const feedback = controls.querySelector("output");
        feedback.textContent = query ? (count ? count + (count === 1 ? " service" : " services") : "No matching services") : "";
    }
    const payObserver = new MutationObserver(filterPay);

    function preparePay(root) {
        if (root === payRoot && controls?.isConnected) return;
        clearPay();
        payRoot = root;
        controls = element("div", "asterick-pay-tools");
        controls.dataset.asterickOwned = "";
        const label = element("label", "asterick-pay-search");
        const input = document.createElement("input");
        input.type = "search";
        input.placeholder = "Find a payment service";
        input.setAttribute("aria-label", input.placeholder);
        input.addEventListener("input", filterPay);
        label.append(input);
        controls.append(label, document.createElement("output"));
        const banner = root.parentElement.querySelector(".apay-sticker-desktop-root");
        if (banner) banner.append(controls);
        else root.before(controls);
        payObserver.observe(root, {childList: true, characterData: true, subtree: true});
    }

    function catalogName(root) {
        if (root.id === "zg") return text(root.querySelector("#zg_banner_text")) || document.title.split(":")[0];
        const current = new URL(location.href);
        const sameDepartment = Array.from(document.querySelectorAll("#nav-xshop a[href]")).find(a => {
            const url = new URL(a.href);
            return url.origin === current.origin && url.searchParams.get("node") === current.searchParams.get("node")
                && (url.pathname.replace(/\/$/, "") === current.pathname.replace(/\/$/, "") || current.searchParams.has("node"));
        });
        return text(sameDepartment) || text(root.querySelector("h1:not(.a-offscreen)")) || document.title.replace(/^Amazon\.\w+:\s*/i, "").split(/[:|–—]/)[0].trim();
    }

    function collectCategories(root) {
        const entries = new Map();
        const candidates = root.querySelectorAll(".sl-sobe-carousel a[href]:has(img), #s-refinements [aria-labelledby='n-title'] a[href], #zg-left-col a[href]");
        for (const link of candidates) {
            const label = text(link) || link.querySelector("img")?.alt?.trim();
            if (!label || label.length > 55 || !/\p{L}/u.test(label) || entries.has(label)) continue;
            if (link.origin !== location.origin || !/^\/(?:b|s|l|gp\/(?:bestsellers|new-releases))(?:\/|$)/i.test(link.pathname)) continue;
            const inFilterPanel = filterButton && filterButton.nextElementSibling?.contains(link);
            if ((!inFilterPanel && !link.getClientRects().length) || link.querySelector(".apb-browse-back-arrow-icon")) continue;
            const photo = link.querySelector("img");
            entries.set(label, [label, link.href, photo?.currentSrc || photo?.src || ""]);
            if (entries.size === 8) break;
        }
        return entries.size >= 3 ? [...entries.values()] : [];
    }

    function prepareCatalog(root) {
        if (!root) { catalogBar?.remove(); catalogBar = null; return; }
        const name = catalogName(root);
        const sections = new Map();
        for (const h of root.querySelectorAll("h2, .a-carousel-heading, [role=heading][aria-level='2']")) {
            const label = text(h);
            if (!label || label.length > 100 || sections.has(label) || h.closest("a, #s-refinements, .a-carousel-card, [data-asin], .a-offscreen, [hidden]") || !h.getClientRects().length) continue;
            sections.set(label, h);
        }
        const categories = collectCategories(root);
        if (!name || (sections.size < 2 && !categories.length)) { catalogBar?.remove(); catalogBar = null; return; }
        if (!catalogBar || catalogBar.nextElementSibling !== root) {
            catalogBar?.remove();
            catalogBar = element("nav", "asterick-catalog-nav");
            catalogBar.setAttribute("aria-label", "Sections on this page");
            catalogBar.dataset.asterickOwned = "";
            const select = document.createElement("select");
            select.setAttribute("aria-label", "Jump to a section");
            catalogBar.append(document.createElement("strong"), select, element("div", "asterick-category-links"));
            categorySignature = null;
            root.before(catalogBar);
        }
        const select = catalogBar.querySelector("select");
        select.hidden = sections.size < 2;
        const next = JSON.stringify(categories);
        if (categorySignature !== next) {
            categorySignature = next;
            catalogBar.lastElementChild.replaceChildren(...categories.map(([label, href, source]) => {
                const link = document.createElement("a");
                link.href = href;
                if (source) {
                    const img = document.createElement("img");
                    img.src = source;
                    img.alt = "";
                    link.append(img);
                }
                link.append(label);
                return link;
            }));
        }
        const labels = [...sections.keys()];
        const title = root.id === "zg" && categories.length ? "Browse departments" : name;
        if (catalogBar.firstChild.textContent !== title) catalogBar.firstChild.textContent = title;
        if (select.length !== labels.length + 1 || labels.some((s, i) => select.options[i + 1].text !== s)) {
            select.replaceChildren(new Option("Jump to a section", ""), ...labels.map(label => new Option(label, label)));
        }
        select.onchange = () => {
            const target = sections.get(select.value);
            if (!target) return;
            // Keyboard users continue from the section they chose.
            if (!target.hasAttribute("tabindex")) {
                target.tabIndex = -1;
                target.addEventListener("blur", () => target.removeAttribute("tabindex"), {once:true});
            }
            target.focus({preventScroll: true});
            target.scrollIntoView({block: "start"});
            select.selectedIndex = 0;
        };
    }

    function prepareDepartmentFilters(catalog) {
        const refinements = catalog && catalog.querySelector(".apb-browse-left-nav #s-refinements");
        if (!refinements || !refinements.querySelector("a[href], input, select")) {
            filterButton?.remove();
            filterButton = null;
            return;
        }
        if (filterButton?.nextElementSibling === refinements) return;
        filterButton?.remove();
        filterButton = element("button", "asterick-department-filters");
        filterButton.type = "button";
        filterButton.textContent = "Shopping filters";
        filterButton.dataset.asterickOwned = "";
        filterButton.setAttribute("aria-controls", refinements.id);
        filterButton.setAttribute("aria-expanded", "false");
        filterButton.addEventListener("click", event => {
            const button = event.currentTarget;
            button.setAttribute("aria-expanded", String(button.getAttribute("aria-expanded") !== "true"));
        });
        refinements.before(filterButton);
    }

    // Recognise directories by their contents, including unfamiliar department and help templates.
    // A grid is appropriate only for flat lists of independent image or text links.
    function markDirectories(root) {
        const next = new Set();
        if (root) {
            for (const group of root.querySelectorAll("ul, ol, [role=list], .a-row:has(.ya-card), [class*=grid i]:has(> a)")) {
                if (group.closest(excluded + ", " + transport + ", .ya-card-row, #s-refinements, #zg-left-col, #leftNav, #dp, #dp-container, #navbar-main, #nav-subnav, #nav-top, #shortcut-menu")) continue;
                if (!group.getClientRects().length) continue;
                const children = Array.from(group.children).filter(n => !n.matches("script, style, template"));
                if (children.length < 2 || children.length > 120 || !children.every(n => n.matches("li, [role=listitem], a[href], :has(.ya-card)"))) continue;
                if (children.some(n => n.querySelector("ul, ol, input, select, button, form, [role=button]"))) continue;
                if (!children.every(n => n.matches("a[href]") || n.querySelectorAll("a[href]").length === 1)) continue;
                if (!group.querySelector("img, .ya-card") && !group.closest("main, [role=main], .help-content, #help")) continue;
                next.add(group);
                if (!group.hasAttribute(directoryMark)) group.setAttribute(directoryMark, "");
            }
        }
        for (const n of directories) if (!next.has(n)) n.removeAttribute(directoryMark);
        directories = next;
    }

    window.AsterickAmazonLayout = {
        refresh(enabled) {
            const pay = enabled && document.querySelector(paySelector);
            if (pay) preparePay(pay);
            else if (payRoot) clearPay();
            const catalog = enabled && !pay && document.querySelector(catalogSelector);
            prepareCatalog(catalog);
            prepareDepartmentFilters(catalog);
            const root = enabled && !pay && !/^\/s(?:\/|$)/.test(location.pathname)
                && (catalog || document.querySelector(directorySelector));
            markDirectories(root);
        }
    };
})();
