# PriKosh — The Complete Engineering Deep-Dive

*Every layer of the system — idea, data, APIs, algorithms, frontend, testing, git, CI/CD, hosting — explained in depth: what it is, why it was chosen, and how it works. Written so the owner can hold a senior-level technical conversation about any part of this project.*

---

# PART I — THE IDEA AND THE ARCHITECTURE

## 1. What we set out to build

**Product definition:** a mutual fund analytics platform for Indian retail investors that is (a) computed from raw data rather than copied from other websites, (b) honest about data freshness and limitations, and (c) understandable — every financial ratio explained in one plain-language line ("Explain mode", the product's signature).

**The feature set, and why each exists:**

| Feature | The investor question it answers |
|---|---|
| Fund page (returns, risk, rolling, heatmap, holdings, factsheet) | "Is this fund actually good, or just lucky recently?" |
| Category leaders (top funds per SEBI category) | "Who leads small cap / multi asset / ELSS right now?" |
| Compare (up to 4 funds, rebased chart) | "Between these funds, which one, on the same yardstick?" |
| Portfolio overlap (stock-by-stock) | "Am I buying the same stocks twice through two funds?" |
| SIP/SWP lab (real dates, real NAVs) | "What would my actual money have actually done?" |
| Explain mode + Guide | "What does Sharpe/XIRR/drawdown even mean?" |
| Tax reckoner | "What does the taxman take, and when?" |

**The founding constraint that shaped everything:** zero budget, zero servers, but professional-grade accuracy. That constraint forced the architecture in the next section — and the architecture turned out to be a strength, not a compromise.

## 2. The architectural concept: static SPA + client compute + build-time pipeline

Three terms to own completely:

**Static site** — the host serves *files* (HTML, JS, CSS, JSON) exactly as uploaded. No program runs on the server per request. Contrast with a dynamic site (e.g., Django/Express), where each request executes server code, touches a database, and renders a response.

**SPA (Single-Page Application)** — the browser loads one HTML shell plus a JavaScript bundle; after that, "navigating" between pages is JavaScript swapping components on screen, not the server sending new pages. The URL changes via the browser's History API. This is why the app feels instant after first load — navigation costs no network round-trip.

**Client compute** — the mathematics (returns, XIRR, risk) executes in the visitor's browser, in JavaScript, on data fetched from public APIs. The "backend computation" happens on tens of thousands of visitors' devices instead of one server we'd have to own.

**Why this triad instead of a traditional backend?** Work through the actual decision matrix:

1. *What data does the domain have?* Mutual fund NAVs are published **once per day** (AMFI, evenings). Portfolios are disclosed **once per month** (SEBI mandate). There is no per-second data in this domain at all.
2. *What computation is needed?* Everything on the dashboard is a **pure function** of that public data: same input, same output, no user-specific state on our side. A fund's 12-year NAV history is ~3,000 numbers — a phone computes all our metrics over it in single-digit milliseconds.
3. *What would a server add?* Cost (₹), an attack surface (auth, injection, DoS), an operational burden (patching, monitoring, 3am pages), and a scaling problem. What would it enable that we need? Nothing — we hold no private data, no accounts, no shared mutable state.

Hence: **anything that changes daily is fetched live by the browser; anything that changes monthly is collected at build time and shipped as static files.** That one sentence is the system's organizing principle, and every later section is an instance of it.

**The honest trade-offs accepted (know these cold):**
- *Third-party dependency:* the live APIs are free public services. Mitigation: multiple fallbacks, graceful error states, and baked snapshots that keep the site functional even if every API dies.
- *No SEO for computed content:* a static SPA renders content with JavaScript, so search-engine crawlers see less. Acceptable for a tool product; the fix at scale would be server-side rendering.
- *Client CPU:* trivial here (measured), but a design ceiling to acknowledge.

## 3. The technology stack — every choice, with reasons and alternatives

| Technology | What it is | Why chosen here | Main alternative & why not |
|---|---|---|---|
| **React 19** | A UI library: you describe screens as functions of state; when state changes, React recomputes what the screen should look like and updates the DOM minimally | Huge ecosystem, best library support (charts, motion, data-fetching), the dominant industry skill | Vue/Svelte — excellent, but smaller ecosystems; Next.js — adds a server layer we deliberately don't want |
| **TypeScript** | JavaScript plus static types — the compiler proves that a `NavPoint` has a `date` and a `nav` before the code ever runs | A finance app moving numbers between 4 data sources *needs* machine-checked contracts; typos become compile errors, not wrong numbers on screen | Plain JS — faster to start, but data-shape bugs (our biggest risk class) surface at runtime, in production |
| **Vite** | The build tool: dev server with instant hot-reload + production bundler (it compiles TS→JS, bundles modules, splits chunks, minifies, hashes filenames) | Sub-second builds (~300ms for this whole app), first-class code splitting, sane defaults | Webpack — powerful but slow and config-heavy; CRA — deprecated |
| **TanStack Query** | A data-fetching cache layer: you declare *what* data a component needs (`['fund', 122639]`) and it handles fetching, caching, deduplication, refetching, retries | Eliminates the entire class of "loading/error/cache/stale" bugs that hand-rolled `fetch`+`useState` breeds; gives refetch-on-focus and polling for free | Redux + thunks — far more code for less; SWR — similar but fewer features |
| **React Router 7** | Client-side routing: maps URLs (`/fund/122639`) to page components without server round-trips | The standard; supports lazy route loading | — |
| **Framer Motion** | A declarative animation library: `initial`/`animate`/`exit` props, springs, layout animations | Physics-based motion (springs) reads as premium; `AnimatePresence` handles exit animations React alone can't | CSS-only — used *too*, where sufficient; GSAP — imperative style, overkill |
| **Recharts** | React chart components (line/area/bar) built on SVG | Fast to build well-labeled financial charts with tooltips; heavily restyled to our design spec | D3 — maximal power, 10× the code; visx — good, steeper |
| **Node.js scripts** | The pipeline runtime (JS outside the browser) | Same language as the app, so parsing logic and conventions are shared | Python — fine too, but two languages in one small repo is a cost |
| **Vitest** | Test runner, Vite-native, TS out of the box | Runs our 20 golden tests in ~130ms | Jest — the older standard, slower with TS |
| **Playwright** | Browser automation — drives a real Chrome headlessly | Powers the smoke suite: real pages, real APIs, real rendering, fails on console errors | Cypress/Selenium — heavier |
| **GitHub + Actions** | Code host + CI robots (below, §17–19) | Free automation on public infra; scheduled workflows enable the monthly refresh | GitLab — equivalent; chose ubiquity |
| **Netlify** | Static host + global CDN (below, §20) | Free tier, `_redirects` SPA support, CLI deploys, previously familiar to the owner | Vercel/Cloudflare Pages — equally good; any would work |

---

# PART II — THE DATA LAYER (what a backend would normally be)

## 4. How Indian mutual fund data actually works (domain knowledge)

- **NAV (Net Asset Value)** — the per-unit price of a fund: (market value of everything the fund owns − liabilities) ÷ units outstanding. Computed **once daily** after market close by each AMC's registrar (CAMS/KFintech), published to **AMFI** (the industry body) in the evening, typically 9–11pm IST. There is no intraday NAV; any site showing "live" MF prices is showing yesterday's close until evening.
- **Direct vs Regular plans** — same fund, two price tracks. Regular embeds a distributor's commission in a higher expense ratio; Direct doesn't. We rank and default to **Direct-Growth** plans because that's what a self-directed investor should buy.
- **Growth vs IDCW** — Growth reinvests profits into the NAV; IDCW pays them out (and taxes them at slab). Growth is the analytical default; our search de-prioritizes IDCW plans.
- **Monthly portfolio disclosure** — SEBI requires every scheme to publish its complete holdings monthly. AMCs publish Excel/PDFs on their own sites (heterogeneous, unusable as an API); aggregators like Groww republish them as structured data. This regulatory rhythm is *why* our holdings data is monthly and *why* that's not a weakness — monthly is all that exists.
- **Scheme identifiers** — AMFI scheme code (integer, e.g., 122639) is the universal key; ISIN (e.g., INF879O01027) identifies the specific plan/option and is our join key between data sources that don't share codes.

## 5. API deep-dive #1 — MFAPI.in (NAV history: the backbone)

**What it is:** a free public service that republishes AMFI's official NAV data as JSON, with full history and open CORS. Every return, chart and backtest in PriKosh derives from this source.

**Endpoints used:**

```
GET https://api.mfapi.in/mf                 → all 37,652 schemes [{schemeCode, schemeName, isinGrowth, ...}]  (~5.7MB)
GET https://api.mfapi.in/mf/search?q=parag  → name search (whole-word matching — see §12 for why we stopped relying on it)
GET https://api.mfapi.in/mf/122639          → one scheme: metadata + complete NAV history
```

**A real (trimmed) response, and every quirk our parser handles:**

```json
{
  "meta": {
    "fund_house": "PPFAS Mutual Fund",
    "scheme_type": "Open Ended Schemes",
    "scheme_category": "Equity Scheme - Flexi Cap Fund",
    "scheme_code": 122639,
    "scheme_name": "Parag Parikh Flexi Cap Fund - Direct Plan - Growth",
    "isin_growth": "INF879O01027"
  },
  "data": [
    { "date": "03-07-2026", "nav": "91.29570" },
    { "date": "02-07-2026", "nav": "90.86710" }
  ],
  "status": "SUCCESS"
}
```

1. `date` is a **string in DD-MM-YYYY** → parsed manually (`new Date(y, m-1, d)`); never fed to `Date.parse`, which would read it as MM-DD in some locales — a silent, catastrophic bug class.
2. `nav` is a **string** → `parseFloat`, with non-finite/≤0 values dropped defensively.
3. Ordering is **newest-first** → we reverse into ascending order once, at the parse boundary, so every algorithm downstream can assume sorted-ascending.
4. **Non-trading days are absent** (weekends/holidays) → all date lookups are "on-or-before / on-or-after" searches, never exact-date lookups.

**CORS, properly understood (interview staple):** browsers enforce the *same-origin policy* — JavaScript on `prikosh.netlify.app` may not read responses from `api.mfapi.in` **unless** that server opts in by sending the response header `Access-Control-Allow-Origin: *` (or the specific origin). MFAPI sends `*`, which is precisely what makes our no-backend architecture possible: the visitor's browser talks to the data source directly. When a source *doesn't* send it (Groww), the browser physically cannot read the response — no code can work around it client-side — which is why that source moved to build time. `curl` ignores CORS entirely (it's a *browser* policy), which is why APIs must be verified with browser-context tests, not just curl.

## 6. API deep-dive #2 — Kuvera (fund metadata)

**What it provides that MFAPI doesn't:** expense ratio (+ as-of date), AUM, fund managers, rating, risk label, category taxonomy, minimum investments, and pre-computed 1/3/5-year returns (used only for the Leaders rankings — everything on a fund page is computed by us from raw NAVs).

**Endpoints:**

```
GET https://api.kuvera.in/mf/api/v4/fund_schemes/list.json     → full universe, nested {Category → SubCategory → AMC → [funds]}
GET https://api.kuvera.in/mf/api/v5/fund_schemes/PP001ZG-GR.json → one fund's detail (array of 1)
```

**The lookup problem and its solution:** Kuvera keys funds by its own codes (`PP001ZG-GR`) and offers **no lookup by AMFI code or ISIN**. Bridging MFAPI↔Kuvera required inventing one: **normalized-name matching**.

```ts
// both sides normalised identically:
"Parag Parikh Flexi Cap Fund - Direct Plan - Growth"   // MFAPI name
"Parag Parikh Flexi Cap Growth Direct Plan"            // Kuvera name
// lowercase → strip punctuation → drop {fund, plan, option, scheme, the, of} → sort tokens
→ "cap direct flexi growth parag parikh"               // identical key on both sides ✓
```

Token *sorting* is the trick — it makes word order irrelevant, which is exactly how the two sources differ. Validated empirically across all 1,705 direct-growth plans: ~4 collisions (accepted; metadata is a nice-to-have and pages render fully without it).

**Field gotchas discovered by verification (each one was a real bug fixed):**
- `aum` is in **₹ millions** → ÷10 for crores. (Caught when ICICI Multi Asset displayed ₹8.4 *lakh* crore.)
- `returns.year_5 = 0` means "**the fund is younger than 5 years**", not a 0% return → treated as null. (Caught when a 2023-launched fund showed "5y: 0.0%".)
- `fund_name` is the **AMC's** name; the fund's name is `name`. `direct: "Y"` flags direct plans; `plan: "GROWTH"` flags the option — filtering needs both.
- Rate limiting appears after ~2,000 rapid requests → the pipeline uses bounded concurrency + exponential backoff; the browser makes ~2 calls per fund page, far below any limit.

## 7. API deep-dive #3 — Groww disclosures (portfolios) and the scraping technique

**The problem:** portfolio overlap needs stock-level holdings. Verified exhaustively: **no CORS-open, unauthenticated holdings API exists anywhere** for Indian mutual funds (Kuvera: 404s; Moneycontrol/Rupeevest/Tickertape: dead or walled).

**The source found:** Groww's fund pages are server-rendered (Next.js) and embed the *complete* disclosure dataset in a `<script id="__NEXT_DATA__" type="application/json">` tag — a standard Next.js hydration mechanism. Inside: `props.pageProps.mfServerSideData.holdings`:

```json
{
  "company_name": "HDFC Bank Ltd",
  "corpus_per": 7.8813701,          // % of portfolio — the number overlap math needs
  "sector_name": "Financial",
  "nature_name": "EQUITY",          // vs DEBT/CASH — cash rows must be EXCLUDED from overlap
  "stock_search_id": "hdfc-bank-ltd",  // stable ID → cross-fund stock matching
  "portfolio_date": "2026-05-30T18:30:00.000Z"   // disclosure vintage, shown in the UI
}
```

…plus a full factsheet in the same blob: `benchmark_name`, `exit_load` (complete text), `launch_date`, minimums, registrar, category-average returns.

**The two-step resolution per fund:** (1) Groww's search endpoint maps a fund name → `search_id` + AMFI `scheme_code` (used to verify we got the *right plan* — match on scheme code first, "direct" in the slug second); (2) fetch the page, regex out the `__NEXT_DATA__` script, `JSON.parse`, navigate to the payload.

**Why build-time only, and the ethics of it:** no CORS → browsers can't do this, so a Node script does, monthly. It's SEBI-mandated public disclosure data; the pipeline fetches ~170 pages once a month with politeness controls (4 concurrent, 300ms pauses, retries with backoff, honest User-Agent). Fragility is acknowledged: if Groww restructures, the sanity guard (below) keeps the last good snapshot live while one module gets fixed.

## 8. The pipeline — the three scripts, stage by stage

Located in `scripts/pipeline/`, run by `npm run build:data`, `build:data:factsheets`, `build:data:search`. Together they are the project's entire "backend", executed monthly on GitHub's machines.

### 8.1 `build-data.mjs` — rankings and portfolios (~4 min)

```
Stage 1  UNIVERSE     Kuvera list.json (all funds, categorised)
                      + MFAPI full list → Map<ISIN → AMFI schemeCode>   ← the join
Stage 2  RANK         for each of 21 SEBI categories:
                        collect codes ending -GR → fetch v5 details (pool of 10)
                        → keep direct==='Y' → normalise fields (aum÷10, 0→null)
                        → sort by 3y return (fallback 1y, then inception)
                        → keep top 10, join AMFI code via ISIN
Stage 3  PORTFOLIOS   for every ranked leader (+ a curated POPULAR_EXTRAS list):
                        Groww search → verify scheme_code → fetch page →
                        parse __NEXT_DATA__ → holdings rows (keep `nature`!)
Stage 4  EMIT         leaders.json · holdings.json · categories.json
```

**Engineering patterns inside (each is a named, reusable idea):**
- **Bounded concurrency pool** — `pool(items, limit, worker)`: N async "lanes" pull from a shared index. Full parallelism would trip rate limits; sequential would take an hour. `limit` tunes politeness per host (10 for Kuvera JSON, 4 for Groww pages).
- **Retry with linear backoff** — transient failures (HTTP 429/5xx, timeouts) retry up to 3× with growing delays; permanent failures (404) return null immediately and are filtered, never crash the run.
- **Defensive normalization at the boundary** — every external field passes through `num()`/`str()` coercers exactly once; downstream code never sees a raw API value.

### 8.2 `enrich-factsheets.mjs` — the disclosure fine print (~2 min)

Re-reads each covered fund's Groww page for the factsheet fields (benchmark, exit load, launch date, minimums, lock-in, registrar, SID link, category-average returns) → `factsheets.json`. Also *widens* coverage: `POPULAR_EXTRAS` pulls in widely-held funds (Parag Parikh Flexi Cap, HDFC Mid Cap…) that aren't current top-10 leaders, so famous funds have full data too.

### 8.3 `build-search-index.mjs` — the performance bake (~10 sec)

Snapshots the full 37,652-scheme list (`schemes.json`, as compact `[code, name]` pairs) and the Kuvera name-map (`kuvera-map.json`, 96KB). **Why this exists:** these lists were originally fetched live by every new visitor — 5.7MB + 700KB from third-party servers of unknown speed. Baked into the site, they arrive from Netlify's CDN compressed (346KB + a few KB) and are browser-cached thereafter. Measured effect on the live site: first-visit search readiness went from 5–15s to <2s, warm visits to milliseconds.

### 8.4 The output files (the contract between pipeline and app)

| File | Shape (essentials) | Size | Consumed by |
|---|---|---|---|
| `leaders.json` | `{generatedAt, categories: [{display, group, universe, funds: [{name, schemeCode, returns{y1,y3,y5}, expenseRatio, aumCr, volatility, rating, managers…}]}]}` | ~120KB | Leaders page, Home desk boards |
| `holdings.json` | `{generatedAt, funds: {"<code>": {name, amc, category, portfolioDate, holdings: [{name, weight, sector, id, nature}]}}}` | ~1.5MB (lazy chunk) | Overlap analyser, fund-page holdings |
| `factsheets.json` | `{funds: {"<code>": {benchmark, exitLoad, launchDate, minSip, registrar, categoryAvg…}}}` | ~60KB | Fund facts section, benchmark auto-select |
| `schemes.json` | `{generatedAt, items: [[code, name], …]}` | 2.8MB raw / 346KB gz | search index |
| `kuvera-map.json` | `{map: {"<normalised name>": "<kuvera code>"}}` | 96KB | metadata lookups |

Every file carries `generatedAt`, surfaced in the UI as small "as of" dates — freshness is always visible, never implied.

---

# PART III — THE COMPUTATION ENGINE (`src/lib/analytics.ts`)

*~800 lines of pure functions — no fetching, no UI, no dates-of-today: everything the dashboard displays is computed here from a `NavPoint[]` (ascending `{date, nav}` series). Purity is what makes it exhaustively testable.*

## 9. Series access — the primitive everything stands on

Because non-trading days are absent, "the NAV on 15 April" may not exist. Two lookups solve every date problem:

- `navOnOrBefore(series, date)` — the latest point ≤ date. Used for **valuations** ("what was it worth by then").
- `navOnOrAfter(series, date)` — the earliest point ≥ date. Used for **purchases** ("a SIP due Sunday buys at Monday's NAV") — exactly how real SIPs execute.

Both are **binary searches** (O(log n)): the series is sorted, so we halve the search space each step — a 3,000-point history is resolved in ~12 comparisons. With rolling-return computations calling this thousands of times, linear scans would visibly lag the UI.

## 10. Returns — conventions matter more than formulas

- **Absolute:** `(end/start − 1) × 100`. **CAGR:** `((end/start)^(1/years) − 1) × 100`, with `years` from real date arithmetic (365.25-day years). **The industry convention enforced everywhere:** periods ≤ 1 year are shown absolute; > 1 year annualised — mixing them is how bad dashboards mislead.
- **Trailing returns (1W…10Y, YTD, inception):** anchor = latest NAV; start = `navOnOrBefore(anchor − period)`. A period renders **only if history actually reaches it** (10-day inception grace) — a 2-year-old fund shows no fabricated "5Y" number.
- **Calendar-year returns:** Dec-31-to-Dec-31 (last NAV on-or-before each); the running year is computed till-date and **flagged partial** — shown as "2026*".
- **Monthly heatmap:** month-end to month-end; the year column *compounds* the months (`Π(1+mᵢ) − 1`) rather than summing them — summing is a classic amateur error (two months of +10% is +21%, not +20%).

## 11. Rolling returns — the honesty instrument

**Why it exists:** a trailing return is *one* window, chosen by today's date — recency luck. Rolling returns compute the CAGR for **every possible start date** (5-day steps), then summarise the distribution: min / mean / median / max, **% of windows positive**, and consistency bands (<0, 0–8, 8–12, 12–15, 15–20, >20%). "Parag Parikh's *worst-ever* 3-year window still returned +2.1% p.a., and 100% of 497 windows were profitable" is a fundamentally more honest statement than any single trailing number — and the UI teaches exactly that.

The Best & Worst section reuses the same computation: max/min windows per 1/3/5-year holding period, **with their start dates** — which is how the dashboard shows that PPFCF's best 1-year run (+82.7%) began 31 March 2020, the COVID bottom. Real math finding real history is the best correctness demo in the project.

## 12. Risk — every ratio derived, not quoted

All on a 3-year daily-return window (young funds: whatever exists, honestly labelled), risk-free rate default 6% and user-adjustable with live recompute.

- **Volatility** = stdev(daily returns) × **√252** × 100. The √252: variance of independent returns grows linearly with time, so standard deviation grows with its square root; 252 ≈ trading days per year. This is the annualisation convention all of finance uses.
- **Sharpe** = (annualised return − rf) / volatility — excess return per unit of total risk. **Sortino** = same numerator ÷ **downside deviation** (√(Σ min(r − rf_daily, 0)² / n), annualised) — punishes only harmful volatility; a fund that swings *upward* isn't penalised.
- **Max drawdown** — single pass over the window tracking the running peak; drawdown = (nav − peak)/peak; records deepest trough with peak/trough/recovery dates. Also computed as a full curve since launch for the "underwater" chart, and as *current* drawdown ("how far below its all-time high is it right now").
- **Beta / Alpha / R² / capture ratios** — daily returns aligned on **common dates** with the benchmark proxy (≥120 points required):
  `β = cov(f,b)/var(b)` (sensitivity to market moves) · `α = R_f − [rf + β(R_b − rf)]` (CAPM: return above what beta alone explains — the manager's contribution) · `R² = corr²` (how much the benchmark explains) · up/down capture = mean fund return on market-up/down days ÷ market's mean, ×100.
  The proxy trick (§4 of Part I / §7): index-fund NAVs stand in for licensed index data, and the fund's own **declared benchmark** (from its factsheet) auto-selects the right proxy.

## 13. XIRR — the money-weighted return (the algorithm to explain on a whiteboard)

**Why it exists:** CAGR assumes one lump at the start. A SIP invests monthly — money that arrived last month shouldn't be judged over ten years. XIRR finds the single annual rate `r` at which the **net present value** of all dated cashflows is zero:

`NPV(r) = Σᵢ amountᵢ / (1+r)^(yearsᵢ)` — investments negative, withdrawals/final value positive.

No closed-form solution exists → solved numerically:
1. **Newton's method** from r=10%: repeatedly `r ← r − NPV(r)/NPV′(r)`, using the analytic derivative. Quadratic convergence — usually <10 iterations to 1e-9.
2. **Bisection fallback**: Newton can diverge on pathological flows; if it fails, bracket a sign change of NPV over [−99%, +1000%] and halve for 200 iterations — slow but guaranteed.
3. Guards: flows must contain both signs; rates ≤ −99.9% rejected mid-iteration.

Golden tests pin it: a single flow must equal CAGR to 0.1; a 0.8²-loss stream must return −20%; same-sign flows must yield NaN.

## 14. The simulators — replaying history, not projecting fantasy

- **SIP** (`simulateSIP`): instalments on the same day-of-month (clamped: a 31st SIP buys on Feb-28), each buying `amount / nav` **units** at `navOnOrAfter(due)`; step-up multiplies the amount every 12th instalment. Outputs: invested, final value (units × last NAV), absolute %, **XIRR of the true cashflow stream**, a weekly-sampled growth timeline (full daily arrays would bloat the chart), and a year-by-year table. Instalments falling after the last NAV are counted `skipped`, never silently dropped.
- **SWP** (`simulateSWP`): corpus buys units on day one; each month withdraws a fixed amount by *selling units at that day's NAV*; if the corpus can't cover a withdrawal, the run is flagged **exhausted with the date** — the number retirees actually need. XIRR includes the initial outflow, every withdrawal, and terminal value.
- **Goal planner** (`requiredSIP`): future value of ₹1/month at the assumed monthly rate, iterated (step-up breaks the closed form), then scaled to the target. Deliberately shown as **three scenarios** (assumed ±2%) because a single point estimate of the future is dishonest; the default rate is the fund's own long-run CAGR, not a marketing 12%.

## 15. Portfolio overlap — the cross-source matching problem

**Formula (industry convention):** `overlap % = Σ min(weightA, weightB)` over shared stocks — the share of money that moves identically in both funds. Tiers: <20 low · <60 moderate · <80 significant · ≥80 near-identical. **Equity rows only** (`nature === 'EQUITY'`): without that filter, two funds both parking 4% in "Reverse Repo" would show fake overlap — a real bug caught and fixed.

**Two-pass matching**, because sources disagree on identity: pass 1 joins on stable IDs (Groww `stock_search_id` / ISIN); pass 2 joins the leftovers on **normalized company names** (uppercase, strip `LTD|LIMITED|CORP|INC`, strip punctuation) so "HDFC Bank Ltd" ≡ "HDFC Bank Limited" across a bundled fund and a live-fetched one. Each holding matches at most once (`matchedB` set) — no double counting.

---

# PART IV — THE FRONTEND, IN DEPTH

## 16. React mental model, as used in this codebase

- **Components are functions:** `FundDetail()` returns a description of UI. **Props** are inputs; **state** (`useState`) is memory that survives re-renders; changing state re-runs the function and React reconciles the DOM.
- **`useEffect`** = "after rendering, do this side-effect" (set the document title, push to recent-funds, scroll to top) with a dependency array controlling when.
- **`useMemo`** = "recompute this only when inputs change." Load-bearing here: `rollingReturns(series, 3)` walks thousands of windows; memoization means typing in the risk-free-rate box doesn't recompute rolling returns — only the risk metrics that actually depend on it. The dependency arrays encode the *true* data-flow graph of each page.
- **Context** (`useAppState`): theme, Explain-mode, watchlist live in one provider; any component reads them without prop-drilling; every change mirrors to `localStorage` so preferences survive reloads (`kosh.watchlist.v1` etc. — versioned keys so future format changes can migrate cleanly).
- **Error boundary** (class component — the one place hooks can't do the job): catches any render crash and shows a recovery card; the app can never white-screen.

## 17. Routing, code splitting, and why first load is ~110KB

`React.lazy(() => import('./pages/FundDetail'))` + `<Suspense fallback={skeleton}>` per route: Vite splits each page into its own chunk fetched on first visit to that route. The chart library (~115KB gz) rides with chart pages only; `holdings.json` (~178KB gz) and `schemes.json` (~346KB gz) are **data chunks** loaded only by features that need them (they're `import()`ed dynamically, so the bundler keeps them out of the entry). Result: Home paints with ~110KB compressed — measured 2.4s to fully interactive on a cold cache, faster after.

## 18. The data-fetching layer — TanStack Query as the app's nervous system

Every remote read is a query with a **key**: `['fund', 122639]`, `['kuvera', name]`, `['holdings', code]`, `['factsheet', code]`. The key *is* the cache identity — any two components asking for the same key share one fetch and one cached value (Compare's `useQueries` and FundDetail's `useFund` never duplicate work).

**The freshness policy (the "live" behaviour, tuned to the domain):**
- `staleTime: 30 min` default — within it, cache is served instantly with no network;
- `refetchOnWindowFocus: true` — returning to the tab revalidates anything stale;
- market pulse & watchlist add `refetchInterval: 15 min` — an open desk keeps itself current;
- `retry: 2` with backoff on failures; errors surface as designed states, not blanks.
- **Prefetching:** hovering a search suggestion or sample chip fires `queryClient.prefetchQuery` for that fund — by click time the data is usually cached, so navigation feels instant. Perceived performance is engineered, not hoped for.

The topbar **LiveStatus chip** reads the same cache (`dataUpdatedAt`) to show "NAV 4 Jul · 14:32" and offers one-click `invalidateQueries` — the honest version of "live" for a once-daily data domain.

## 19. The search engine — full internals

1. **Load:** dynamic-import baked `schemes.json` (CDN, cached) → fallback: IndexedDB snapshot → fallback: live API. A module-level promise dedupes concurrent loads; a failed load clears it so retry is possible.
2. **Index build (once, ~50ms):** each scheme → `{code, name, lowercase, tokens[]}`.
3. **Per keystroke, over all 37,652:** every query token must match some name token — exact match scores `30−i` (earlier tokens matter more: fund-house names lead), prefix scores `20−i`, substring scores 4 (disabled for 1-letter queries — too noisy); any token matching nowhere → score 0. Whole-string prefix +40; `direct` +6, `growth` +4, `idcw/dividend` −3 (investors overwhelmingly want direct-growth). Sort by score, then shorter name; top 12.
4. **Responsiveness:** `useDeferredValue` lets React paint the keystroke immediately and run the ranking at lower priority — typing never stutters even while scoring 37k names.
5. **Why not the server's search?** Measured: `q=para` → `[]` in 3.6s (whole-word matching). The remote endpoint remains only as a cold-start fallback for the first seconds of a first-ever visit.

## 20. The design system — how the look is engineered

- **Tokens (`tokens.css`):** every colour/font/radius/shadow/duration is a CSS custom property on `:root`; **dark mode** is the same property names re-declared under `:root[data-theme='dark']` — the React toggle flips one attribute and the entire UI (charts included, since they reference `var(--series-1)` etc.) re-skins with zero component changes. Persisted; OS preference is the default.
- **Identity (deliberate, defendable):** a calm research desk — white panels on cool grey, sapphire (#2440A8) for brand and links, and **marigold** (#E3A21A) reserved for the Explain layer and guidance, so the signature feature has a signature colour. Type: one family, Mona Sans, at medium weights, with tabular figures for every number so columns align. Sentence case, small radii, borders over shadows (refreshed Dec 2026 after reviewing the leading Indian investing sites).
- **Chart palette:** a fixed 8-colour categorical set **validated programmatically** for colour-blind separation (pairwise ΔE under CVD simulation) and contrast against both surfaces — accessibility as a computed property, not a vibe. Charts follow one grammar: hairline grids, quiet axes, 2px lines, shared tooltip.
- **Motion policy:** entrances (staggered cards, whileInView sections), state changes (springy `AnimatedNumber` on calculator results, layout animation on leader reorder), ambience (the hero backdrop: two NAV journeys drawing in via `stroke-dashoffset`, then drifting) — all under `var(--ease-out)` timing and **all disabled by `prefers-reduced-motion`**. One rule: motion must *mean* something (arrival, change, identity), never decorate.

## 21. Page-by-page: what each screen computes

| Page | Notable engineering |
|---|---|
| **Home** | Market pulse (4 index proxies via shared query cache, 15-min poll, inline hand-rolled SVG sparklines — no chart lib in entry bundle); watchlist board; Across-the-market boards derived from `leaders.json` in a lazy effect; ambient hero backdrop |
| **FundDetail** | The full engine on one page: 8+ memoized computations off one NAV series; ₹10k-SIP teaser (real `simulateSIP` over the last decade); benchmark auto-selected from the fund's declared benchmark; factsheet merge (bundled Groww + live Kuvera, each field sourced/dated) |
| **Leaders** | Static-data render (instant); top-5 cards + chasing-pack table; "Compare the leaders" deep-links Compare with codes pre-filled via URL params |
| **Compare** | Up to 4 funds via `useQueries`; **rebasing**: every series divided by its NAV on the common start date × 100 — the only honest way to overlay funds with different price levels |
| **Overlap** | URL-param fund slots (shareable comparisons); equity-filtered two-pass overlap; animated Venn (circle offsets track the %) |
| **Calculators** | Five modes over the simulators; date inputs clamped to each fund's actual NAV range; results spring via `AnimatedNumber` |
| **Tax/Guide/404** | Static content, same design system; 404 embeds live search so no dead end exists |

---

# PART V — QUALITY ENGINEERING

## 22. The three-layer verification strategy (and the bugs it caught)

**Layer 1 — Golden unit tests (20, vitest, ~130ms).** Every formula against hand-computable truth: doubling in 2y = 41.42% CAGR; flat-NAV SIP → value = invested, XIRR ≈ 0; 13 instalments in an inclusive year; SWP exhaustion flagged with total withdrawn = corpus; overlap = Σmin with tier boundaries; goal-planner output re-simulated forward must hit the target. Synthetic series (steady 1%/month, flat) make expected values computable by hand — the essence of golden testing.

**Layer 2 — Live cross-validation (`npm run validate`).** The property that matters most — *are the numbers on screen true?* — can't be proven by unit tests alone. This suite fetches real NAV histories, computes trailing returns with our engine, and compares against **Kuvera's independently published** figures for four deliberately different funds (flexi-cap, volatile small-cap, long-history mid-cap, passive index). Tolerances (1.5pp on 1y, 0.8pp on 3y) absorb value-date skew between sources while still catching real defects (sign errors, off-by-a-year windows, parse drift). *This is the anti-hallucination gate: our math is anchored to an external authority.*

**Layer 3 — Browser smoke (`scripts/smoke.mjs`, Playwright).** Headless Chrome loads every page against live APIs, types "para" and asserts the Parag Parikh family appears as *suggestions* (regression-pinning the original search bug), stars a fund and checks the watchlist board, switches categories/tabs/theme/viewport, screenshots everything, and **exits non-zero on any console or page error**. Charts rendering, routing, CORS, animations — everything unit tests can't see.

**Bugs these layers actually caught** (tell these stories): Kuvera AUM ×10 (cross-checking against known fund sizes); phantom 0% five-year returns on young funds; cash rows inflating overlap; the whole-word search API failure; a CORS-blocked metadata path discovered only because smoke tests run in a real browser while curl had succeeded.

## 23. CI as the enforcement mechanism

Tests aren't advisory: the deploy workflow runs `npm test` **before** building, and the monthly refresh runs a **sanity guard** (≥15 categories, ≥100 portfolios, ≥100 factsheets) *plus* the test suite before committing data. Failing code cannot reach production; a failed data refresh leaves the last good snapshot live. The safety property is structural, not procedural.

---

# PART VI — GIT, GITHUB, CI/CD AND HOSTING

## 24. Git — what it actually is and how this repo uses it

Git is a **content-addressed history database**: every `commit` is an immutable snapshot of the whole tree plus a message, parent pointer, and hash. Not "save file" — *save a named, diffable, revertable state of the entire project*.

Working loop: edit → `git add -A` (stage) → `git commit -m "..."` (snapshot locally) → `git push` (sync to the remote, GitHub). `git pull` brings the remote's new commits down — essential here because **the monthly robot commits too**; always pull before editing on any machine.

This repo's conventions: **conventional-commit prefixes** (`feat:`, `fix:`, `perf:`, `ci:`, `docs:`, `chore:`) so history reads as a changelog; each commit is one coherent change with a body explaining *why*; `.gitignore` excludes `node_modules/` (reinstallable), `dist/` (rebuildable), and screenshots — the repo stores *sources*, never derivable artifacts. `main` is the single deployable branch; every push to it is production-bound through CI (safe *because* CI gates it).

## 25. GitHub Actions — what really happens on a push

GitHub Actions = workflows (YAML in `.github/workflows/`) that GitHub runs on fresh **runner VMs** (Ubuntu here) in response to events. On every push to main, `deploy.yml`:

```yaml
on: {push: {branches: [main]}, workflow_dispatch: {}}   # every push + a manual button
concurrency: {group: deploy, cancel-in-progress: true}  # rapid pushes: newest wins, no races
steps:
  - checkout            # clone the repo onto the fresh VM
  - setup-node (22) + npm cache   # cache keyed on package-lock → installs in seconds
  - npm ci              # clean install EXACTLY from the lockfile (reproducible; `install` may drift)
  - npm test            # the gate — red tests stop everything here
  - npm run build       # tsc + vite → dist/
  - netlify deploy --prod --dir dist   # authenticated by repo secrets
```

**Secrets** (`NETLIFY_AUTH_TOKEN`, `NETLIFY_SITE_ID`) are encrypted by GitHub, injected as env vars at runtime, masked in logs, and never exist in code — the standard credential pattern.

`refresh-data.yml` adds the **schedule trigger** — `cron: '30 3 10 * *'` (min hour day-of-month month weekday, UTC → 09:00 IST on the 10th) — runs all three pipeline stages, the sanity guard, the tests, then commits as a bot **only if the data actually changed**; that commit triggers the deploy workflow. Two robots, chained, zero humans.

## 26. Netlify and the CDN — how a visitor actually gets the site

A **CDN** (content delivery network) replicates the files to edge servers worldwide; DNS routes each visitor to the nearest one — Mumbai users hit an Indian edge, not a US origin. Deploying = uploading a new immutable snapshot; rollbacks are instant (previous snapshots are kept). TLS (the `https://` padlock) is automatic.

**The SPA routing problem (classic interview question):** a visitor opens `prikosh.netlify.app/fund/122639` directly. The CDN has no file at that path — routing is client-side! Without configuration: 404. The fix is one line in `public/_redirects`:

```
/*  /index.html  200
```

— serve the app shell for every path (status 200, not a redirect); React Router then reads the URL and renders the right page. This is why deep links and browser refresh work.

**Caching model:** hashed asset filenames (`index-BSy7Uzez.js`) are immutable → browsers cache them forever; `index.html` is short-cached and simply points at new hashes after each deploy. Visitors always get the newest release without ever clearing caches.

## 27. The complete life of a change (say this end-to-end and you've said the whole system)

> I edit code and preview it against live APIs with `npm run dev`. I commit with a conventional message and push to GitHub. A fresh CI runner installs exact dependencies from the lockfile, runs 20 formula tests, builds the app with Vite, and — only if everything is green — publishes `dist/` to Netlify's CDN under encrypted credentials. Ninety seconds after my push, every visitor worldwide gets the new version from their nearest edge, with immutable-asset caching handling freshness. Independently, on the 10th of each month, a scheduled workflow re-runs the data pipeline against Kuvera, MFAPI and Groww, refuses to commit if the output looks incomplete or fails tests, and otherwise commits — which flows through the very same gated deploy. Daily NAVs never touch this path at all: visitors' browsers fetch those live, cache them for 30 minutes, and revalidate on focus. The system has no servers of ours, costs nothing, and needs about ten minutes of human attention per year.

---

# PART VII — OPERATIONS, LIMITS, GLOSSARY

## 28. Failure-mode analysis (senior engineers are asked exactly this)

| Failure | Blast radius | Designed response |
|---|---|---|
| MFAPI down/slow | Fund pages, calculators | Query retries with backoff → designed error card with a retry button; baked pages (Leaders/Overlap) unaffected; search unaffected (baked index) |
| Kuvera down | Expense ratio/AUM fields | Metadata is optional by construction — pages render fully without it (`null` → field hidden) |
| Groww restructures | Next monthly refresh | Sanity guard fails → **no commit** → site keeps last good snapshot; fix is isolated to one parser |
| Bad code pushed | — | CI tests fail → deploy never happens → live site untouched |
| Bad data generated | — | Guard + tests before the bot commits → same protection |
| Render crash in one page | That page only | ErrorBoundary shows recovery card; app shell survives |
| Netlify outage | Whole site (rare, global) | Wait; or `netlify deploy` to any alternative static host in minutes — no lock-in, it's just files |
| Traffic spike | Nothing | CDN serves files; computation is per-visitor; free tier ≈ hundreds of thousands of views/month |

## 29. Cost, scale, and "what would you change with resources?"

**Current cost: ₹0/month** (Netlify free tier, GitHub free Actions, free public data). Scale ceiling: bandwidth (~100GB/mo free ≈ 10⁵–10⁶ page views), then ~$19/mo.

With budget/团队 the honest evolution: licensed index data (replace proxies); an edge API + object storage for pipeline output (decouple data updates from deploys); server-side rendering for SEO on fund pages; error/analytics telemetry (Sentry + real-user metrics); a proper design QA pass on more devices. Knowing the next steps — and *why they're not needed yet* — is what "right-sized architecture" means.

## 30. Glossary — every term in this document, one line each

**AMC** fund house (HDFC MF, PPFAS) · **AMFI** industry body publishing daily NAVs · **API** a program-to-program HTTP interface returning JSON · **Beta/Alpha** market sensitivity / excess return above what beta explains · **Build** compile TS + bundle + minify + hash → `dist/` · **CAGR** annualised growth rate · **CDN** worldwide file-serving edge network · **CI/CD** robots that test and ship every change · **Commit** an immutable named snapshot in git · **CORS** browser rule requiring servers to opt in (`Access-Control-Allow-Origin`) before cross-site JS may read them · **CVD** colour-vision deficiency (palette validated for it) · **Direct plan** commission-free share class · **Drawdown** % below the running peak · **Golden test** assert against a hand-computed expected value · **Hook** React function (`useX`) attaching state/effects to components · **IndexedDB** browser database (offline cache for the search list fallback) · **ISIN** international security identifier; our cross-source join key · **JSON** the text format every API here speaks · **Lockfile** `package-lock.json`, pins exact dependency versions (`npm ci` obeys it) · **Memoization** cache a computation until inputs change (`useMemo`) · **NAV** daily per-unit fund price · **Newton's method** root-finding by following the derivative (XIRR) · **NPV** sum of cashflows discounted to today · **Pipeline** our build-time data collection scripts · **Pure function** output depends only on inputs — the property that makes the engine testable · **Query key** cache identity in TanStack Query · **Rebase (chart)** divide each series by its start value ×100 for fair overlay · **Rolling return** return for every possible start window · **Runner** the fresh VM GitHub Actions executes on · **Secret** encrypted credential injected into CI · **Sharpe/Sortino** excess return ÷ total/downside volatility · **SPA** app that navigates client-side after one page load · **staleTime** how long cached data is served without refetch · **Token (design)** named CSS variable carrying one design decision · **Vite** the dev server + bundler · **XIRR** the internal rate of return of dated cashflows · **√252** annualisation factor for daily volatility · **_redirects** the one-line file that makes SPA deep links work.

---

*End of deep-dive. Companion documents: `MANUAL.md` (operations), `docs/ARCHITECTURE.md`, `docs/DATA.md`, `docs/METRICS.md` (specifications), `docs/TECHNICAL-WALKTHROUGH.md` (the short interview version of this document).*
