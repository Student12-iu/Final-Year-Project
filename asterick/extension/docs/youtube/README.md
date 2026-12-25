# YouTube Calm Focus

Calm Focus adds a topic row, a scrollable video list and a preview to desktop YouTube. Selecting a row updates the preview. Choose **Play** to open the video in YouTube’s own player.

## Getting started

1. Open `chrome://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select the `asterick/extension` folder containing `manifest.json`. If Asterick is already installed, click **Reload** on its extension card.
3. Refresh YouTube, open the Asterick toolbar popup and enable **Calm Focus**. The setting survives a page refresh.

## Browsing videos

- **All videos** shows Home recommendations. Scroll down in the video list to load more and back up to revisit earlier rows. The list renders up to 18 rows at a time. The loaded count includes videos outside that window.
- **Topics** open YouTube’s video search for the selected label. For example, Football can show more than the football videos already on Home. YouTube ranks the results and may save the search according to your account settings.
- **Filter loaded** limits topic selection to the current page. This mode groups videos using titles, channel names and shelves. Use **List videos** to see individual matches when collections are available.
- **YouTube filters** reveals YouTube’s own topic controls. **Original layout** returns to the native page without changing the saved preference. Choose **Back to Calm Focus** to return or **Turn off Calm Focus** to disable it across tabs.

With a topic focused, use Left and Right to move, Home and End to jump, and Enter to select. You can also swipe the row or use its arrow buttons.

## Other views

On Watch, use available chapters and transcript controls alongside the native player. History groups loaded records by date and supports local filtering. Playlists opens the original collection from its preview. Sign-in prompts, unavailable content and unsupported layouts can remain in YouTube’s original interface.

## Verification

After reloading the extension, check that the Explore heading clears the YouTube header. Open Football, scroll until the loaded count increases, then scroll back to the first row. Try another topic and return to All videos. If YouTube stops supplying results, use the retry control or check the original layout.

The integration lives in [youtube.js](../../content/youtube.js) and [youtube.css](../../content/youtube.css). Run the focused browser tests from the extension directory with Node.js, Playwright, Chromium and FFmpeg installed. Install axe-core for accessibility checks when `YT_QA` is set.

```powershell
node --test --test-name-pattern="YouTube" tests/calm-browser.cjs
```

The automated cases use synthetic pages. The optional [live check](../../tests/stream-live.tmp.cjs) opens public YouTube in a separate browser profile. Set `YT_QA` to an output directory with a `screens` subfolder before running it. Live results and counts vary.
