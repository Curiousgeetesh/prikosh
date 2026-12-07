# Architecture

PriKosh is a client-side React SPA plus a build-time data pipeline and one
small Netlify Function. The browser talks to two public, CORS-open APIs;
everything that can't be fetched from a browser is pre-baked to static JSON;
`netlify/functions/market-indices.mjs` relays NSE index levels (Yahoo as
fallback) for the Market Pulse and Sector pulse widgets.

```
scripts/pipeline/build-data.mjs      ← Node, run monthly
        │  Kuvera list + details, MFAPI list (ISIN join), Groww portfolios
        ▼
src/data/{leaders,holdings,categories}.json   ← committed, versioned
        │
        ▼
Vite build ── React SPA ── live calls at runtime:
                             api.mfapi.in     (NAV history, search)
                             api.kuvera.in    (fund metadata, by name-match)
```

## Frontend layout

```
src/
  main.tsx            router, query client, lazy-loaded routes
  App.tsx             shell: sidebar, topbar (search, Explain pill, theme)
  styles/
    tokens.css        the design system: brand colors, chart palette, type, motion
    base.css          reset + shared primitives (cards, tables, tabs, badges…)
    shell.css         sidebar/topbar/bottom-nav, metric tiles
  lib/
    analytics.ts      ALL math: returns, CAGR, rolling, risk, XIRR, SIP/SWP/lumpsum
                      backtests, goal planner, portfolio overlap. Pure functions.
    api.ts            fetchers + response parsing for MFAPI/Kuvera/holdings
    benchmarks.ts     index-fund proxies used for beta/alpha/capture
    explain.ts        the Explain-mode one-liners (single source of truth)
    exposure.ts       "My exposure map": stock master lookup (symbol/ISIN/name/
                      typo-tolerant), fund look-through, sector-vs-market
                      concentration, sectors to explore. Pure functions.
    holdingsImport.ts broker CSV/XLSX (zip+XML read in-browser, no library)
                      and screenshot-text parsing into rows to review
    casImport.ts      CAS statement text → funds (INF ISIN → scheme code)
                      and shares (INE ISIN → stock master), with values
    pdfText.ts        on-device PDF → text lines (pdf.js, lazy-loaded),
                      password-protected statements included
    ocr.ts            on-device screenshot reader (Tesseract.js, lazy-loaded);
                      a swappable ScreenshotReader interface
    format.ts         ₹, lakh/crore, %, dates — Indian conventions
    storage.ts        localStorage: watchlist, theme, explain, recents
  hooks/
    useAppState.tsx   context: theme, Explain mode, watchlist
    useFundData.ts    TanStack Query wrappers (1h NAV cache, 12h metadata cache)
  components/
    charts.tsx        Recharts wrappers with one shared visual grammar
    ui.tsx            MetricTile, Section, Explain, empty/error/skeleton states
    FundSearchBox.tsx typeahead over the full scheme universe
    exposure/         My exposure map (Overlap page): ExposureMap (inputs),
                      ImportHoldings (drop/paste/choose → review table),
                      StockPicker (typeahead over every NSE stock), ExposureReport
  pages/
    Home, FundDetail, Leaders, Compare, Overlap, Calculators, Tax, Guide
```

## Key decisions

**All analysis is client-side, from raw NAV series.** MFAPI serves complete
inception-to-date NAV history per scheme (~50–300 KB) with open CORS. Every
return, ratio and backtest is computed in `lib/analytics.ts` from that series —
no third-party "computed" numbers except the Leaders page rankings (Kuvera's
published returns, chosen so the page renders instantly without a thousand NAV
fetches).

**Kuvera metadata is matched by normalised scheme name.** Kuvera has no lookup
by AMFI code or ISIN from the browser. The client fetches Kuvera's full fund
list once (CORS-open, cached), builds a `normalised-name → code` map (validated:
1,700+ growth plans, ~4 collisions), and then hits the fund detail endpoint
directly. Metadata is a nice-to-have: pages render fully without it.

**Holdings are build-time data.** Stock-level portfolios come from Groww's
fund pages (monthly SEBI disclosures), which have no CORS — a browser cannot
fetch them. The pipeline resolves each leader fund, parses the embedded JSON,
and bundles `holdings.json` (lazy-loaded, ~1 MB, only on pages that need it).
A live CORS-proxied fallback covers some non-bundled funds, best-effort.

**Benchmarks are index funds, not indices.** Free, licensed index data doesn't
exist; a Nifty 50 index fund's NAV is the index minus a few bps of tracking
error. Good enough for beta/alpha/capture at retail precision, and the UI says
which proxy fund is in use.

**Route-level code splitting.** Recharts and the holdings bundle stay out of
the initial load; the first paint is the Home page at ~107 KB gzipped.

**My exposure map looks through funds and compares with the market.** Each
fund the user holds is opened up into its disclosed stocks (× amount held) and
added to their direct stocks, merged per company by a normalised name key, so
"HDFC Bank" held directly and inside two funds is one row. Sector shares are
taken over looked-through equity and compared with the Nifty 500's sector mix,
read from a Nifty 500 index fund's portfolio in the same 10-sector taxonomy
the fund holdings use. Levels are relative to the market, with absolute caps
(`sectorLevel` in exposure.ts), so 33% in Financials (market ≈ 30%) is "in
line" while 12% in Real Estate (≈ 1%) is "high". "Sectors to explore" are
those under 60% of their market weight; suggested funds come from the bundled
portfolios and skip any fund heavier than the market in the user's most
over-weight sector.

**Imports never leave the device.** CSV/XLSX are parsed in the browser.
Screenshots are read by Tesseract.js in a web worker after a contrast/dark-mode
pass; its engine and English model (~4 MB) download from jsDelivr on first use.
OCR quirks are handled in `holdingsImport.ts`: a misread ₹ (as ¥, %, or a
stray leading 3/2) is undone using Indian digit grouping; values come from a
"Current" label, else qty × LTP, else invested + P&L, else the largest
unlabelled figure; and of two page-segmentation readings the one whose values
agree with qty × avg price wins. Every row then goes through a review table
before it is used.

**"What if I switch?"** (SwitchSimulator.tsx) re-runs computeExposure with money moved from one held fund into another (any fund with a portfolio, or a "Try switching into this" pick from the explore cards) and shows before/after per sector against the market; it calls out any sector the move would push to "high". Apply rewrites the fund list; nothing changes before that.

**My portfolio (`pages/MyPortfolio.tsx`, `lib/portfolio.ts`).** The CAS
statement's funds, units, cost and full transaction history are kept in
localStorage only and valued with each fund's latest NAV. FIFO purchase lots
drive cost, gains, holding periods and tax; XIRR uses every purchase and
redemption. The commission check compares each regular plan with its direct
twin (same scheme and option, found by `findDirectTwin`) by measuring both
NAV histories' 3-year returns, so the gap is real, not an assumed TER. The
report card compares 3y/5y returns with the category average from the fund's
factsheet and leaves a fact unmarked when there is no average. The tax
planner covers equity-oriented funds only (12-month clock, ₹1.25 lakh LTCG
exemption) and never suggests selling ELSS units still in their lock-in.
"Download PDF report" is the browser's print-to-PDF with print styles in
base.css. Holdings for funds outside the bundle come from
`netlify/functions/fund-holdings.mjs` (Groww fund page, CDN-cached a day);
an unbundled regular plan uses its direct twin's bundled portfolio.

**Hindi.** A toggle beside Explain switches the Explain lines
(`lib/explain.hi.ts`) and navigation to Hindi; Noto Sans Devanagari loads only
when Hindi text is on screen. Page copy stays English.

**My portfolio (`pages/MyPortfolio.tsx`, `lib/portfolio.ts`).** The CAS
statement's funds, units, cost and full transaction history are kept in
localStorage only and valued with each fund's latest NAV. FIFO purchase lots
drive cost, gains, holding periods and tax; XIRR uses every purchase and
redemption. The commission check compares each regular plan with its direct
twin (same scheme and option, `findDirectTwin`) by measuring both NAV
histories' 3-year returns, so the gap is real, not an assumed TER. The report
card compares 3y/5y returns with the category average from the fund's
factsheet and leaves a fact unmarked when there is no average. The tax planner
covers equity-oriented funds only (12-month clock, Rs 1.25 lakh LTCG
exemption) and never suggests selling ELSS units still in their lock-in.
"Download PDF report" is the browser's print-to-PDF with print styles in
base.css. Holdings for funds outside the bundle come from
`netlify/functions/fund-holdings.mjs` (Groww fund page, CDN-cached a day); an
unbundled regular plan uses its direct twin's bundled portfolio.

**Hindi.** A toggle beside Explain switches the Explain lines
(`lib/explain.hi.ts`) and navigation to Hindi; Noto Sans Devanagari loads only
when Hindi text is on screen. Page copy stays English.

**CAS statements fill the fund list in one drop.** A CAMS/KFintech CAS (or an
NSDL/CDSL depository CAS, which also carries shares) is opened with pdf.js on
the device; the password (PAN, or PAN + DOB) is used only to decrypt and is
never stored. Text runs are rebuilt into lines by baseline. Every holding is
found by its ISIN; the value is the labelled "Market Value on…" / "Valuation
on…" figure (folios of one scheme add up), else a table row where units ×
NAV ≈ value. ISINs map to scheme codes through `src/data/isin-map.json`
(AMFI NAVAll + MFAPI, built by `build:data:search`).

## Design system

Tokens live in `styles/tokens.css`: a research desk, not a landing page.
White panels on a cool grey page, sapphire (#2440A8) for brand, links and
the active state, marigold reserved for the Explain layer; gain/loss keep
green/red. One typeface, Mona Sans (variable width and weight), at medium
weights: headings 600, body 400, the wordmark the only wide setting. Every
number uses tabular figures (`.mono` / `.num` are the same face, aligned).
Small radii (6/8px), borders instead of shadows, sentence case throughout
(no tracked all-caps labels), no entrance animations on sections. Shaped in
Dec 2026 after reviewing Groww, Zerodha, Kuvera, Value Research and
Tickertape. Chart series colors are a fixed 8-slot categorical palette
validated for colorblind separation and contrast against both surfaces.

Motion carries meaning or answers an action, and is off under
`prefers-reduced-motion`. The one orchestrated moment is the home panel
(`FundXray.tsx`, data baked by `build:data:hero`): a sample fund's sector
bar sweeps in beside the Nifty 500's, then its top holdings grow; switching
fund morphs the bars. Otherwise: the market ticker (pauses on hover/focus),
active nav items and range tabs that slide to the choice (framer
`layoutId`), sparklines that draw in when data lands, and bars that grow
from their baseline on first render.

**The desk is live.** Everything below reads the one `['market-indices']`
query (refetched every 60 s, CDN-cached 60 s): the market state beside the
ticker (open / pre-open / closed / holiday with a ticking countdown, from
`lib/marketClock.ts`; holidays are inferred when the feed's newest print
isn't from today during session hours), "Updated Xs ago" on Market pulse,
values that flash green/red when a refresh moves them (`LiveNumber`), each
index's position within today's low-high, the "Sectors today" heatmap and
Nifty 500 breadth (advances/declines, NSE source only). Clock timers pause
while the tab is hidden (`useNow`).

**Explain mode** is the product's signature: `explain.ts` holds one plain-
language line per metric; the `<Explain>` component renders it under any
number when the global toggle (topbar pill, on by default, persisted) is
active.

## Testing / verification

`scripts/smoke.mjs` drives the dev server in headless Chrome (Playwright,
`channel: 'chrome'`): loads every page with real network data, exercises
category switching, SIP/SWP tabs, theme toggle and a mobile viewport,
screenshots each state, and fails on any console/page error.
