# GEOINTEL website

Static site (Vite + TypeScript, D3 map) showing the daily global risk snapshot in Russian and
English: probability map by event type and horizon, country details with 90% ranges, changes
since the previous data update and since the visitor's last visit (kept in the browser),
method and sources.

The site reads `data/risk.json` (schema `geointel-risk-snapshot-v1`, see
`docs/RISK_ENGINE.md`). In production the Risk snapshot workflow copies the latest snapshot
into the build and deploys to GitHub Pages.

Look and layout: `docs/design/direction-2026-12-24.md` (principles, colours, sizes); every
colour and size is a token at the top of `src/style.css`.

## Run locally

```sh
cd frontend
npm ci
cp /path/to/risk.json public/data/risk.json   # e.g. from the risk-data branch
npm run dev
```

## Checks

```sh
npm run build
npx playwright install chromium
npm test   # serves the dev server with a fixture snapshot
```

## Map and charts

`src/map/` (world map, small map of one country) and `src/charts/` (probability scale, level history,
comparison, before → after, reliability, escalation paths) do not know the design. They take colours
from its CSS variables; the short list of names is at the top of `src/charts/charts.css` and
`src/map/map.css`, and a design overrides any of them in its own `:root`. A page calls
`drawMap` (`src/map.ts`) with a colour class, a text and facts for every country.

- `tests/colors.spec.ts` checks the risk colours the page really uses: neighbouring steps, three
  kinds of colour blindness, borders, print. Run it after any change of the palette.
- `node scripts/build-map.mjs` rebuilds the geometry (only when `world-atlas` or the list of
  disputed territories changes).
- `node scripts/level-history.mjs` makes the data for the level line on a country page. The
  publishing workflow does not run it yet, so the line is hidden on the live site.

Boundaries: Natural Earth via World Atlas.
