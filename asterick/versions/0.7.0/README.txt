ASTERICK ACCESSIBILITY ASSISTANT 0.7.0 — GLASS FOCUS
===================================================

IMPORTANT: THIS IS AN UPDATE TO YOUR EXISTING ASTERICK EXTENSION.
Do NOT click “Load unpacked” for this folder. That would create a second Asterick entry.

WHAT THIS VERSION CHANGES
-------------------------
- Replaces the near-monochrome look with glass-inspired translucent surfaces.
- Preserves the original hue: orange can become peach glass, red can become rose glass, green can become mint glass.
- Adds blur, translucent layered backgrounds, subtle edge highlights and restrained shadows to selected saturated DOM surfaces.
- Product images and posters remain colourful; they are only gently desaturated when identified as promotional artwork.
- Recognized advertisement regions are moderately muted rather than made nearly invisible.
- Keeps dynamic scanning, Calm Focus intensity, colour-treatment choices, font family, text size, line spacing, letter spacing and High Contrast.
- The popup and floating star also use a light glassmorphism appearance.
- No global grayscale filter is used by Calm Focus. High Contrast remains a separate opt-in setting.

FIX THE TWO-EXTENSION ISSUE FIRST
--------------------------------
1. Open chrome://extensions.
2. Find “Asterick — Calm Focus” version 0.5.0 and turn it OFF. Do not leave its content styles running.
3. Find your ORIGINAL “Asterick - Accessibility Assistant” entry (currently 0.2.0). Click Details and note the folder you use for its unpacked files if visible.
4. Back up that original extension folder.
5. Extract this ZIP and open the inner Asterick_Accessibility_Assistant_0_7_0 folder.
6. Copy manifest.json and the background, content and popup folders from this package INTO THE EXISTING ORIGINAL EXTENSION FOLDER, replacing included files. Keep your assets folder.
7. Do NOT select “Load unpacked”. Go back to chrome://extensions and click Reload on the original Accessibility Assistant entry. Its version should become 0.7.0.
8. If a separate “Asterick — Calm Focus” entry remains, keep it disabled or remove it after confirming the update works. Only the original 0.7.0 should be enabled.
9. Refresh Amazon with Ctrl+Shift+R. Old page styling can remain until refresh.

TEST
----
Start with Calm Focus ON, Balanced intensity, and “Glass pastels (preserve hue)”. Check saturated Amazon deal cards: they should become translucent/pale and retain their colour, while product photographs remain recognisable. Try Gentle if the effect is too strong. Use Restore original appearance to undo supported changes.

LIMITATION
----------
This is adaptive DOM styling, not full image reconstruction. Text baked into an image stays part of that image; Asterick can gently soften that artwork but cannot re-typeset its text independently. Some complex sites may have custom styles that resist or override part of the treatment.

VALIDATION
----------
The manifest JSON and JavaScript syntax were checked. It has not been run within your Chrome session; please validate on Amazon and Times of India.
