ASTERICK FIND & FOCUS — VERSION 0.4.1
====================================

WORKFLOW
--------
1. Parse the objective into a validated intent and entities before deciding what to do.
2. Use deterministic parsing for numeric price and currency constraints. Unknown prices
   do not qualify for a constrained product search.
3. Inspect the current page. Search its site only when the intent allows it and no
   sufficiently relevant result is found. An explicit Amazon target can open Amazon's
   search results with the original query; other sites use detected search controls.
4. Rank compact candidate batches with Gemini Nano when available, otherwise use local
   retrieval. The model receives candidate text and page context, not the whole page.
5. Highlight exact evidence and outline relevant result containers. Keep other content
   visible but dim. Clear old highlights when a new objective starts.
6. Inspect a small number of relevant image candidates only if image input is available.
7. Watch for inserted/text-updated content with a debounced observer; use a bottom-zone
   scroll trigger for lazy loading and avoid ranking unchanged candidates again.

FILE MAP
--------
manifest.json                 MV3 entry points, permissions, and script loading.
background/service-worker.js  Structured intent validation, AI ranking, and intent state.
content/analyzer.js            Page candidates, local scoring, search controls, highlights.
content/content.js              Objective flow, page messaging, navigation, and dynamic scans.
content/content.css             Highlight, outline, and dimming styles.
popup/popup.html                Find & Focus controls and AI status/preparation controls.
popup/popup.js                  Popup messaging, explicit model preparation, test inference.
popup/popup.css                 Popup layout and accessible control styling.

INSTALL / RELOAD
----------------
Load this folder itself as the unpacked extension; do not merge it into the workspace
root or another Asterick copy. In chrome://extensions, use Load unpacked and select
Asterick_Find_and_Focus. For later code changes, click Reload on this extension and
refresh the target page. The popup should say Find & Focus.

GEMINI NANO
-----------
Check AI reads LanguageModel.availability() separately for text and text-plus-image
options. It does not start a download. Prepare on-device AI is an explicit popup action:
it creates a text session with matching options, shows download progress, runs a minimal
READY inference, and destroys the preparation session. The service worker reuses a text
session for interpretation/ranking and destroys it after an idle period. If the API/model
is unavailable, intent parsing and ranking fall back locally. Image analysis is attempted
only when image input is already available; it never starts an image-model download.

MANUAL CHECKS
-------------
1. On an Amazon homepage, enter "shoes under ₹5,000". Confirm category tiles without
   visible qualifying prices are rejected, and that Amazon search opens if needed.
2. On Amazon results, enter "black running shoes". Confirm relevant black running shoe
   cards are focused.
3. On a product page, enter "Is this shoe under ₹5,000?". Confirm it inspects the
   current product and rejects unknown or above-limit prices without navigating.
4. Search for "Nana Patekar news" and "SPPU 2019 question papers". Confirm relevant
   story/document cards and links are ranked; PDF links are not automatically opened.
5. On a page with eligibility criteria, enter "Find eligibility criteria on this page".
   Confirm it inspects the current page and does not submit a site search.
6. Inspect an image/banner candidate. Image understanding requires an image-capable model
   and a fetchable candidate; the model does not receive the whole webpage automatically.
7. With Gemini Nano unavailable, confirm local retrieval remains usable and the popup
   explains the state. With it downloadable, click Prepare on-device AI and observe
   progress. With it available, confirm the READY inference succeeds.
8. Scroll through lazy-loaded results and verify new viewport candidates are considered
   without repeatedly ranking unchanged candidates.

LIMITATIONS
-----------
- The generic search path supports labelled search inputs and can use a nearby search
  button or Enter key; custom controls without accessible search semantics may not work.
- Amazon has a focused site adapter. Other website URLs and search mechanisms vary.
- Cross-origin image fetches can fail; text and link retrieval remain available.
- The live Chrome profile, websites, model download, and inference have not been runtime
  tested as part of this source edit. Validate them with the manual checks above.
- No package manager, external model, cloud API, or additional permission is required.
