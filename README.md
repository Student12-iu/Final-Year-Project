# Final-Year-Project

Asterick is a Chrome extension that lets readers adjust a page’s appearance and focus on its content. On Amazon storefronts, **Calm Focus Mode** applies the plum shopping theme across pages and displays search results as a responsive product grid.

## Run Asterick

1. Clone this repository and open `chrome://extensions` in Chrome.
2. Enable **Developer mode**, click **Load unpacked**, and select [asterick/extension](asterick/extension), the single extension folder.
3. Open or refresh a regular web page and click Asterick in the extensions menu.

## Run the extension tests

From the repository root, use Node.js with its built-in test runner.

```sh
node --test asterick/extension/tests/*.test.js
```
