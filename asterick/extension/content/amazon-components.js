/* Amazon Pay and Books render interactive controls inside nested web components. */
(() => {
    "use strict";
    if (window.AsterickAmazonComponents || !/^(www\.)?amazon\.(in|com)$/.test(location.hostname)) return;

    const hosts = ".hydrated, bds-render-context-provider, bds-carousel, bds-carousel-item, tag-pill, bds-card-header, bds-unified-book-faceout, bds-book-cover-image, bds-book-price";
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
        :host(tux-card) .tux-card {
            background: #fffdfb !important; border: 1px solid #d9cadc !important;
            border-radius: 16px !important; box-shadow: 0 5px 16px #4028420d;
        }
        :host(tux-button) .tux-button.primary:not(.disabled, [disabled], [aria-disabled=true]) {
            background: #553954 !important; border-color: #553954 !important;
            color: #fff9fd !important; border-radius: 12px !important; min-height: 44px;
        }
        :host(tux-input) .inputwrapper { border-radius: 12px !important; background: #fffdfb !important; }
        :host(tux-link) .tux-link { color: #704472 !important; text-decoration: underline; text-underline-offset: 3px; }
        :host(payui-image-carousel) .card-border { max-width: 100%; height: auto; border-radius: 14px; }
        :host(bds-unified-book-faceout) .unified-book-faceout {
            box-sizing: border-box; padding: 12px !important; border: 1px solid #d9cadc;
            border-radius: 16px; background: linear-gradient(145deg,#fffdfb,#f2eaf3);
        }
        :host(bds-unified-book-faceout) .ubf-metadata { padding-top: 8px; }
        @media (min-width: 900px) {
            :host(bds-unified-book-faceout) { display: block; width: 292px; }
            :host(bds-unified-book-faceout) .unified-book-faceout.standardV2 {
                width: 292px !important; display: grid; grid-template-columns: 138px minmax(0,1fr);
                gap: 12px; align-items: center;
            }
            :host(bds-unified-book-faceout) .cover-image-link {
                display: block; width: 138px; max-width: 100%; min-width: 0; overflow: hidden;
            }
            :host(bds-unified-book-faceout) .ubf-metadata { min-width: 0; padding: 8px 0; }
            :host(bds-star-rating) .starRatingLink {
                display: inline-flex; flex-wrap: wrap; align-items: center; max-width: 100%; column-gap: 3px;
            }
            :host(bds-book-cover-image) :is(.coverImageWrapper.fixedHeight, picture.fixedHeight, .coverImage) {
                display: block; width: 100% !important; min-width: 0 !important; height: 180px !important; object-fit: contain !important;
            }
        }
        :host(bds-book-cover-image) .coverImage { border-radius: 5px; }
        :host(bds-card-header) .header-text { font-family: var(--ax-display); color: #36283a; }
        :host(tag-pill) .tag:not([aria-pressed=true], [aria-selected=true], .selected) {
            border-color: #9c829c; border-radius: 12px; background: #f5edf5; color: #3b2b40;
        }
        :host(bds-carousel) .pagination-button { border-radius: 50%; }
        :is(a,button,input):focus-visible { outline: 3px solid #975181; outline-offset: 2px; }
    `);
    let scope;
    const roots = new Set();
    const options = {childList: true, subtree: true, attributes: true, attributeFilter: ["class"]};

    function attach(host) {
        const root = host.shadowRoot;
        if (!root || roots.has(root)) return;
        roots.add(root);
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
        observer.observe(root, options);
        visit(root);
    }

    function visit(node) {
        if (node.matches?.(hosts)) attach(node);
        node.querySelectorAll?.(hosts).forEach(attach);
    }

    const observer = new MutationObserver(records => {
        for (const record of records) {
            if (record.type === "attributes") {
                if (record.target.matches(hosts)) attach(record.target);
            } else {
                for (const node of record.addedNodes) if (node.nodeType === Node.ELEMENT_NODE) visit(node);
            }
        }
    });

    function reset() {
        observer.disconnect();
        for (const root of roots) root.adoptedStyleSheets = root.adoptedStyleSheets.filter(s => s !== sheet);
        roots.clear();
    }

    window.AsterickAmazonComponents = {
        refresh(enabled) {
            const next = enabled ? document.querySelector("#apay-page-content, #brixlayer-page-content") : null;
            if (next !== scope || [...roots].some(root => !root.host.isConnected)) {
                reset();
                scope = next;
                if (scope) observer.observe(scope, options);
            }
            // Also catch hosts upgraded after insertion without a class mutation.
            if (scope) visit(scope);
        }
    };
})();
