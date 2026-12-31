# Quick Listings

Phone-first web app for capturing garment photos and details, then exporting a
[Crosslist](https://crosslist.com) CSV plus a matching ZIP of photos.

- No build step, no server: plain HTML/CSS/JS. Data stays on the phone (IndexedDB).
- Add New opens an item page with the camera live at the top and photos in a row below. Reopened items keep the camera off until the add photo tile is tapped.
- The camera preview shows the whole picture that gets saved. Hold and drag a thumbnail to reorder; tap it to open it full screen, swipe between photos, or delete it.
- Photos are resized to 1600px JPEGs and named `SKU_1.jpg`, `SKU_2.jpg`, … in the ZIP and the CSV `Images` column.
- Clothing categories and sizes load from Crosslist's public CSV template and are cached for offline use.
- Exported items move to Archive once both files are shared or downloaded. The files stay on screen, with an undo.
- Settings › Required for export sets which fields must be filled before an item can be exported. None are required by default.
- Anything Crosslist may reject shows as a warning but doesn't block (its import is all-or-nothing).

## Run locally
    python3 -m http.server 8000   # then open http://localhost:8000

## Importing into Crosslist
Crosslist › Import › Import from a CSV file → upload the CSV, then the photos ZIP → Map (column names match the template) → Import.

## Development and live
- Development: https://joshuathe4th.github.io/quick-listings/ is the root of `main` and updates with every merge.
- Live (public link): https://joshuathe4th.github.io/quick-listings/live/ is the `live/` folder, a copy that only changes when published.
- To publish: run `./publish.sh`, commit `live/`, and merge to `main`. Never edit `live/` by hand.
- Each keeps its own listings, settings and offline cache on the device (`env.js`).

When you change app files, bump `VERSION` in `sw.js` so phones pick up the update.
