# Calm Focus review • 25 December 2026

[Open the checked-in comparison gallery](../output/calm-focus/index.html) in a browser to compare all ten synthetic page types at desktop and phone widths. Keep the PNG files alongside the HTML file.

Base `0a4ab5c`, MV3 0.9.0. In Chrome open `chrome://extensions`, enable Developer mode and use **Load unpacked** on the directory containing this manifest. For an existing installation use **Reload**, then refresh old tabs. Toggle **Calm Focus** in the toolbar or floating panel. A saved preference can be on while a particular page keeps its original layout.

## Scope and evidence

One manifest entry loads the guarded site controller before content.js for both navigation and popup recovery. The dispatcher reserves the four hosts, leaves unknown routes native there, and keeps the Amazon and generic paths separate. Site styling is gated by page type. Native controls, form values and player nodes stay in place. The scanner excludes editable descendants and private routes and suppresses passive extraction across IRCTC, including public pages. The travel adapter only checks structure. No permissions, network services or persisted page data were added.

| Page | Changes and fixture checks | Live status and judgement |
| --- | --- | --- |
| Wikipedia article | Reading measure, local overflow, native or generated contents. Indic heading, citation and backlink, late headings, replacement, Back, edit fallback and removal. | English Rail transport activated at both widths. Suitable for a supervised reading trial. Further skins need review. |
| Times of India home | Lead with media spans two columns in a verified group. Keyboard open and Back, ambiguous mains rejected. | HTTP 403. Fixture trial only. |
| Times of India section | Same group rules, single narrow list and unclamped headings. Navigation and restoration exercised. | Fixture trial only. |
| Times of India story | Column, byline, figure, related and promotion boundaries. Second story, native consent and draft after restore. | Fixture trial only. |
| Times of India live | Timestamped timeline, two prepended entries and count after restore. Native scrolling and order. | Fixture trial only. Mid-story position with live publisher scripts unverified. |
| YouTube home | Responsive direct-child grid, search prompt and optional verified Shorts shelf. Card recycled, shelf hidden, updated and reopened. | The original implementation missed the signed-out search prompt. After correction, the live panel changed from 700 to 640 px and back at 1440 px. Populated feed tested on fixtures only. |
| YouTube results | Native list, wrapped title, filters and card spacing. Replaced view on the same document. | Search for railway activated and restored. Suitable for supervised search review. |
| YouTube watch | Dark surround, grouped metadata, separate queue, optional recommendations and theatre fallback. Silent local WebM advanced and paused on the same element across toggles. | Fixture trial only. The local fullscreen transition passed. Live playback, ads, casting, caption rendering, transcripts and mini-player need manual checks. |
| IRCTC search | Paired stations, labelled date and class controls, native search. Keyboard selection, swap, calendar through disable, validation and login fallback. | Public landing page failed with ERR_HTTP2_PROTOCOL_ERROR. Synthetic trials only. |
| IRCTC train list | Group boundaries, times, class, fare and status. Second journey updated, moved and restored with same disabled action. Broken identity and no service retained native presentation. | Synthetic trials only. No public search or transaction submitted. |

Live observations were made in a temporary signed-out test browser with GET-only resource loading at 1440×900 and 390×900. Routes were `en.wikipedia.org/wiki/Rail_transport`, `www.youtube.com/`, `www.youtube.com/results?search_query=railway`, `timesofindia.indiatimes.com/` and `www.irctc.co.in/nget/train-search`. The live checks covered landmark detection, viewport width and marker removal where available. They did not reproduce full normal network behavior. The desktop and narrow captures are synthetic. Hindi text in the Wikipedia fixture tests glyphs within mixed-language prose.

## Reproduction

Windows, Node 26.9.0, Playwright 1.66.1 and Chrome for Testing 161.0.8219.4. The first browser command could not resolve Playwright. Installing it outside the extension restored the baseline of seven unit and three browser passes. Chrome sandboxing stayed enabled. The tests load this directory through CDP in a disposable profile.

```powershell
npm.cmd install --prefix "$env:TEMP\asterick-cf-tools" --no-audit --no-fund playwright@1.66.1
$env:NODE_PATH="$env:TEMP\asterick-cf-tools\node_modules"
& "$env:NODE_PATH\.bin\playwright.cmd" install chromium --no-shell
$env:CF_EVIDENCE="$env:TEMP\asterick-cf-evidence"
node --test (Get-ChildItem tests/*.test.js).FullName
node --test (Get-ChildItem tests/*-browser.cjs).FullName
node tools/measure-calm.cjs
```

The follow-up run passed 7/7 unit tests and 22/22 browser tests. New cases cover the empty YouTube feed and nested IRCTC widgets with floating labels. Both live IRCTC routes timed out on retry, so the updated recognition is still unverified on the real site. The browser count includes the three original Amazon and scanner regressions. Main changes are in `manifest.json`, `content/calm-sites.{js,css}`, `content/content.js`, `popup/popup.js` and `engine/page-scanner.js`. The browser fixtures and comparison gallery are in `tests/calm-browser.cjs` and `tests/fixtures/calm-comparison.html`.

Open `$env:CF_EVIDENCE\index.html` after the full run. There are 80 PNGs, with four states for each of ten page types at 1440×900 and 390×844. All 20 static original/restored file pairs matched by SHA-256 in the review run. The after-interaction captures show current native state. Playback evidence comes from assertions in the independent silent video test. Screenshots alone cannot verify playback.

### Regression coverage and limitations

- **CF01–CF03** covered an actual popup document targeting a tab opened before installation, two repeat script injections, widget off/on, reload, another tab, unsupported pages and a deceptive hostname. The popup ran as an extension tab in the background. Recheck real toolbar focus behavior manually.
- **CF04–CF07** covered DOM changes, root replacement, queued disposal, article history and ten on/off cycles over ten history changes. No remaining generated contents or role markers in the repeated-cycle test. Dedicated back-forward cache, heap retainer and all possible class-drift cases remain open.
- **CF08–CF10** checked page width at 1440, 1024, 768, 390 and 320 CSS px and 200% desktop browser zoom. Wikipedia exercised forced colours and reduced motion, a focused button under the launcher, spacing, selection and the visible line after disable. Independent size and master reset were checked. Manually check all fonts, colour replacement and contrast including visited links, dark surfaces, disabled actions and popovers. Use a screen reader to check native headings, current section, dialog focus and announcements. These are not compliance results.
- **CF11–CF12** exercised private form text, editable prose, labelled controls, PDF context, sensitive URLs, IRCTC login and route changes. Tests check sentinel exclusion in reports, events, console text, generated UI and storage. The fixture runner rejects unexpected page traffic. No scanner release audit or guarantee about arbitrary third-party markup is implied.
- **CF13–CF14** covered Amazon search, filters, product, Pay, restoration, generic article and form paths and native fallback. Recheck live host redesigns and removal of styles during navigation. Deliberate CSS removal, renderer exceptions and complete browser restart recovery have no dedicated assertions.

### Performance

The local 1440×900 stress fixture starts at 100 cards and appends ten batches of 20 while scrolling. Three consecutive page loads per condition include warm runs. The on condition also adds and removes a shelf per batch to exercise JavaScript. Enable/dispose time covers the site controller and synchronous layout in the isolated world. The first frame after inserting and checking CSS is measured separately from the appearance of a new shelf button. These measurements exclude browser startup and popup messaging.

| Measurement | Median | Worst |
| --- | ---: | ---: |
| Native first frame | 3.5 ms | 6 ms |
| Extension off first frame | 4 ms | 7 ms |
| Extension on first frame | 5 ms | 11 ms |
| Enable | 2.4 ms | 4.7 ms |
| New shelf button | 75 ms | 79 ms |
| Dispose | 3.9 ms | 4.1 ms |

No recorded long tasks, sampled frame gaps over 33 ms or reported layout shifts during the bursts. The largest sampled frame interval was 13 ms. After forced collection, off and disposed runs each had 1,415 nodes and 33 JS listeners. The three disposed samples each used 2,157 KB versus 2,110 KB off. The controller creates one mutation observer and Wikipedia may add an intersection observer. Observer counts were not independently instrumented. Short synthetic runs do not establish long-term memory behavior.

<details><summary>Raw samples in milliseconds and post-collection counters</summary>

```json
[{"mode":"native","enable":null,"disable":null,"bursts":[3,4,3,4,3,4,4,4,4,2],"reconcile":[],"slowFrames":0,"worstFrame":8,"longTasks":[],"shift":0,"cards":300,"nodes":1213,"jsEventListeners":0,"heapKB":861},
{"mode":"native","enable":null,"disable":null,"bursts":[6,4,2,2,3,2,2,4,4,4],"reconcile":[],"slowFrames":0,"worstFrame":8,"longTasks":[],"shift":0,"cards":300,"nodes":1213,"jsEventListeners":0,"heapKB":861},
{"mode":"native","enable":null,"disable":null,"bursts":[2,2,6,2,4,3,3,6,4,2],"reconcile":[],"slowFrames":0,"worstFrame":10,"longTasks":[],"shift":0,"cards":300,"nodes":1213,"jsEventListeners":0,"heapKB":861},
{"mode":"off","enable":null,"disable":null,"bursts":[2,3,4,4,4,2,6,4,3,2],"reconcile":[],"slowFrames":0,"worstFrame":10,"longTasks":[],"shift":0,"cards":300,"nodes":1415,"jsEventListeners":33,"heapKB":2110},
{"mode":"off","enable":null,"disable":null,"bursts":[2,4,4,4,4,6,3,7,2,4],"reconcile":[],"slowFrames":0,"worstFrame":10,"longTasks":[],"shift":0,"cards":300,"nodes":1415,"jsEventListeners":33,"heapKB":2110},
{"mode":"off","enable":null,"disable":null,"bursts":[2,6,2,4,4,4,3,3,2,3],"reconcile":[],"slowFrames":0,"worstFrame":10,"longTasks":[],"shift":0,"cards":300,"nodes":1415,"jsEventListeners":33,"heapKB":2110},
{"mode":"on","enable":4.7,"disable":4.1,"bursts":[8,4,5,6,8,5,9,8,11,6],"reconcile":[75,74,79,73,79,77,75,72,79,75],"slowFrames":0,"worstFrame":10,"longTasks":[],"shift":0,"cards":300,"nodes":1415,"jsEventListeners":33,"heapKB":2157},
{"mode":"on","enable":2.3,"disable":3.8,"bursts":[4,4,4,4,4,5,5,5,6,6],"reconcile":[75,70,77,77,77,75,75,74,74,79],"slowFrames":0,"worstFrame":5,"longTasks":[],"shift":0,"cards":300,"nodes":1415,"jsEventListeners":33,"heapKB":2157},
{"mode":"on","enable":2.4,"disable":3.9,"bursts":[4,3,4,4,4,4,5,5,6,6],"reconcile":[71,70,75,74,77,75,75,75,74,75],"slowFrames":0,"worstFrame":13,"longTasks":[],"shift":0,"cards":300,"nodes":1415,"jsEventListeners":33,"heapKB":2157}]
```

</details>

### Voluntary study sheet

Use equivalent tasks, alternating which layout comes first. Keep keyboard and pointer trials separate. Use anonymous trial IDs only. Do not enter real travel data.

| Task | Count as an error |
| --- | --- |
| Find a Wikipedia section, follow its footnote and return | Wrong target or lost passage |
| Open the lead story, find the update time and read the last paragraph | Wrong article, promotion or time |
| Find a test video, enable captions and return from fullscreen | Wrong video, missing control or interrupted playback |
| Compare two synthetic journeys by date, class, fare and status | Wrong train, association or unintended action |

Record layout, input method, completion, elapsed seconds, mistakes, backtracks, help requests and effort from 1 (easy) to 5 (very hard). Ask “What was harder to find?” and “What would you keep?” Report counts with denominators. No participant sessions were conducted.
