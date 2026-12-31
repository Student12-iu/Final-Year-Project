# Asterick 0.11.0 · Wikipedia Calm Focus

## Codex implementation brief

Implement Vineet’s approved Wikipedia concepts E (Visual Chapters) and F (Section Map) in the existing Manifest V3 extension. Keep the original Wikipedia article as the reading surface. Use the page’s own headings, links and media. Support the portal, Main Page, search, disambiguation, articles in English and Marathi, figures, maths, citations and tables. Preserve native editing, navigation, source links, sort controls, search suggestions, keyboard focus and other Asterick appearance settings. Keep the new interface local, reversible and independent of AI hardware. Limit Calm Focus to Amazon, YouTube, Wikipedia and Times of India. Each site starts off and remembers its own choice. Leave the other three designs intact.

## Load and compare

1. Use a checkout of this branch or extract its GitHub archive. Open **chrome://extensions**, turn on Developer mode and choose **Load unpacked**. Select the **asterick/extension** folder containing manifest.json. If replacing a development copy, disable the older copy first to avoid duplicate widgets.
2. Refresh [Pune](https://en.wikipedia.org/wiki/Pune), open Asterick and enable **Calm Focus**. A legacy global opt-in is ignored. Choose each site separately on first use.
3. Choose **Visual chapters** or **Section map**. Select History, inspect a subsection and choose **Read section**. Use the arrows for the next five sections. The search field includes subheadings. **Read** collapses the explorer. **Restore original** turns off Wikipedia Calm Focus and leaves the separate typography and colour controls intact.
4. On [Calculus](https://en.wikipedia.org/wiki/Calculus), find Differential calculus. Check the original figure and maths. **Media** uses available Wikimedia thumbnails, with an option to return to the source figure. The image viewer enlarges existing pixels. Native file links provide access to the original media.
5. On [Population](https://en.wikipedia.org/wiki/List_of_countries_and_dependencies_by_population), use **Tables**, **Expand table** and **Filter rows**. Try India and clear the search. Native sortable columns retain their controls. Tables with vertically merged cells keep their original grouping and omit filtering.
6. Check [the portal](https://www.wikipedia.org/), [the English Main Page](https://en.wikipedia.org/wiki/Main_Page), Java suggestions, search results, [Java meanings](https://en.wikipedia.org/wiki/Java_(disambiguation)), [machine learning](https://en.wikipedia.org/wiki/Machine_learning), [a biography](https://en.wikipedia.org/wiki/Cristiano_Ronaldo), [Solar System](https://en.wikipedia.org/wiki/Solar_System), [Pune citations](https://en.wikipedia.org/wiki/Pune#References) and [पुणे](https://mr.wikipedia.org/wiki/पुणे). The portal keeps native search. Article and search labels come from the page. The extension toolbar uses English.
7. Try a narrow window, keyboard navigation, 200% zoom and the dark theme. Verify that reading links, reference backlinks, tables and media still work when switching off and on. Check Amazon, YouTube and Times of India independently.

## Engineering checks

Run from the repository’s asterick/extension directory with Node.js and Playwright available.

- `node --test tests/*.test.js tests/wiki-focus.cjs` exercises the scanner, controls and the content-script path with simulated Chrome messaging and storage. Set CHROMIUM to a Chromium executable if Playwright has no bundled browser.
- `node --test tests/calm-browser.cjs tests/amazon-view-browser.cjs` requires an extension-capable Chromium build, the Chrome extension debugging API and the repository’s browser test dependencies.

No new permissions or model downloads are needed. The map reflects the document structure. It does not infer new facts or estimate data from figure colours. Complex pages keep their own tables, figures and citations in place. The optional media index uses up to 160 eligible page images. The complete page remains available.

## Reading and discovery in 0.11.0

- **Reading** uses a 19px minimum base for prose with 1.78 line spacing and larger navigation labels. Personal typography controls still apply. Press Enter in the chapter field to jump to the selected section. The return button appears when the explorer scrolls out of view.
- **Sources** opens a searchable list when the page contains structured reference lists. Enter or a selected match jumps to the original footnote. Escape closes the dialog. In the image viewer use left and right arrows when unzoomed.
- **Search** uses the original Wikipedia forms. The portal language lookup reads language links already present on the page. On a results page the local field matches loaded titles and preview snippets. List restores all hits. The global query and native pagination are unchanged.
- **Categories and All pages** index visible local titles on the current page. Use Open page or Show in list. Disambiguation previews include local choices when the section opens with a list.
- **Files, Help, project and topic portals** use the article explorer when a supported reading layout is available. Public article Talk and History views receive typography and navigation controls only. Edits, diffs, personal pages and account settings are left alone.
- **Coverage** is tracked in the [screenshot gallery](../output/wikipedia/README.md). Search suggestions were tested using a fixture. Live autocomplete, signed-in views, extension installation and behaviour on physical mobile devices still need verification. The layouts depend on MediaWiki markup and do not cover every special page or template.
