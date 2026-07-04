# Architecture

PriKosh is a client-side React SPA plus a build-time data pipeline. There is no
backend of our own: the browser talks to two public, CORS-open APIs, and
everything that can't be fetched from a browser is pre-baked to static JSON.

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
    format.ts         ₹, lakh/crore, %, dates — Indian conventions
    storage.ts        localStorage: watchlist, theme, explain, recents
  hooks/
    useAppState.tsx   context: theme, Explain mode, watchlist
    useFundData.ts    TanStack Query wrappers (1h NAV cache, 12h metadata cache)
  components/
    charts.tsx        Recharts wrappers with one shared visual grammar
    ui.tsx            MetricTile, Section, Explain, empty/error/skeleton states
    FundSearchBox.tsx typeahead over the full scheme universe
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

## Design system

Tokens live in `styles/tokens.css`: indigo ink on warm paper (light) /
indigo night (dark), marigold reserved for the Explain layer and guidance.
Chart series colors are a fixed 8-slot categorical palette validated for
colorblind separation and contrast against both surfaces (see
`docs/DESIGN.md` notes in tokens.css comments). Display face: Bricolage
Grotesque; body: Figtree; data/mono: IBM Plex Mono.

**Explain mode** is the product's signature: `explain.ts` holds one plain-
language line per metric; the `<Explain>` component renders it under any
number when the global toggle (topbar pill, on by default, persisted) is
active.

## Testing / verification

`scripts/smoke.mjs` drives the dev server in headless Chrome (Playwright,
`channel: 'chrome'`): loads every page with real network data, exercises
category switching, SIP/SWP tabs, theme toggle and a mobile viewport,
screenshots each state, and fails on any console/page error.
