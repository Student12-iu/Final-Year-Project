# Amazon Calm Focus

Reload the unpacked extension in Chrome and refresh the Amazon tab after updating Asterick. Turn on **Calm Focus Mode** in the toolbar popup or the floating Asterick panel. The saved Calm Focus setting follows navigation and applies in new tabs.

The storefront uses a plum background, rounded cards and pink accents. On homepages with a featured-offer strip, a compact grid links to Amazon's offers. **Show all offers** opens the full carousel. Product details, cart, account and checkout use the page's native links, forms and purchase controls. Embedded third-party frames retain their own styling.

Amazon Pay displays the account balance and wallet actions above a responsive service directory. **Find a payment service** filters by service or category, including services Amazon loads later. Clearing the field restores all categories. Service links, balance values and transaction actions come from the current page.

Department pages and ranked lists surface available category destinations and a section picker when their content supports it. **Shopping filters** opens Amazon's original refinements. Wider department pages arrange shopping shelves in two columns. The All menu, grocery aisles, account and help directories, lists, bill-payment forms and book cards use layout rules for their native renderers. The bill-payment and Books treatments reach controls inside open web components and restore the original styles when Calm Focus is disabled.

On search pages with usable product records, the [results grid](amazon-results-preview.jpg) shows Amazon’s product images, titles, prices, sponsorship labels and destinations in their original order. Search, filters, sort and pagination use the controls available on that page. Empty results and pages without usable records keep the themed native interface.

Turn Calm Focus off in the popup or floating panel to restore the page. In the results grid, **Original view** and Escape also turn off the saved Calm Focus setting.

## Verification

From the extension directory, run `node --test tests/*.test.js`. With Playwright and Chrome for Testing available, run `node --test tests/*-browser.cjs` for the unpacked extension flows. Cart, account and checkout interactions in this suite use local fixtures.

Run `node tools/audit-amazon.cjs` to check the current Amazon.in navigation in a fresh signed-out Chrome profile. Pass individual Amazon.in URLs to check a smaller set. Each output line reports how many native controls, headings and images the audit matched across the toggle, and how many changed size, padding, gap or display on the element or within three ancestors. The audit excludes the shared header and footer. It reports replacement search cards separately. Navigation errors, sign-in redirects and small matched counts need individual inspection.
