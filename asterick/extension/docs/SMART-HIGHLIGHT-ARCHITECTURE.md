# Smart Highlight foundation (Scanner Dev 0.5.0)

The scanner is a passive, heuristic DOM observer. It records bounded DOM text, accessibility names, links, image attributes, layout geometry, evidence and confidence. It does not infer user intent, understand image pixels, run OCR, or rank relevance.

`engine/page-scanner.js` owns DOM traversal and site-specific extraction (currently Amazon products plus generic page/article structures). `engine/page-model.js` turns those records into `asterick.page.v1`: page metadata, normalized components, articles, products and evidence-backed relationship edges. Product cards remain raw components; the normalized product list groups repeated valid ASINs without deleting the originals. Article and product extraction are separate from any future objective engine.

## Future objective flow

1. A local or approved pretrained language model parses a request such as “find shoes under ₹5,000” into a typed objective (entity, constraints, and requested action).
2. A deterministic matcher compares that objective with `pageRepresentation.products`, `articles`, `components`, and relationships. It should use source evidence and confidence, not invent missing values.
3. The ranker returns component IDs, matched fields, evidence references, and uncertainty. The UI can explain why an item matched.
4. The renderer receives only selected component IDs and applies scoped, reversible accessibility treatments. The scanner itself remains passive.
5. Dynamic scans can publish add/update/remove deltas keyed by stable component IDs; until that protocol exists, each observer batch refreshes a bounded full snapshot.

The model is not selected or integrated in 0.5.0. A future model must be evaluated on representative pages, run locally where feasible, and never receive more page text than the objective requires.

## Current schema boundaries

- `scannerVersion` identifies the implementation; `pageRepresentation.schemaVersion` identifies the normalized data contract.
- `components` retain backward-compatible scanner records. `articles` contain bounded paragraph text, images and metadata with source evidence.
- `pageRepresentation.components` is a smaller normalized view. `products` group repeated valid ASINs and link back to source component IDs.
- The page URL is origin-only to avoid retaining query strings or article paths in the report metadata. Individual links are sanitized to origin and path.
- Image fields are DOM metadata only. No image understanding or OCR is performed.
