# Metrics — exact definitions

Everything shown on the dashboard is computed in `src/lib/analytics.ts` from
daily NAV series. This file is the contract: if a number on screen disagrees
with this document, the code is wrong.

Conventions: series ascending by date; ≤ 1 year → absolute return, > 1 year →
annualised (CAGR); risk uses a 3-year daily window annualised with √252;
risk-free rate defaults to 6% p.a. and is user-adjustable wherever it matters.

## Returns

- **Absolute return** — `(end/start − 1) × 100`.
- **CAGR** — `((end/start)^(1/years) − 1) × 100`, `years` from actual dates
  (365.25-day years).
- **Trailing returns** — from the latest NAV back to 1W/1M/3M/6M/YTD/1Y/…/10Y
  and inception. The start point is the last NAV **on or before** the target
  date; a period renders only if history actually reaches it (10-day grace).
- **Calendar-year return** — Dec-31-to-Dec-31 (last NAV on or before each);
  the current year is till-date and flagged.
- **Monthly return (heatmap)** — month-end to month-end; the year column
  compounds the months.
- **Rolling returns** — for every start date (5-day step), the CAGR to the
  point exactly N years later (last NAV on or before). Reported: min, mean,
  median, max, % positive, and the share of windows in bands
  (<0, 0–8, 8–12, 12–15, 15–20, >20%).
- **XIRR** — the rate where the NPV of all dated cashflows is zero; Newton's
  method with bisection fallback (bounds −99%…+1000%).

## Risk (3-year daily window; young funds use available history ≥ 60 points and say so)

- **Volatility** — stdev of daily simple returns × √252 × 100 (sample stdev).
- **Sharpe** — `(CAGR_window − rf) / volatility`.
- **Sortino** — same numerator; denominator is downside deviation:
  `√(Σ min(r − rf_daily, 0)² / n) × √252 × 100` (all-observations convention).
- **Max drawdown** — deepest peak-to-trough fall in the window, with peak,
  trough and recovery dates. The fund page also plots the full underwater
  curve since launch.
- **Current drawdown** — latest NAV vs the window's all-time high (0% = at peak).

## Benchmark-relative (vs an index-fund proxy, aligned on common NAV dates, ≥ 120 points)

- **Beta** — `cov(fund, bench) / var(bench)` on daily returns.
- **Alpha (annualised)** — `annualised(fund) − [rf + β (annualised(bench) − rf)]`
  where `annualised(x) = ((1 + mean_daily)^252 − 1) × 100` (CAPM, arithmetic-mean convention).
- **R²** — squared daily-return correlation.
- **Up/Down capture** — mean fund return over days the benchmark rose/fell,
  divided by the benchmark's mean over those same days, × 100.
- Proxies: UTI Nifty 50, UTI Nifty Next 50, Nippon Nifty Midcap 150,
  ICICI Pru Nifty 500 (direct-growth index funds — see `lib/benchmarks.ts`).

## Backtests

- **SIP** — an instalment on the same day-of-month from start to end
  (clamped for short months); each buys at the first NAV **on or after** the
  due date (instalments past the last NAV are skipped and counted). Final
  value = total units × last NAV on or before the end date. Reports invested,
  value, absolute %, XIRR, weekly-sampled growth timeline, year-by-year table.
- **Step-up SIP** — same, with the instalment multiplied by (1 + step%) every
  12th instalment.
- **SWP** — corpus buys at the first NAV on/after the start; each month a
  fixed withdrawal sells units at that day's NAV until the end date or until
  the corpus can't cover a withdrawal (flagged, with the date). XIRR includes
  the initial outflow, every withdrawal, and the terminal value.
- **Lumpsum** — buy at first NAV on/after start, value at last NAV on/before end.
- **Goal planner** — iterative future-value of ₹1/month at the assumed
  monthly rate (with annual step-up), scaled to the target. Assumed rate
  defaults to the fund's own 10y/5y/inception CAGR; shown at ±2% scenarios.

## Portfolio overlap (equity rows only — `nature = EQUITY`)

- Stocks matched by stable id (Groww `stock_search_id` / ISIN), falling back
  to normalised name.
- **Overlap %** — `Σ min(weight_A, weight_B)` over shared stocks — the share
  of money that moves identically in both funds (Dezerv/industry convention).
- Tiers: ≤0.5 none · <20 low · <60 moderate · <80 significant · ≥80 near-identical.
- Sector split — weights summed by disclosed sector, descending.
