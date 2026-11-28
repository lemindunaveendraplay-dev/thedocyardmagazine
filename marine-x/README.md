# Marine X — introductory website

A one-page scroll film for the Marine X shipping ERP. A three.js ocean voyage runs from dawn through an open-water noon, a storm with rain and lightning, a moonlit night watch and landfall, then loops back to dawn. Each chapter introduces one ERP module.

## Run locally
ES modules don't load from `file://`, so serve the folder over HTTP:

    cd marine-x && python3 -m http.server 8000   # open http://localhost:8000

It works as-is on GitHub Pages, Netlify or any static host. It has no build step, and three.js r160 is included in `vendor/`.

## Things to edit
- **Demo link**: in `app.js`, search for `your-domain.com` and replace it with your real booking or email link.
- **Chapter / module text**: the `CHAPTERS` and `VESSEL` objects in `app.js`, plus the panels in `index.html`.
- **Images**: `assets/stills/*.jpg` were rendered from the scene. You can replace them with real ship photos under the same file names.

## URL options
- `?q=0` gives full quality. `?q=0` to `?q=6` sets one of seven quality levels; by default the level is picked from the device and lowered if the frame rate drops.
- `?still=0.54` renders one frame of the voyage (0–1) with the UI hidden. This is how the stills were made.
