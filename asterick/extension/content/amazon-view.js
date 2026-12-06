/* Search-results renderer. Amazon owns the underlying page and all destinations. */
(() => {
    "use strict";
    if (window.AsterickAmazonView || !/^(www\.)?amazon\.(in|com)$/.test(location.hostname)) return;
    const productPage = () => /\/(?:dp|gp\/product)\/[A-Z0-9]{10}(?:\/|$)/i.test(location.pathname);
    const supported = () => productPage() || /^\/s(?:\/|$)/.test(location.pathname);
    const key = "asterickAmazonResultsView";
    let enabled = false;
    let host, root, dialog, signature;
    let revision = 0;
    let productToolbar;

    function closeProduct() {
        document.documentElement.classList.remove("asterick-product-glass");
        productToolbar?.remove();
        productToolbar = null;
    }

    function showProduct() {
        if (productToolbar?.isConnected) return;
        if (!document.querySelector("#productTitle")) return;
        document.documentElement.classList.add("asterick-product-glass");
        productToolbar = make("div");
        productToolbar.dataset.asterickOwned = "";
        productToolbar.id = "asterick-product-toolbar";
        const button = make("button", "Asterick · Original view");
        button.type = "button";
        button.onclick = () => preference(false);
        productToolbar.append(button);
        document.body.append(productToolbar);
    }

    function closeView() {
        dialog?.close();
        host?.remove();
        host = root = dialog = signature = null;
    }

    async function preference(value) {
        ++revision;
        await chrome.storage.local.set({ [key]: value });
        enabled = value;
        refresh();
    }

    window.AsterickAmazonView = {
        state: () => ({ supported: supported(), enabled }),
        disable: () => preference(false)
    };

    function make(tag, text) {
        const node = document.createElement(tag);
        if (text) node.textContent = text;
        return node;
    }

    function searchDestination(raw) {
        if (!raw) return "";
        const url = new URL(raw, location.href);
        return url.origin === location.origin && /^\/s(?:\/|$)/.test(url.pathname) ? url.href : "";
    }

    function links(selector) {
        const entries = new Map();
        for (const anchor of document.querySelectorAll(selector)) {
            const href = searchDestination(anchor.href);
            const label = (anchor.getAttribute("aria-label") || anchor.textContent).trim();
            if (href && label && !entries.has(href)) entries.set(href, label);
        }
        return [...entries];
    }

    function mount() {
        host = make("div");
        host.dataset.asterickOwned = "";
        root = host.attachShadow({ mode: "open" });
        // All HTML here is static. Site-provided strings are assigned via DOM properties.
        root.innerHTML = `<style>
dialog  { box-sizing:border-box; position:fixed; inset:0; margin:0; width:100%; height:100%; max-width:none; max-height:none; border:0; padding:0; overflow:auto; overscroll-behavior:contain; color:#fff6fc; color-scheme:dark; background:radial-gradient(ellipse at 84% 7%,#66354f 0,transparent 40%),radial-gradient(ellipse at 5% 28%,#422c4b 0,transparent 42%),#151219; font:16px/1.45 "Segoe UI",Arial,sans-serif}

#active { display:flex; flex-wrap:wrap; gap:8px }
#active a { border-radius:24px; background:#483347; margin-bottom:12px }
dialog::backdrop { background:#151219}
* { box-sizing:border-box}
main { max-width:1440px; margin:auto; padding:clamp(16px,3vw,48px)}
header,section,.bar,form { display:flex; align-items:center; gap:12px}
header { flex-wrap:wrap; padding:12px 18px; border-radius:30px; background:#332731df; border:1px solid #ffffff35; backdrop-filter:blur(18px)}
.brand { display:flex; align-items:center; gap:8px; font-size:20px; letter-spacing:-.04em}
.brand b { color:#ffc7e3; font-size:30px}
form { margin:auto; flex:1; max-width:620px}
input,button,select,summary { font:inherit; color:inherit; border-radius:24px; border:1px solid #ffffff3b; padding:8px 14px; background:#3b303d}
input { width:100%; min-width:0; background:#1f1a23}
button,select,summary { cursor:pointer}
form button { background:#f3c9dd; color:#291523}
.bar { justify-content:space-between; flex-wrap:wrap; margin:32px 0 18px}
h1 { font-size:clamp(28px,4vw,52px); letter-spacing:-.045em; line-height:1.08; margin:0; overflow-wrap:anywhere}
details { position:relative}
#filters { position:absolute; z-index:1; top:100%; right:0; background:#312532; border:1px solid #785b70; border-radius:18px; padding:10px; width:min(300px,85vw); max-height:50vh; overflow:auto}
nav a { display:block; padding:8px; color:#ffe3ef}
.grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(100%,235px),1fr)); gap:20px}
.card { display:flex; flex-direction:column; isolation:isolate; border:1px solid #ffffff32; border-radius:24px; overflow:hidden; text-decoration:none; color:inherit; background:linear-gradient(145deg,#514151cc,#241d29); box-shadow:0 12px 32px #0c071524}
.card:hover { border-color:#d4a4c3}
.media { height:210px; position:relative; background:#f5f2f4; padding:16px}
.media img { width:100%; height:100%; object-fit:contain; mix-blend-mode:multiply}
.media small { position:absolute; bottom:10px; left:12px; border-radius:20px; background:#36283a; color:white; padding:3px 10px}
.info { padding:18px; display:grid; gap:8px}
.info h2 { margin:0; font-size:18px; font-weight:550; line-height:1.35; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden}
.card:focus-visible h2, .card:hover h2 { display:block }
.info strong { font-size:22px}
.info span { color:#f3d3df; font-size:14px}
#pages { display:flex; flex-wrap:wrap; gap:8px; margin:24px 0}
:focus-visible { outline:3px solid #ffda82; outline-offset:-3px}
[hidden] { display:none}
@media(max-width:650px) { header { border-radius:20px; justify-content:space-between}
form { order:1; flex-basis:100%}
.bar { align-items:flex-start; flex-direction:column}
#filters { right:auto; left:0}
.grid { gap:14px}
.media { height:240px}
}
</style>
          <dialog aria-labelledby="heading">
            <main>
              <header><strong class="brand"><b aria-hidden="true">✳</b> Asterick</strong>
                <form role="search"><input aria-label="Search Amazon" name="k" required type="search">
                  <button>Search</button></form><button id="original">Original view</button>
              </header>
              <div class="bar"><h1 id="heading"></h1>
                <section aria-label="Result controls"><details><summary>Filters</summary><nav id="filters" aria-label="Amazon filters"></nav></details>
                <label id="sortWrap">Sort <select aria-label="Sort results"></select></label></section></div>
              <nav id="active" aria-label="Remove active filters"></nav><div class="grid"></div><nav id="pages" aria-label="Results pages"></nav>
            </main>
          </dialog>`;
        dialog = root.querySelector("dialog");
        const form = root.querySelector("form");
        form.action = new URL("/s", location.origin).href;
        form.onsubmit = event => {
            const native = document.querySelector("#twotabsearchtextbox");
            if (!native?.form) return;
            event.preventDefault();
            native.value = form.elements.k.value;
            native.dispatchEvent(new Event("input", { bubbles: true }));
            native.form.requestSubmit();
        };
        root.querySelector("#original").onclick = () => preference(false);
        dialog.oncancel = event => { event.preventDefault(); preference(false); };
        root.querySelector("select").onchange = event => {
            const original = document.querySelector("#s-result-sort-select");
            if (!original) return;
            original.value = event.target.value;
            original.dispatchEvent(new Event("change", { bubbles: true }));
        };
        document.body.append(host);
        dialog.showModal();
    }

    function card(record) {
        const item = record.amazon;
        const link = make("a");
        link.className = "card";
        link.href = item.canonicalProductUrl;
        link.dataset.id = record.componentId;
        const media = make("div");
        media.className = "media";
        if (item.imageUrl) {
            const img = make("img");
            img.src = item.imageUrl;
            img.alt = "";
            img.loading = "lazy";
            media.append(img);
        }
        if (item.sponsoredStatus !== "not-detected") {
            media.append(make("small", item.sponsored ? "Sponsored" : "Possible sponsored placement"));
        }
        const info = make("div");
        info.className = "info";
        info.append(make("h2", item.displayTitle || item.title));
        if (item.priceText) info.append(make("strong", item.priceText));
        if (item.ratingText) info.append(make("span", "★ " + item.ratingText + (item.reviewCountText ? " · " + item.reviewCountText : "")));
        link.append(media, info);
        return link;
    }

    function showLinks(id, entries) {
        const nav = root.getElementById(id);
        nav.replaceChildren(...entries.map(([href, label]) => {
            const a = make("a", label);
            a.href = href;
            return a;
        }));
    }

    function refresh() {
        if (enabled && productPage()) {
            closeView();
            showProduct();
            return;
        }
        if (productToolbar) closeProduct();
        const report = window.__ASTERICK_PAGE_SCANNER__?.getLastReport();
        if (!enabled || !supported() || !report) { closeView(); return; }
        const products = report.components.filter(c => c.role === "product-card" && (c.amazon.displayTitle || c.amazon.title) &&
            c.amazon.canonicalProductUrl?.startsWith(location.origin + "/dp/")).sort((a,b) => a.cardIndex - b.cardIndex);
        if (!products.length) { closeView(); return; }
        const filters = links("#s-refinements a[href], #leftNav a[href]");
        const selected = links("#s-refinements a:has(input:checked), #s-refinements a:has(.a-checkbox-checked), #s-refinements a[aria-checked='true']");
        const pages = links(".s-pagination-strip a[href]");
        const sort = document.querySelector("#s-result-sort-select");
        const options = Array.from(sort?.options || [], o => [o.value, o.text, o.selected]);
        const query = document.querySelector("#twotabsearchtextbox")?.value || new URL(location.href).searchParams.get("k") || "";
        const next = JSON.stringify([query, products.map(p => [p.componentId, p.amazon]), filters, selected, pages, options]);
        if (host?.isConnected && next === signature) return;
        const opening = !host?.isConnected;
        if (opening) mount();
        signature = next;
        const focused = root.activeElement;
        const input = root.querySelector("input");
        if (opening || focused !== input) input.value = query;
        root.getElementById("heading").textContent = query || "Search results";
        root.querySelector(".grid").replaceChildren(...products.map(card));
        showLinks("filters", filters);
        showLinks("active", selected.map(([url, label]) => [url, "Remove " + label]));
        root.querySelector("details").hidden = !filters.length;
        showLinks("pages", pages);
        root.querySelector("select").replaceChildren(...options.map(([value, label, selected]) => new Option(label, value, selected, selected)));
        root.getElementById("sortWrap").hidden = !options.length;
        if (focused && !focused.isConnected) {
            const replacement = [...root.querySelectorAll("a")].find(a => focused.dataset.id ? a.dataset.id === focused.dataset.id : a.href === focused.href);
            (replacement || input).focus({ preventScroll: true });
        }
    }

    window.addEventListener("asterick:page-scan-complete", refresh);
    window.addEventListener("pageshow", refresh);
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes[key]) {
            ++revision;
            enabled = Boolean(changes[key].newValue);
            refresh();
        }
    });
    chrome.runtime.onMessage.addListener((message, sender, reply) => {
        if (message.type !== "ASTERICK_AMAZON_VIEW") return false;
        preference(Boolean(message.enabled)).then(() => reply({
            success: true,
            message: !enabled ? "Original view restored." : dialog || productToolbar ? "Amazon shopping view enabled." : "Waiting for supported Amazon content."
        })).catch(error => reply({ success: false, error: error.message }));
        return true;
    });
    chrome.storage.local.get(key).then(prefs => {
        if (revision) return;
        enabled = Boolean(prefs[key]);
        refresh();
    });
})();
