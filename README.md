# Final-Year-Project

Asterick is a Chrome extension that lets readers adjust a page’s appearance and focus on its content. The latest development build adds a passive scanner that identifies page elements such as articles and product cards.

## Run Asterick

1. Clone this repository and open `chrome://extensions` in Chrome.
2. Enable **Developer mode**, click **Load unpacked**, and select [asterick/extension](asterick/extension), the folder containing the Scanner Dev manifest.
3. Open or refresh a regular web page and click Asterick in the extensions menu.

## Project layout

| Folder | Contents |
| --- | --- |
| [asterick/extension](asterick/extension) | 0.8.0 Scanner Dev, including the popup, content scripts, service worker, scanner engine, AI diagnostics, docs, and tests |
| [asterick/versions](asterick/versions) | Independently loadable milestones for 0.2.0, 0.4.1 Find & Focus, 0.7.0, and the 0.8.0 visual adjustments release |

To try a milestone, disable the active Asterick build and load the milestone’s folder through **Load unpacked**.

## Run the scanner tests

From the repository root, use Node.js with its built-in test runner.

```sh
node --test asterick/extension/tests/page-model.test.js
```
