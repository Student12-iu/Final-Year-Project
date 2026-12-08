(() => {
    "use strict";
    if (window.AsterickProductCutouts || !/^(www\.)?amazon\.(in|com)$/.test(location.hostname)) return;
    const photos = [
        "#landingImage", "#imgBlkFront", "#altImages img", ".imageThumbnail img",
        ".s-image", "img.sc-product-image", "img.p13n-product-image",
        "[data-testid='product-card'] img", ".a-carousel-card a[href*='/dp/'] img",
        ".a-cardui a[href*='/dp/'] img", ".feed-carousel-card img", ".deals-shoveler-card img",
        "#variation_color_name img", "img[data-asterick-result-photo]"
    ].join(",");
    const roots = new Set();
    const cache = new Map();
    const pending = new Set();
    let sources = new WeakMap();
    let active = 0;

    function clear(img) {
        img.removeAttribute("data-asterick-cutout");
        img.style.removeProperty("--asterick-photo-mask");
        img.style.removeProperty("--asterick-mask-size");
        img.style.removeProperty("--asterick-mask-position");
    }

    async function apply(img) {
        const url = img.currentSrc;
        const session = sources;
        if (!url || session.get(img) === url || !img.isConnected) return;
        session.set(img, url);
        if (!cache.has(url)) {
            if (cache.size >= 80) cache.delete(cache.keys().next().value);
            cache.set(url, chrome.runtime.sendMessage({ type: "ASTERICK_PRODUCT_MASK", url }).catch(() => null));
        }
        const mask = await cache.get(url);
        if (!mask || session !== sources || session.get(img) !== url ||
            !img.isConnected || img.currentSrc !== url || !roots.has(img.getRootNode())) return;
        const style = getComputedStyle(img);
        const sizes = { contain: "contain", cover: "cover", fill: "100% 100%",
            none: img.naturalWidth + "px " + img.naturalHeight + "px" };
        if (!sizes[style.objectFit]) return;
        img.style.setProperty("--asterick-mask-size", sizes[style.objectFit]);
        img.style.setProperty("--asterick-mask-position", style.objectPosition);
        img.style.setProperty("--asterick-photo-mask", 'url("' + mask + '")');
        img.setAttribute("data-asterick-cutout", "");
    }

    function drain() {
        while (active < 2 && pending.size) {
            const img = pending.values().next().value;
            pending.delete(img);
            active++;
            apply(img).finally(() => { active--; drain(); });
        }
    }

    const visible = new IntersectionObserver(entries => {
        for (const { target, isIntersecting } of entries) {
            if (!isIntersecting || !target.complete || !target.naturalWidth) continue;
            visible.unobserve(target);
            pending.add(target);
        }
        drain();
    }, { rootMargin: "120px" });

    function watch(img) {
        if (!img.matches(photos)) return;
        if (img.hasAttribute("data-asterick-cutout") && sources.get(img) !== img.currentSrc) clear(img);
        visible.unobserve(img);
        visible.observe(img);
    }
    function release(img) {
        visible.unobserve(img);
        pending.delete(img);
        sources.delete(img);
        if (img.hasAttribute("data-asterick-cutout")) clear(img);
    }
    function loaded(event) {
        if (event.target instanceof HTMLImageElement) watch(event.target);
    }
    function failed(event) {
        if (event.target instanceof HTMLImageElement) release(event.target);
    }
    const changes = new MutationObserver(records => {
        for (const record of records) {
            for (const node of record.removedNodes) {
                if (node.nodeType !== 1) continue;
                if (node.isConnected && roots.has(node.getRootNode())) continue;
                if (node.tagName === "IMG") release(node);
                else node.querySelectorAll("img").forEach(release);
            }
            for (const node of record.addedNodes) {
                if (node.nodeType !== 1) continue;
                if (node.tagName === "IMG") watch(node);
                else node.querySelectorAll(photos).forEach(watch);
            }
        }
    });

    function attach(root) {
        if (roots.has(root)) return;
        roots.add(root);
        root.addEventListener("load", loaded, true);
        root.addEventListener("error", failed, true);
        changes.observe(root, { subtree: true, childList: true });
        root.querySelectorAll(photos).forEach(watch);
    }
    function stop() {
        sources = new WeakMap();
        changes.disconnect();
        visible.disconnect();
        pending.clear();
        cache.clear();
        for (const root of roots) {
            root.removeEventListener("load", loaded, true);
            root.removeEventListener("error", failed, true);
            root.querySelectorAll("[data-asterick-cutout]").forEach(clear);
        }
        roots.clear();
    }
    window.AsterickProductCutouts = { attach, stop };
})();
