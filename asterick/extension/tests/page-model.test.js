"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const model = require("../engine/page-model.js");
const cases = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/page-model-cases.json"), "utf8"));

test("article records retain headline, paragraph boundaries, and evidence", () => {
    const article = model.createArticleRecord(cases.article);
    assert.ok(article);
    assert.equal(article.headline, "Example news headline");
    assert.equal(article.paragraphs.length, 2);
    assert.match(article.articleText, /\n\n/);
    assert.deepEqual(article.evidence, ["synthetic semantic fixture"]);
});

test("page representation groups repeated valid ASINs and ignores invalid ASINs", () => {
    const components = cases.products.map(product => ({
        ...product,
        text: product.amazon.title || "",
        geometry: { x: 0, y: 0, width: 10, height: 10, inViewport: true }
    }));
    const page = model.buildPageRepresentation({ url: "https://example.test", hostname: "example.test", siteFamily: "generic" }, components);
    assert.equal(page.schemaVersion, "asterick.page.v1");
    assert.equal(page.products.length, 1);
    assert.equal(page.products[0].asin, "B000000001");
    assert.equal(page.products[0].occurrenceCount, 2);
    assert.equal(page.relationships.filter(edge => edge.type === "appears-as").length, 2);
});

test("article text and component summaries are bounded", () => {
    const paragraphs = model.boundedParagraphs(["x".repeat(50000)]);
    assert.ok(paragraphs[0].length <= 2400);
    const article = model.createArticleRecord({ ...cases.article, paragraphs: [] });
    assert.equal(article, null, "short bounded fixture should not meet the article text minimum");
    const representation = model.buildPageRepresentation({}, [{ componentId: "x", text: "y".repeat(5000) }]);
    assert.equal(representation.components[0].text.length, 1200);
});
