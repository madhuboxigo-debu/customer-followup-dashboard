# Customer Follow-up Website — project files

## Files

- `index.html` — page structure and entry point
- `style.css` — layout and visual styling
- `app.js` — dashboard interactions, table, filters, and column customization
- `importer.js` — Excel/CSV import handling
- `local.js` — browser-side persistence helpers
- `supabase/` — optional database schema and setup notes

## Run locally

Open `index.html` in a modern browser. No build step is required for this static version. For hosting, put these files at the root of a static site (for example, GitHub Pages).

## Data storage note

This version saves records in the current browser on the current device. The files in `supabase/` describe a possible Supabase database schema; the website does not yet connect to that database, so records do not sync across devices.

Customer spreadsheet records are not included in this package.
