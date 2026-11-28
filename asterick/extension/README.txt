ASTERICK ACCESSIBILITY ASSISTANT 0.8.0 — VISUAL ADJUSTMENTS
=========================================================

This is an update to the existing Asterick unpacked extension, not a separate feature folder.

INSTALL
-------
1. Back up your current Asterick extension folder.
2. Extract this ZIP and open the inner Asterick_Accessibility_Assistant_0_8_0 folder.
3. Copy manifest.json and the content, popup and background folders into the exact existing extension folder loaded by Chrome. Replace files when asked. Keep any assets folder.
4. Open chrome://extensions and click Reload on the original Asterick entry. Its version should show 0.8.0.
5. Refresh the website with Ctrl+Shift+R. Keep other Asterick copies disabled.

NEW VISUAL ADJUSTMENTS
----------------------
- Contrast: user-adjustable 80–160%.
- Colour saturation: 40–160%, neutral at 100%.
- Brightness: 80–120%.
- Image sharpness: experimental sharpening for IMG/VIDEO/CANVAS only; it does not sharpen text.
- Shadow reduction: preserve, soften or remove existing CSS box shadows.
- Link/control emphasis: adds an underline cue to links and outlines keyboard focus so information does not rely on colour alone.
- Highlight cue colour and intensity.
- User-selected colour replacement: replaces CSS-rendered text, background, border and outline colours close to a chosen source colour with a chosen new colour. Includes illustrative presets such as red-to-blue and green-to-orange.
- Dynamic scanning attempts to apply shadow reduction, sharpening and colour replacement to newly inserted content as the page changes.
- Existing glass-inspired Calm Focus and text controls are retained.

ACCESSIBILITY LIMITS
--------------------
Colour replacement applies to CSS-rendered DOM colours. It cannot selectively recolour pixels inside a photo, video frame, canvas image, or text baked into a poster. Sharpness is experimental and can introduce halos; keep it low or off if readability worsens. Colour-vision needs vary, so presets are user-adjustable helpers rather than a diagnosis or universal correction.

A sound accessibility approach does not use colour as the only signal. Link underlining, keyboard focus outlines, text cues and adequate contrast are included for that reason. W3C WCAG guidance calls for at least 4.5:1 contrast for normal text and says colour should not be the only means of conveying information.

VALIDATION
----------
The manifest and JavaScript syntax were checked when packaging this build. It has not been tested inside your installed Chrome session. Test on a regular website first, then Amazon. Use Restore original appearance to clear the supported adjustments.

ON-DEVICE AI DIAGNOSTICS (DEVELOPER PAGE)
-----------------------------------------
This build includes an isolated, reusable Chrome Prompt API adapter in ai/language-model.js and a diagnostic page at ai/diagnostics.html. After copying/replacing the extension files and reloading the existing 0.8.0 entry in chrome://extensions, open:

  chrome-extension://ienfgkkefkjjogfhohcngkocdhdikdba/ai/diagnostics.html

The extension ID in that address is specific to the inspected Chrome profile; if it differs, open the page through the extension's own ID. The page independently checks text and image availability, reports whether LanguageModel is exposed in the extension page and service worker, and offers explicit short inference tests. A test only creates a session when the matching availability result is "available". The image test sends a locally generated canvas, not website content. Sessions are destroyed after each request. No model download, installer, permission, or model bundle is included.


PAGE SCANNER DEVELOPMENT BUILD (0.8.0 baseline)
-------------------------------------------------
This development copy adds engine/page-scanner.js before the existing content script.
The scanner is PASSIVE: it observes the page and reports heuristic component records;
it does not apply CSS, hide elements, blur content, or change website appearance.
Amazon result cards are extracted as parent components with title, price, rating,
sponsored cues, image metadata, and a bounded list of actions. A sponsored card keeps
the product-card role; the sponsored signal includes evidence and an uncertainty state.
Nested ASIN wrappers are folded into the outer validated product boundary. Page-level
navigation, search, filters, advertisements, promotional banners, prices, controls,
notifications, and content regions are reported separately where their DOM clues match.
The report labels results as heuristic; no AI model is used. Image fields are DOM
metadata only; the scanner does not understand image contents or perform OCR. The page
report includes the origin only, omitting the document title, path, query, and fragment.

AMAZON TEST
1. Open chrome://extensions. Keep your existing 0.8.0 extension enabled as a backup.
2. Click Load unpacked and select this folder: Asterick_Accessibility_Assistant_0_8_0_SCANNER_DEV
3. Open or refresh https://www.amazon.in/ (or your usual Amazon marketplace).
4. The normal Amazon page Console runs in the webpage's JavaScript world. Chrome keeps
   extension content scripts in an isolated world, so
   window.__ASTERICK_PAGE_SCANNER__ is intentionally unavailable there.
5. To inspect safely, return to chrome://extensions, find Scanner Dev, and click its
   Service worker link (Inspect). In that extension service worker DevTools Console,
   run:
   await AsterickScannerDevTools.inspectActiveTab()
   First focus the Chrome window containing the website you want to scan. The helper
   selects that window's active tab, even when other browser windows have active tabs.
   It does not prefer Amazon or any other website. The expanded report includes
   components, product cards, image metadata, links/actions, sponsored evidence, and
   truncation metrics.
6. To force a fresh scan of the active page and then inspect it, run:
   await AsterickScannerDevTools.scanActiveTab()
   await AsterickScannerDevTools.inspectActiveTab()
7. To scan a specific existing tab by its numeric Chrome tab ID, run:
   const tabs = await chrome.tabs.query({})
   console.table(tabs.map(({id, active, url}) => ({id, active, url})))
   const tabId = tabs[0].id // change 0 to the verified target row index
   await AsterickScannerDevTools.scanTab(tabId)
   This returns the same structured report as scanActiveTab().
8. To copy the latest JSON from that Console, run:
   copy(JSON.stringify(await AsterickScannerDevTools.getActiveReport(), null, 2))

The service worker helper uses chrome.windows.getLastFocused() to find the most recently
focused normal browser window, then chrome.tabs.query({active:true, windowId}). For
explicit IDs, scanTab(tabId) validates the tab with chrome.tabs.get(). Before scanning,
the helper checks the target frame's extension isolated world and injects any missing
scanner/content scripts through chrome.scripting, in manifest order. It verifies the
content bridge with ASTERICK_PING, then uses the existing ASTERICK_RUN_PAGE_SCAN or
ASTERICK_GET_PAGE_SCAN message. Script-state checks and injections use the extension's
isolated world; no scanner object or report is published to webpage JavaScript. Errors
identify injection, messaging, initialization, or scan/report failures. The helper is
available only in the extension service worker context. The scanner's isolated-world
inspect() method remains available when DevTools is explicitly switched to Asterick's
content-script context.

Amazon can update result cards in separate DOM, class, image, and text batches, which
previously triggered repeated full snapshots and printed every component record for
each pass. The observer ignores Asterick-owned and irrelevant mutations, waits for a
longer quiet period, and caps the wait during continuous updates. Each accepted update
still produces a full snapshot so late-loaded results are included; the complete report
is printed only on demand. A bounded set of affected roots remains available for future
incremental work. Calm Focus does not consume these records.

PASSIVE TEST STRATEGY (NOT LIVE AMAZON VALIDATION)
-------------------------------------------------
Use a disposable Amazon India search-results tab and inspect the report without enabling
Calm Focus. Check these cases and expected outcomes:

1. A result with data-component-type="s-search-result" and data-asin appears once as
   role product-card, with ASIN, title, price, image metadata, and actions.
2. A nested data-asin wrapper remains part of the outer card record and does not add a
   second product-card count.
3. Results carrying only one marker remain present alongside results carrying both;
   ASIN-only results are not discarded because other results use data-component-type.
4. A card with an Amazon sponsored marker remains role product-card and reports
   sponsoredStatus="sponsored" with marker evidence. A text-only cue is "uncertain";
   missing evidence is "not-detected", not a claim that the result is organic.
5. On a generic page, check a nav landmark, named search form, filter group,
   notification/alert, and nested main/section markup. Expect outer semantic regions
   without a flood of nested section and button records.
6. Run scan({root: element}) on a matching card or landmark. The root itself should
   appear. Check metrics.truncated when a fixture exceeds a configured cap.

AMAZON TITLE AND CANONICAL URL REVIEW CASES
-------------------------------------------
Review actual product-card records through the Service Worker DevTools procedure above.
These are manual extraction review cases; the built-in Node model tests do not exercise
browser DOM title extraction.

1. Sponsored card ASIN B0DW96GPYZ from the reported Amazon India result. Candidate
   evidence includes "Sponsored", "Let us know", "PUMA", "+4 other colors/patterns",
   "4.0 out of 5 stars, rating details", "1,027 ratings", the ₹3,289/M.R.P. price text,
   "Mens Galaxis Pro Running Shoe", and image alt "Sponsored Ad - Puma Mens Galaxis Pro
   Running Shoe". Expect the actual title to resolve from the product-title/link source
   corroborated by the image alt. Retain every candidate; reject control, brand-only,
   variant, rating, review-count, and price candidates with specific reasons. Preserve
   the card's sponsored status and evidence.
2. Organic card with a meaningful product-title descendant and matching product image
   alt: expect amazon.title to resolve, titleStatus="resolved", titleConfidence="high".
3. Product-title text "Mens Galaxis Pro Running Shoe" and alt text
   "Sponsored Ad - Puma Mens Galaxis Pro Running Shoe" should normalize to compatible
   product identities and corroborate, despite the prefix and brand difference.
4. Two genuinely different plausible product-title sources should leave amazon.title
   empty, set titleStatus="conflict", and retain candidate groups with a conflict reason.
5. A card with only weak image alt or an uncorroborated generic link should keep an empty
   title and titleStatus="unresolved".
6. Rating text, review counts, price/M.R.P. text, delivery/availability text, variant
   counts such as "+4 other colors/patterns", and feedback links such as "Let us know"
   must be retained as rejected evidence and must not create title conflicts.
7. Card with a valid own data-asin and an /sspa/click action: expect
   amazon.canonicalProductUrl to be the current Amazon origin plus /dp/{ASIN}; existing
   titleHref/actions href remain as originally reported, including the ad redirect path.
8. Card with no own ASIN and one valid nested ASIN under an s-search-result root may use
   that ASIN only when all nonempty nested ASIN values agree. Invalid, multiple, or
   over-limit nested ASIN evidence must leave canonicalProductUrl empty. No ASIN is
   inferred from an /sspa/click URL.
9. If title candidate collection reaches its per-card caps, expect
   amazon.titleEvidenceTruncated=true; inspect every retained titleEvidence entry.
10. Sponsored card ASIN B0H26LX2S9 with title-descendant candidates "BÄR" and
    "BAER Walker Shoes for Men Casual", a matching product link, and image alt
    "Sponsored Ad - BÄR BAER Walker Shoes for Men Casual | Footwear Wide Toe Box Casual
    Shoes For Men Wear Helps Reduce Foot Di...". Expect the longer title to resolve when
    link/image/title sources independently corroborate it. Retain "BÄR" in titleEvidence
    as rejected-brand-metadata, with the related longer title and candidate group ID.
11. A short title candidate such as "Luna" with no corroborated longer brand-prefixed
    title remains eligible. If an independent link/image group supports a different title
    such as "Nike Air Zoom Running Shoe", expect a genuine conflict and an empty title.

Expected title fields: amazon.title remains a string. A confidently selected title has
titleStatus="resolved" and titleConfidence="high". Conflicting distinct source groups
produce an empty title, titleStatus="conflict", and titleConfidence="low". Weak or
insufficient evidence produces an empty title and titleStatus="unresolved". Every
bounded title candidate remains in titleEvidence with its source, original value,
normalized value, eligibility and resolution or rejection reason. Generic links are only
eligible when they are semantically tied to a title/ASIN or corroborate another plausible
title source. A short heading is classified as brand metadata only when a longer title
group is independently corroborated and its leading token(s) match the short candidate;
the evidence records the related title and group. A short title remains eligible without
that corroborated brand relationship. titleEvidenceTruncated signals that per-card
candidate caps hid additional possible sources.

Expected URL fields: canonicalProductUrl is populated from a valid card-owned ASIN and
uses the current Amazon origin with /dp/{ASIN}. The card's own data-asin takes priority.
A nested ASIN is eligible only for a search-result root when all bounded nonempty nested
ASIN values are valid and identify one unique ASIN. Invalid, multiple, or over-limit
nested values leave the canonical URL empty. Existing titleHref and actions href values
are retained, including /sspa/click paths.

The project owner reported that v0.4.0 ran on Amazon India, with 74 product-card records
and 98 classified components. That confirms runtime extraction activity and record
availability. Title and URL accuracy must be rechecked against actual records after this
change; no accuracy claim is made until those cases have been reviewed.

GENERIC WEBSITE REVIEW CASES (TIMES OF INDIA)
---------------------------------------------
These are Chrome review cases, not a claim of live validation. Open
https://timesofindia.indiatimes.com/ and inspect the latest report using the Scanner Dev
service worker helper or the isolated content-script execution context.

1. Navigation records should cite semantic navigation markup or an explicit ARIA
   navigation role. Amazon navigation IDs and Amazon-specific evidence must not appear
   on Times of India.
2. Native buttons, form fields and explicit ARIA buttons may be interactive-control
   records. Anchors with useful accessible names in story/article structures should be
   links; decorative containers and CTA-looking class names alone should not become
   interactive controls.
3. A heading is an article-headline only when it is inside article/story structure or
   carries explicit headline semantics/classes. A heading in unrelated page chrome must
   not automatically become an article headline.
4. Semantic article/story cards should expose a bounded headline and useful text. Long
   article bodies with a headline and substantial text should be article-content records.
   Generic main regions remain content-region records; anonymous nested sections should
   not flood the report.
5. Relevant article and figure images may report alt, title, sanitized source URL and
   intrinsic dimensions. These are DOM metadata only, not image understanding or OCR.
6. Generic advertisement records should rely on generic ad/advertisement/sponsored
   attributes, roles, labels or class/id clues. Inspect evidence and manually reject
   false positives from ordinary story copy.
7. On Amazon India, recheck product-card counts, title evidence, sponsored evidence,
   ASINs and canonicalProductUrl. Generic-page additions must not replace or alter the
   Amazon product-card extraction path.

No live Times of India validation is claimed until these cases have been checked in
Chrome against the actual page report.

SCANNER DEV 0.5.0 — EXTRACTION AND NORMALIZED PAGE MODEL
------------------------------------------------------
The development scanner milestone is 0.5.0; the extension manifest and original
working extension version remain 0.8.0. The scanner remains passive and heuristic.
It does not call an AI model, interpret image pixels, or perform OCR.

The content scripts load engine/page-model.js before engine/page-scanner.js. The
scanner collects DOM evidence; the page model normalizes it to schema
asterick.page.v1. Existing `components` and Amazon product records remain present.
Reports now also include bounded `articles` and `pageRepresentation` fields. The
normalized representation contains page metadata, component summaries, article and
product records, and evidence-backed relationship edges. See
docs/SMART-HIGHLIGHT-ARCHITECTURE.md and CHANGELOG.md.

Article extraction accepts semantic article/body markup and common article/story body
class patterns, including neutral publisher containers such as `.innerbody`. It seeks
a headline in a nearby structural shell, preserves bounded paragraph blocks, and adds
images/captions and author/date only when available in the DOM. This is heuristic and
must be reviewed against multiple actual news sites. Mixed publisher wrappers can
still include recommendation or promotional material; inspect article evidence and
paragraphs before treating output as validated.

Amazon product extraction remains site-specific and separate from generic extraction.
`amazon.asin` and `canonicalProductUrl` now share the validated card identity. Nested
ASINs remain in `nestedAsins` as evidence but are not promoted when ownership is
ambiguous. Explicit sponsored markers remain strong evidence; advertising redirect
paths or sponsored text alone are reported as uncertain signals, not proof.

Observer updates still produce a bounded full snapshot after debounce; incremental
subtree merging is not implemented. Reports expose observer scan/batch counts, scan
duration, duplicate counts and truncation flags. Component IDs are stable only for the
lifetime of the current DOM nodes; page reloads create new IDs. Origin-only page URL
metadata and path-only link URLs avoid storing query strings and fragments, but article
paragraph text is still included in the local in-memory report for the current page.

TESTING SCANNER DEV 0.5.0
------------------------
Requires Node.js with built-in `node:test`; no dependencies are added.

   node --test tests/page-model.test.js
   node --check engine/page-model.js
   node --check engine/page-scanner.js
   node -e "JSON.parse(require('fs').readFileSync('manifest.json','utf8'))"

The automated tests validate page-model shaping, paragraph bounds and product grouping.
They do not exercise browser DOM selectors or MutationObserver behavior. Use the
Chrome inspection helper documented above and review these live cases before accepting
accuracy claims:

1. Times of India article URL from the sprint brief: verify headline, body paragraphs,
   body exclusions, article images/captions, and navigation/ad separation.
2. A second news publisher with semantic article markup: verify extraction is not
   specific to Times of India classes.
3. `https://www.unipune.ac.in/` and two unrelated sites: review navigation, forms,
   notices, headings, controls, images, ads, and repeated link counts.
4. Amazon India search `https://www.amazon.in/s?k=mens+running+shoes`: review title
   conflict cases, brand-only candidates, sponsored evidence, card-owned ASINs,
   canonical URL equality and duplicate product metrics.
5. On a long article and Amazon infinite-scroll page, compare `durationMs`,
   `observerScanCount`, `observerMutationBatchCount`, `observerDirtyRootCount`,
   `duplicateProductCount`, and truncation flags before and after new content loads.

No 0.5.0 live Chrome validation is claimed until these checks have been performed in the
reloaded Scanner Dev extension. Automated passing tests do not establish extraction
accuracy on live sites.
