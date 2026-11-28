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
