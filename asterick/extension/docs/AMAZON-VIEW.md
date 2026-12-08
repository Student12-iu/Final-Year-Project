# Amazon Calm Focus

Reload the unpacked extension in Chrome and refresh the Amazon tab after updating Asterick. Turn on **Calm Focus Mode** in the toolbar popup or the floating Asterick panel. The saved Calm Focus setting follows navigation and applies in new tabs.

The storefront uses a plum background, rounded cards and pink accents. On homepages with a featured-offer strip, a compact grid links to Amazon's offers. **Show all offers** opens the full carousel. Product details, cart, account and checkout use the page's native links, forms and purchase controls. Embedded third-party frames retain their own styling.

On search pages with usable product records, the [results grid](amazon-results-preview.jpg) shows Amazon’s product images, titles, prices, sponsorship labels and destinations in their original order. Search, filters, sort and pagination use the controls available on that page. Empty results and pages without usable records keep the themed native interface.

Turn Calm Focus off in the popup or floating panel to restore the page. In the results grid, **Original view** and Escape also turn off the saved Calm Focus setting.

## Verification

From the extension directory, run `node --test tests/*.test.js`. With Playwright and Chrome for Testing available, run `node --test tests/*-browser.cjs` for the unpacked extension flows. Cart, account and checkout interactions in this suite use local fixtures.
