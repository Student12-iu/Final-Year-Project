# Scanner Dev changelog

## 0.5.0 — extraction and model foundation

- Added bounded generic article records with headline, paragraph blocks, image DOM metadata, captions, author/date when exposed, source origin, confidence and evidence.
- Added normalized `asterick.page.v1` representation with component summaries, article/product records and relationship edges.
- Kept the existing Amazon extractor and report fields; `amazon.asin` now uses only the same validated card-owned ASIN as the canonical URL.
- Added a cautious sponsored signal combination: explicit Amazon markers remain strong; an advertising redirect alone is uncertain and is retained as evidence.
- Added article-body-aware mutation relevance, observer scan counters, duplicate metrics, and article/component truncation reporting.
- Added dependency-free tests for normalized article records, bounded text, and repeated/invalid ASIN grouping.
- No AI model, OCR, external service, dependency, permission, or user-facing UI was added.
- Browser validation is pending for this milestone; synthetic tests are not live site validation.
