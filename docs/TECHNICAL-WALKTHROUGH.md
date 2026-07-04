# PriKosh — The Complete Technical Walkthrough

*How the whole system works, end to end — written simply, structured for explaining to others (including interviewers). Read it twice and you can defend every design decision in this project.*

**Live:** https://prikosh.netlify.app · **Stack:** React 19, TypeScript, Vite, TanStack Query, Framer Motion, Recharts · **Hosting:** Netlify CDN · **CI/CD:** GitHub Actions

---

## 1. The 30-second pitch (memorise this)

> "PriKosh is a mutual fund analytics platform for Indian investors. It computes returns, risk ratios, SIP backtests and portfolio overlap for 37,000+ schemes — **entirely in the browser, from raw daily NAV data**. There is no backend server: live data comes from public APIs, monthly disclosure data is pre-collected by an automated pipeline, and the whole thing deploys itself through CI. Every formula is covered by tests, and computed returns are cross-validated against independently published numbers."

Every phrase in that paragraph is defended in the sections below.

---

## 2. The architecture in one picture

```
                          ┌────────────────────────────────────────┐
                          │              VISITOR'S BROWSER          │
                          │                                        │
   Netlify CDN ────────►  │  React app (HTML/JS/CSS)               │
   (static files)         │  + baked data files (rankings,         │
                          │    portfolios, factsheets, search index)│
                          │                                        │
   api.mfapi.in ───────►  │  live NAV history, per fund            │
   (AMFI daily NAVs)      │                                        │
                          │  ALL COMPUTATION HAPPENS HERE:          │
   api.kuvera.in ──────►  │  returns · risk · XIRR · backtests ·    │
   (fund metadata)        │  rolling windows · overlap              │
                          └────────────────────────────────────────┘

   BUILD TIME (not runtime):
   Groww disclosure pages ──► pipeline scripts ──► JSON files in the repo
   (monthly portfolios)        (Node.js)            (shipped via CDN)

   AUTOMATION:
   git push ──► GitHub Actions: test → build → deploy ──► Netlify
   every 10th ──► GitHub Actions: re-run pipeline → commit → (triggers deploy)
```

**The defining decision: there is no backend.** The "backend work" was moved to two places — the visitor's browser (live computation) and build time (data collection). Interviewers will ask why; the answer is section 3.

---

## 3. Why serverless-static? (the design decision to defend)

| Concern | How this architecture answers it |
|---|---|
| Cost | ₹0/month. Static hosting is free; compute is the visitor's own device. |
| Scale | A CDN serving files doesn't crash. 10 users or 10,000 — each browser does its own math. |
| Security | No database, no API keys in the client, no auth system → near-zero attack surface. |
| Maintenance | Nothing to patch, restart or monitor at 3am. |
| Freshness | NAVs are a **once-daily** feed (AMFI publishes each evening). Nothing about this domain needs a live server. |

The honest trade-off (say this too — it shows maturity): you depend on public third-party APIs, and heavy per-fund computation runs on-device. Both were mitigated: fallbacks + graceful error states for the APIs, and the computation is small (a fund's full NAV history is a few thousand numbers — trivial for a modern phone).

---

## 4. The data layer — where every number comes from

### Source 1: MFAPI (api.mfapi.in) — the live backbone
- **What:** Complete daily NAV history for every AMFI-registered scheme, as JSON. This is official AMFI data republished with open CORS (meaning browsers may call it directly).
- **Used for:** every return, chart, risk ratio and backtest — all computed from this raw series.
- **Quirks handled in code:** dates arrive as `DD-MM-YYYY` strings, NAVs as strings, newest-first ordering (we reverse), non-trading days simply absent.

### Source 2: Kuvera public API — fund metadata
- **What:** expense ratio (with as-of date), AUM, fund managers, rating, risk level, category, minimums.
- **The lookup problem:** Kuvera has no lookup by AMFI code. Solved by **name normalisation**: lowercase → strip punctuation → drop filler words (fund/plan/option) → sort tokens. Validated across 1,700+ schemes with ~4 collisions.
- **Quirks handled:** AUM arrives in ₹ millions (÷10 = crore); a return of `0` means "window older than the fund", not zero.

### Source 3: Groww disclosure pages — monthly portfolios
- **What:** stock-level holdings (company, weight %, sector) that SEBI requires fund houses to disclose monthly. Groww embeds this JSON in its fund pages.
- **Why build-time only:** this source has no CORS — a browser cannot fetch it. So a Node pipeline collects it monthly and bakes it into the site as static JSON (~170 popular funds, ~15,000 holdings rows).
- **Used for:** the portfolio-overlap analyser and the holdings section of fund pages.

### Source 4: Index funds as benchmark proxies (a clever workaround)
- **Problem:** real index data (Nifty 50 etc.) is licensed and paid.
- **Solution:** a Nifty 50 *index fund's* NAV moves identically to the index minus a few basis points of tracking error. So beta/alpha/up-down capture are computed against index-fund NAVs (free, from source 1) — and the UI says which proxy is in use.

---

## 5. The two data paths (this distinction organises everything)

**Path A — LIVE (runtime, browser):** search → fund NAV history → all math. Cached in-browser 30 min, re-checked on tab focus and every 15 min. Fresh daily, forever, with zero maintenance.

**Path B — BAKED (build time, pipeline):** category rankings, portfolios, factsheets, and the search/metadata indices. Regenerated monthly by a scheduled robot, committed to the repo, shipped via CDN. Instant to load, dated visibly in the UI.

Rule of thumb the project follows: **anything that changes daily is fetched live; anything that changes monthly is baked.**

---

## 6. The pipeline (the closest thing to a "backend")

Three Node.js scripts in `scripts/pipeline/`, run monthly by GitHub Actions:

1. **build-data.mjs** — pulls Kuvera's full fund list, fetches details for every direct-growth fund in 21 SEBI categories (~700 funds), ranks each category by 3-year return, joins to AMFI scheme codes via ISIN, then fetches every leader's portfolio from Groww (politely: 4 concurrent, 300ms pauses). Outputs `leaders.json`, `holdings.json`, `categories.json`.
2. **enrich-factsheets.mjs** — re-reads each covered fund's disclosure page for benchmark index, exit load, launch date, minimums, registrar, category-average returns. Outputs `factsheets.json`.
3. **build-search-index.mjs** — bakes the full 37,652-scheme list and the Kuvera name-map into compact JSON, so the browser never downloads megabytes from third parties. Outputs `schemes.json`, `kuvera-map.json`.

**Safety:** the monthly workflow sanity-checks the output (enough categories? enough portfolios?) and runs the test suite **before committing** — a broken refresh can never reach the live site; visitors keep seeing the last good data.

---

## 7. The frontend — how the code is organised

```
src/
├── lib/            THE BRAIN (no UI here)
│   ├── analytics.ts    every formula: CAGR, XIRR, rolling, Sharpe/Sortino,
│   │                   drawdown, beta/alpha, SIP/SWP simulation, overlap
│   ├── api.ts          fetch + parse for all data sources, with fallbacks
│   ├── searchIndex.ts  the instant-search engine
│   ├── explain.ts      one plain-language line per metric (the product's voice)
│   ├── benchmarks.ts   index-fund proxies + auto-selection logic
│   └── format.ts       ₹, lakh/crore, %, Indian date formats
├── hooks/          data-fetching hooks (TanStack Query) + app state
├── components/     reusable UI: charts, search box, tiles, desk widgets
├── pages/          one file per screen (Home, FundDetail, Leaders, Compare,
│                   Overlap, Calculators, Tax, Guide, NotFound)
├── styles/         design tokens (all colours/fonts/spacing) + base CSS
└── data/           the baked JSON from the pipeline
```

The load-bearing principle: **`lib/` is pure logic with zero UI, and `pages/` is UI with zero business logic.** Every formula lives in exactly one place (`analytics.ts`), written as pure functions — which is what makes the whole engine testable.

**Key frontend techniques (name-droppable, all actually used):**
- **Code splitting** — each page loads on demand; the chart library and the 2.8MB scheme index are separate lazy chunks. First paint ships ~110KB compressed.
- **TanStack Query** for caching/refetching — 30-min freshness windows, refetch-on-focus, 15-min polling for the market pulse; a long-open tab picks up new NAVs by itself.
- **Prefetching** — hovering a search suggestion silently downloads that fund's data, so clicking feels instant.
- **Framer Motion** — staggered card entrances, spring-animated numbers, layout animations on category reorder; all disabled under `prefers-reduced-motion`.
- **Design tokens** — one CSS file defines the entire visual system (indigo + marigold, light/dark), so themes swap by flipping one attribute.
- **Error boundaries + skeleton states** — a crash shows a recovery card, a slow fetch shows shimmer placeholders; never a blank page.

---

## 8. The search engine (a great interview story)

**The problem found:** the public search API matches whole words only — typing "para" returned *nothing* (and took 3.6 seconds); "parag" returned 15 results. A real, measured bug.

**The solution built:** a client-side index.
1. The full scheme list ships with the site (346KB compressed from the CDN, baked by the pipeline)
2. On load it's parsed into tokens: `{code, name, lowercase tokens}` for 37,652 schemes
3. Every keystroke scores all schemes: exact-token match > token-prefix match > substring; earlier tokens weigh more; direct/growth plans get boosted; results in milliseconds
4. React's `useDeferredValue` keeps typing smooth while ranking runs
5. Fallbacks in order: baked index → IndexedDB-cached copy → live API

**Result (measured on the live site):** first-ever visit answers a single-letter query in ~1.8s (index still downloading); every visit after that, milliseconds.

---

## 9. The math (what's actually computed)

| Metric | In one line |
|---|---|
| CAGR | `(end/start)^(1/years) − 1` — annualised growth between two NAVs |
| Trailing returns | latest NAV vs NAV on-or-before each anchor date (1W…10Y, YTD, inception) |
| Rolling returns | CAGR for *every possible start date* (5-day steps) → min/median/max/%-positive + consistency bands — the honesty test |
| Volatility | stdev of daily returns × √252 (annualised) |
| Sharpe / Sortino | excess return over risk-free ÷ volatility / downside-only deviation |
| Max drawdown | deepest peak-to-trough fall, with dates and recovery |
| Beta / Alpha / R² / capture | daily-return regression vs the index-fund proxy (CAPM) |
| XIRR | the rate where NPV of all dated cashflows = 0 — solved by **Newton's method with bisection fallback** |
| SIP/SWP backtests | simulate real instalments against actual historical NAVs (buy at first NAV on/after each due date), then XIRR of the true cashflow stream |
| Overlap | `Σ min(weightA, weightB)` over shared stocks (matched by stable ID, then normalised name) — the % of money moving identically in both funds |

All of it in `src/lib/analytics.ts` (~800 lines of pure functions). Every convention documented in `docs/METRICS.md`.

---

## 10. Quality: how the numbers are *proven* right

Three independent layers — this is the section that separates the project from a demo:

1. **Golden tests (20)** — every formula checked against hand-computable cases. Example: money doubling in 2 years must give CAGR 41.42%; a flat-NAV SIP must give XIRR ≈ 0.
2. **Live cross-validation** — the suite recomputes trailing returns *from raw NAV data* using our own code and compares them with Kuvera's independently published numbers for four very different real funds. If parsing, ordering or date math drifts, this fails. (It's how two real bugs were caught: an AUM unit error and phantom 0% returns on young funds.)
3. **Browser smoke test** — headless Chrome opens every page against live APIs, exercises search, category switching, calculators, theme toggle and mobile viewport, screenshots everything, and **fails on any console error**.

CI runs tests on every push — code that fails cannot deploy.

---

## 11. CI/CD — how it ships itself

```
git push to main
   └► GitHub Actions "Deploy":  npm ci → npm test → npm run build
        └► success → netlify deploy --prod  (site updated, ~1–2 min)
        └► failure → live site untouched, still serving last good build

10th of every month, 09:00 IST
   └► GitHub Actions "Monthly refresh": run all 3 pipeline scripts
        → sanity-check output → run tests → commit only if valid & changed
        → that commit triggers the Deploy workflow above
```

Secrets (`NETLIFY_AUTH_TOKEN`, `NETLIFY_SITE_ID`) live encrypted in GitHub — never in code. The deploy workflow uses `concurrency` so rapid pushes don't race each other.

---

## 12. Likely interview questions — and strong answers

**"Why no backend?"** — Nothing in this domain needs one. NAVs update once a day; all analysis is a pure function of public data. Moving compute to the browser and collection to build time gives free hosting, effectively infinite scale, and near-zero attack surface. I'd add a backend the day I need accounts, private data, or heavy shared computation.

**"How do you know your numbers are right?"** — Three layers: golden tests against hand-computed answers, live cross-validation against independently published returns, and a browser-level test that fails on any runtime error. I don't trust "looks right" — the pipeline literally refuses to ship data that fails validation.

**"What happens if a data API dies?"** — Degrees of graceful failure: the search index and monthly data are baked, so they keep working; live NAV calls show retry/error states, never blank pages; the monthly pipeline refuses to commit incomplete output, so the site keeps serving the last good snapshot. Fixing a changed API format is a small, isolated change in one client module.

**"Hardest problem?"** — Portfolio holdings. There's no CORS-open API for Indian fund portfolios anywhere. The solution was architectural: accept that this data is monthly by nature, collect it at build time from SEBI-mandated disclosures, and design the overlap feature around a bundled snapshot with visible as-of dates. Matching stocks *across* sources needed a two-pass strategy — stable IDs first, then normalised company names ("HDFC Bank Ltd" ≡ "HDFC Bank Limited").

**"How does the SIP backtest differ from a normal SIP calculator?"** — Normal calculators assume a constant return. Mine replays history: each monthly instalment buys real units at the first actual NAV on or after its due date, and the result is the XIRR of the true dated cashflow stream. It answers "what would have actually happened," not "what if returns were smooth."

**"What would you do differently at scale?"** — Move the pipeline output from repo-committed JSON to object storage with a small edge API; add licensed index data instead of proxies; server-render fund pages for SEO; add monitoring (Sentry) and real-user metrics. The current architecture is deliberately right-sized for its traffic and budget.

---

## 13. One-line summary per layer (your closing flourish)

- **Data:** official public sources, verified with real requests, quirks documented
- **Collection:** an automated monthly pipeline that refuses to ship bad data
- **Computation:** one pure-function engine, tested and cross-validated
- **Frontend:** code-split React with a designed token system, motion, and plain-language explainability as the signature feature
- **Delivery:** CDN-hosted static files, CI-gated deploys, self-refreshing data
- **Operations:** zero servers, zero cost, ~10 minutes of human attention per year
