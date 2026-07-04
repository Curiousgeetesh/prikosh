# PriKosh — project notes for Claude Code

Live at **https://prikosh.netlify.app** (Netlify site "prikosh", account arorageetesh5@gmail.com).
React 19 + TypeScript + Vite SPA; all analysis computed client-side from live NAV data.
Read docs/ARCHITECTURE.md, docs/DATA.md and docs/METRICS.md before touching data or math.

## Commands

- `npm run dev` — local preview at http://localhost:5173
- `npm test` — 20 golden tests for the analytics engine (must pass before deploy)
- `npm run validate` — cross-checks computed returns vs Kuvera's published numbers (network)
- `npm run build` — typecheck + production build to dist/
- `node scripts/smoke.mjs` — drives every page in headless Chrome (needs dev server running)
- `npm run build:data && npm run build:data:factsheets` — monthly data refresh (~6 min)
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
