/*
 * Asterick normalized page model.
 * Pure, bounded data shaping shared by the passive scanner and future
 * objective-ranking code. This module performs no inference or ranking.
 */
(() => {
    "use strict";

    const SCHEMA_VERSION = "asterick.page.v1";
    const MAX_PARAGRAPHS = 80;
    const MAX_PARAGRAPH_LENGTH = 2400;
    const MAX_ARTICLE_TEXT = 30000;
    const MAX_COMPONENT_TEXT = 1200;

    function normalizeText(value, limit = MAX_ARTICLE_TEXT) {
        return String(value || "")
            .replace(/\u00a0/g, " ")
            .replace(/[\t\r ]+/g, " ")
            .replace(/ *\n+ */g, "\n")
            .trim()
            .slice(0, limit);
    }

    function boundedParagraphs(values) {
        const source = Array.isArray(values)
            ? values
            : String(values || "").split(/\n\s*\n|\r?\n/);
        const paragraphs = [];
        let remaining = MAX_ARTICLE_TEXT;
        for (const value of source) {
            if (paragraphs.length >= MAX_PARAGRAPHS || remaining <= 0) break;
            const text = normalizeText(value, Math.min(MAX_PARAGRAPH_LENGTH, remaining));
            if (!text) continue;
            paragraphs.push(text);
            remaining -= text.length;
        }
        return paragraphs;
    }

    function createArticleRecord(input = {}) {
        const headline = normalizeText(input.headline, 300);
        const paragraphs = boundedParagraphs(input.paragraphs || input.articleText || "");
        const articleText = paragraphs.join("\n\n").slice(0, MAX_ARTICLE_TEXT);
        if (!headline || articleText.length < 120) return null;

        const images = (Array.isArray(input.images) ? input.images : []).slice(0, 20).map(image => ({
            componentId: normalizeText(image?.componentId, 100),
            alt: normalizeText(image?.alt, 240),
            title: normalizeText(image?.title, 180),
            src: normalizeText(image?.src, 500),
            width: Number(image?.width) || 0,
            height: Number(image?.height) || 0,
            caption: normalizeText(image?.caption, 500),
            evidence: Array.isArray(image?.evidence) ? image.evidence.slice(0, 8).map(value => normalizeText(value, 160)) : []
        }));
        const captions = (Array.isArray(input.captions) ? input.captions : [])
            .slice(0, 20).map(caption => normalizeText(caption, 500)).filter(Boolean);
        const evidence = Array.isArray(input.evidence)
            ? input.evidence.slice(0, 16).map(value => normalizeText(value, 180)).filter(Boolean)
            : [];

        return {
            articleId: normalizeText(input.articleId, 120) || "article-1",
            headline,
            headlineComponentId: normalizeText(input.headlineComponentId, 120),
            articleText,
            paragraphs,
            contentComponentId: normalizeText(input.contentComponentId, 120),
            images,
            captions,
            author: normalizeText(input.author, 240) || null,
            publishedAt: normalizeText(input.publishedAt, 100) || null,
            sourceUrl: normalizeText(input.sourceUrl, 700) || null,
            confidence: ["high", "medium", "low"].includes(input.confidence) ? input.confidence : "low",
            evidence
        };
    }

    function componentSummary(component) {
        const imageSource = Array.isArray(component.images) ? component.images : component.imageMetadata ? [component.imageMetadata] : [];
        return {
            id: normalizeText(component.componentId, 120),
            role: normalizeText(component.role || component.componentType, 80),
            type: normalizeText(component.componentType || component.role, 80),
            parentId: normalizeText(component.parentComponentId, 120) || null,
            text: normalizeText(component.text, MAX_COMPONENT_TEXT),
            accessibleName: normalizeText(component.accessibleName, 240),
            href: normalizeText(component.href, 700),
            ...(component.linkContext ? { linkContext: normalizeText(component.linkContext, 180) } : {}),
            actions: (Array.isArray(component.actions) ? component.actions : []).slice(0, 8).map(action => ({
                id: normalizeText(action.elementId, 100),
                role: normalizeText(action.role, 50),
                name: normalizeText(action.name, 240),
                href: normalizeText(action.href, 700)
            })),
            images: imageSource.slice(0, 6).map(image => ({
                alt: normalizeText(image.alt, 240),
                title: normalizeText(image.title, 180),
                src: normalizeText(image.src, 700),
                width: Number(image.naturalWidth || image.width) || 0,
                height: Number(image.naturalHeight || image.height) || 0
            })),
            geometry: component.geometry ? {
                x: Number(component.geometry.x) || 0,
                y: Number(component.geometry.y) || 0,
                width: Number(component.geometry.width) || 0,
                height: Number(component.geometry.height) || 0,
                visibleInViewport: Boolean(component.geometry.inViewport)
            } : null,
            evidence: Array.isArray(component.evidence) ? component.evidence.slice(0, 12).map(value => normalizeText(value, 180)) : [],
            confidence: normalizeText(component.heuristicConfidence, 20) || "low"
        };
    }

    function buildPageRepresentation(page, components, articles = []) {
        const safeComponents = (Array.isArray(components) ? components : []).map(componentSummary).filter(component => component.id);
        const componentIds = new Set(safeComponents.map(component => component.id));
        const relationships = [];
        for (const component of safeComponents) {
            if (component.parentId && componentIds.has(component.parentId)) {
                relationships.push({ sourceId: component.parentId, targetId: component.id, type: "contains", evidence: "DOM containment" });
            }
        }

        const safeArticles = (Array.isArray(articles) ? articles : []).slice(0, 4).filter(Boolean);
        for (const article of safeArticles) {
            if (article.headlineComponentId && componentIds.has(article.headlineComponentId)) {
                relationships.push({ sourceId: article.articleId, targetId: article.headlineComponentId, type: "has-headline", evidence: "article extraction" });
            }
            if (article.contentComponentId && componentIds.has(article.contentComponentId)) {
                relationships.push({ sourceId: article.articleId, targetId: article.contentComponentId, type: "has-body", evidence: "article extraction" });
            }
            for (const image of article.images || []) {
                if (image.componentId && componentIds.has(image.componentId)) {
                    relationships.push({ sourceId: article.articleId, targetId: image.componentId, type: "has-image", evidence: "image inside article body" });
                }
            }
        }

        const occurrences = new Map();
        for (const component of (Array.isArray(components) ? components : [])) {
            if (component.role !== "product-card" || !component.amazon?.asin) continue;
            const asin = normalizeText(component.amazon.asin, 20).toUpperCase();
            if (!/^[A-Z0-9]{10}$/.test(asin)) continue;
            let product = occurrences.get(asin);
            if (!product) {
                product = {
                    id: `product-${asin}`,
                    asin,
                    title: normalizeText(component.amazon.title, 220),
                    priceText: normalizeText(component.amazon.priceText, 120),
                    ratingText: normalizeText(component.amazon.ratingText, 120),
                    canonicalProductUrl: normalizeText(component.amazon.canonicalProductUrl, 500),
                    sponsoredStatus: normalizeText(component.amazon.sponsoredStatus, 30) || "not-detected",
                    confidence: normalizeText(component.amazon.titleConfidence, 20) || "none",
                    componentIds: [],
                    occurrenceCount: 0
                };
                occurrences.set(asin, product);
            }
            product.componentIds.push(normalizeText(component.componentId, 120));
            product.occurrenceCount++;
        }
        const products = Array.from(occurrences.values());
        for (const product of products) {
            for (const componentId of product.componentIds) {
                if (componentId) relationships.push({ sourceId: product.id, targetId: componentId, type: "appears-as", evidence: "shared validated ASIN" });
            }
        }

        return {
            schemaVersion: SCHEMA_VERSION,
            metadata: {
                origin: normalizeText(page?.url, 500),
                hostname: normalizeText(page?.hostname, 200),
                siteFamily: normalizeText(page?.siteFamily, 40)
            },
            components: safeComponents,
            articles: safeArticles,
            products,
            relationships: relationships.slice(0, 1200)
        };
    }

    const api = Object.freeze({
        SCHEMA_VERSION,
        normalizeText,
        boundedParagraphs,
        createArticleRecord,
        buildPageRepresentation
    });
    globalThis.AsterickPageModel = api;
    if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
