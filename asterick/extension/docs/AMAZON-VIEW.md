# Amazon results view

Pilot scope: Amazon India and US search results and product details. The toolbar popup enables the view across supported pages. Account and checkout retain Amazon's own layout.

## Progress

- [x] Located the active extension and its scanner's existing product records and scan-complete event.
- [x] Added the visible linked product heading and image and review metadata to the scanner. The renderer keeps the card order and uses validated product destinations.
- [x] Added an opt-in popup switch, a responsive glass results grid, search, a filter drawer, sorting and pagination. Original view and Escape return to Amazon. The saved switch applies across both supported marketplaces.
- [x] Tested popup activation, filter navigation, native sort events, query submission, pagination, dynamic cards, mobile width and restoration with the unpacked extension in Chromium.
- [x] Verified live results rendering and restoration for “running shoes” on Amazon India and US. On one run each marketplace rendered 48 product cards with 48 loaded images.

## Try the pilot

Load or reload the unpacked folder containing this manifest in Chrome. Refresh an Amazon India or US search-results tab, open the Asterick popup and turn on **Amazon shopping view**. Choose **Original view** inside the results to return. Pages without usable product records keep their original interface.

[Live Amazon India preview](amazon-results-preview.jpg)

## Current limits and next checkpoint

The renderer uses the scanner's bounded product snapshot. Results without a usable title or validated destination are skipped. Filter and pagination links are read from the current page. Sorting appears when Amazon exposes its native sort selector. On product details, scoped styles apply to Amazon's gallery, details, and purchase columns. The original controls handle variants, price changes and purchase actions.

A live filter followed its Amazon destination, which served a “503 - Service Unavailable Error” page. The extension left that page visible. Successful filter transitions are covered by the browser fixture. The next checkpoint is a signed-in shopping session to review real filter groups, sort order, and accessibility preferences with the new layout.

Run the dependency-free suite with `node --test tests/*.test.js` from this extension folder. With Playwright and its Chromium binary available, also run `node --test tests/*-browser.cjs`.

## Product-page checkpoint

Try search, open a product, select a size or colour, and go back. Compare image clarity, price and availability legibility, and keyboard focus with Original view. Use this Amazon review before expanding to other sites. Product-page visual quality on real listings is pending user review.
