# PriKosh — project notes for Claude Code

Live at **https://prikosh.netlify.app** (Netlify site "prikosh", owner's account).
React 19 + TypeScript + Vite SPA; all analysis computed client-side from live NAV data.
Read docs/ARCHITECTURE.md, docs/DATA.md and docs/METRICS.md before touching data or math.

## Commands

- `npm run dev` — local preview at http://localhost:5173
- `npm test` — golden tests for analytics, exposure map and holdings import (must pass before deploy)
- `npm run validate` — cross-checks computed returns vs Kuvera's published numbers (network)
- `npm run build` — typecheck + production build to dist/
- `node scripts/smoke.mjs` — drives every page in headless Chrome (needs dev server running)
- `npm run build:data && npm run build:data:factsheets && npm run build:data:search && npm run build:data:stocks && npm run build:data:hero` — monthly data refresh (~6 min)
- `SMOKE_BASE=http://localhost:4173 node scripts/smoke.mjs` — smoke against `npm run preview` (dev mode's first search load is slow)
- `npx netlify-cli deploy --prod --dir dist` — deploy to prikosh.netlify.app

## Release checklist

1. `npm test` passes
2. `npm run build` clean
3. `node scripts/smoke.mjs` → "no browser errors"
4. `npx netlify-cli deploy --prod --dir dist`

## Hard-won facts (do not rediscover)

- MFAPI: dates DD-MM-YYYY newest-first, nav is a string; /mf/search matches whole words only — that's why search uses the local index (src/lib/searchIndex.ts)
- Kuvera: `aum` is ₹ million (÷10 = crore); `returns.year_5 = 0` means "older than fund", not zero; `fund_name` is the AMC, `name` is the fund; rate-limits after ~2k rapid calls
- Groww holdings have no CORS — build-time pipeline only
- Explain-mode copy lives in src/lib/explain.ts — one plain-language line per metric; keep that voice
- No disclaimer/source-caveat text in the UI (user's explicit call) — sourcing lives in docs/
- Exposure map: sectors use Groww's 10-sector taxonomy everywhere; `nameKey()` (analytics.ts) must match `build-stocks.mjs`
- OCR: ₹ comes back as ¥ / % / a stray leading 3 — `repairRupees()` undoes it via Indian digit grouping; Kite's "Invested" is never current value; new OCR quirks → add the raw Tesseract text as a test fixture in holdingsImport.test.ts
- CAS import: funds and shares are keyed by ISIN; isin-map.json comes from AMFI NAVAll (`build:data:search`). Test PDFs: scripts/.smoke/sample-cas.pdf is a dummy encrypted CAS (gitignored); new statement layouts → add their extracted text lines as a fixture in casImport.test.ts
- MFAPI sometimes drops CORS headers (seen 2026-12-01); api.ts then reads via our relay netlify/functions/mfapi.mjs, then public CORS proxies (local dev uses the deployed relay)
- Market pulse (netlify/functions/market-indices.mjs): NSE returns 403 to Netlify and Yahoo returns 429 to any Node client, so live rows usually come from Google Finance quote pages (13 of 15 indices; no Midcap 150 or Healthcare; only 1D/5D/1M ranges). The parser is pinned by src/lib/marketIndicesFunction.test.ts
