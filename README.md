# Quick Listings

Phone-first web app for capturing garment photos and details, then exporting a
[Crosslist](https://crosslist.com) CSV plus a matching ZIP of photos.

- No build step, no server: plain HTML/CSS/JS. Data stays on the phone (IndexedDB).
- Photos are resized to 1600px JPEGs and named `SKU_1.jpg`, `SKU_2.jpg`, … in the ZIP and the CSV `Images` column.
- Clothing categories and sizes load from Crosslist's public CSV template and are cached for offline use.
- The export screen blocks anything Crosslist would reject (its import is all-or-nothing).

## Run locally
    python3 -m http.server 8000   # then open http://localhost:8000

## Importing into Crosslist
Crosslist › Import › Import from a CSV file → upload the CSV, then the photos ZIP → Map (column names match the template) → Import.

When you change app files, bump `VERSION` in `sw.js` so phones pick up the update.
