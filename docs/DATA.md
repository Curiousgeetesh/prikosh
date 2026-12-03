# Data sources

Every source below was verified with real requests when this project was
built (July 2026). If something breaks later, re-verify with `curl` first —
these are public, unauthenticated endpoints and they do evolve.

## Live (called from the browser)

### MFAPI.in — NAV history and search
- `GET https://api.mfapi.in/mf/search?q=<text>` → `[{schemeCode, schemeName}]`
- `GET https://api.mfapi.in/mf/<schemeCode>` → `{meta, data: [{date, nav}]}`
- **Gotchas:** dates are `DD-MM-YYYY` strings, `nav` is a string, ordering is
  newest-first (we reverse), non-trading days are simply absent.
- CORS: `access-control-allow-origin: *`. No rate limit observed.
- This is AMFI's official daily NAV data, republished as JSON.

### Kuvera public API — fund metadata
- `GET https://api.kuvera.in/mf/api/v4/fund_schemes/list.json` — the full
  universe as `{Category: {SubCategory: {AMC: [{c, n, v, …}]}}}`. `c` is the
  Kuvera code (`…-GR` = growth option), `n` the name, `v` volatility.
- `GET https://api.kuvera.in/mf/api/v5/fund_schemes/<CODE>.json` — array of
  one object: `expense_ratio` (string), `aum` (**₹ million — divide by 10 for
  crore**), `fund_rating`, `crisil_rating` (a risk label, not a rating),
  `fund_manager` (semicolon-joined), `returns.{year_1,year_3,year_5,inception}`
  (**0 means "window older than the fund", treat as null**), `direct` (`Y`/`N`),
  `plan` (`GROWTH`/…), `ISIN`, `start_date`.
- CORS: echoes any Origin. Rate-limited when hammered (~2k requests in
  minutes) — the pipeline retries with backoff; the client makes 2 calls/page.
- Browser lookup path: full list → normalise names (lowercase, strip
  punctuation, drop fund/plan/option/scheme/the/of, sort tokens) → map to code.

## Build-time (the pipeline — `npm run build:data`)

### Groww fund pages — stock-level portfolios
- Resolve: `GET https://groww.in/v1/api/search/v3/query/global/st_query?query=<name>`
  → entities with `entity_type: "Scheme"`, `search_id`, `scheme_code` (AMFI code).
- Fetch: `GET https://groww.in/mutual-funds/<search_id>` → parse
  `<script id="__NEXT_DATA__">` → `props.pageProps.mfServerSideData.holdings`:
  `company_name`, `corpus_per` (% of portfolio), `sector_name`,
  `stock_search_id` (stable cross-fund stock id), `nature_name`
  (EQUITY/DEBT/…), `portfolio_date` (disclosure month).
- **No CORS** — that's why this is build-time only. The pipeline throttles
  (4 concurrent, 300 ms pauses) and matches `scheme_code` to be sure it got
  the right plan.

### MFAPI full list — ISIN join
- `GET https://api.mfapi.in/mf` (5.7 MB) → `isinGrowth → schemeCode` map,
  used to attach AMFI scheme codes to Kuvera funds.

## Generated files (`src/data/`)

| File | Contents | Size |
|---|---|---|
| `leaders.json` | 21 categories × top 10 direct-growth funds, ranked by 3y return (fallback 1y, inception), with returns/ER/AUM(₹Cr)/volatility/rating/managers/schemeCode | ~120 KB |
| `holdings.json` | Portfolios for every ranked leader (~160 funds, ~15k rows): name, weight, sector, stock id, nature, disclosure date | ~1.5 MB (lazy chunk) |
| `categories.json` | The category menu + universe counts | ~2 KB |
| `isin-map.json` | Fund ISIN → MFAPI scheme code (~18.6k; AMFI NAVAll first, MFAPI list fills older schemes) for reading CAS statements | ~410 KB (lazy chunk, ~110 KB gz) |
| `stocks.json` | Every NSE-listed equity `[symbol, name, ISIN, sectorId]` (~2.8k, ~1.2k with a sector), brand aliases, and the Nifty 500 sector mix | ~160 KB (lazy chunk, 56 KB gz) |

## Stock master (`npm run build:data:stocks`, after `build:data`)

- `GET https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv` — every
  NSE-listed equity: `SYMBOL, NAME OF COMPANY, SERIES, …, ISIN NUMBER`. Needs a
  browser-like User-Agent.
- `GET https://niftyindices.com/IndexConstituent/ind_niftytotalmarket_list.csv`
  and `…/ind_niftymicrocap250_list.csv` — `Company Name, Industry, Symbol,
  Series, ISIN Code` for ~1,000 stocks.
- **Sector precedence:** the sector Groww tags the stock with inside fund
  portfolios (`holdings.json`), so direct and fund exposure share buckets; else
  NSE's index Industry mapped to that taxonomy (`NSE_INDUSTRY` in the script,
  derived by majority vote over ~570 stocks in both sources, Nov 2026); else
  none, and the user picks one.
- **Market mix:** the Groww page of a plain Nifty 500 index fund (Motilal
  Oswal first; momentum/value/equal-weight variants skipped), equity rows
  summed by sector. The script refuses to write if < 900 stocks have a sector
  or the weights don't add up.

## Refresh policy

- **NAV / search / metadata:** live, nothing to refresh.
- **leaders.json + holdings.json:** run `npm run build:data` monthly (AMC
  portfolio disclosures land by the ~10th). The run takes a few minutes and
  logs per-category counts; a Kuvera rate-limit failure is safe to re-run
  after a cool-down.

## Runtime fallback for holdings

For funds not in `holdings.json`, the client tries
`https://mfdata.in/api/v1/schemes/<code>/holdings` directly and then through
public CORS proxies (allorigins, corsproxy.io) — best-effort with a clear
empty-state when unavailable.

## Validation

- `npm test` — golden tests for every formula in `analytics.ts` (offline).
- `npm run validate` — recomputes trailing returns from raw MFAPI NAV series
  and asserts they match Kuvera's independently published returns for a
  spread of real funds (equity/small-cap/mid-cap/index). Run after any change
  to parsing or return math, and periodically in CI.
- `factsheets.json` — benchmark, exit load, launch date, minimums, registrar
  and category-average returns per bundled fund, from Groww disclosures
  (`npm run build:data:factsheets`, run after `build:data`). Popular
  non-leader funds are included via `POPULAR_EXTRAS` in the enrichment script.
