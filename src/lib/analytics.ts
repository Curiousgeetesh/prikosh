/**
 * PriKosh analytics engine - every number on the dashboard is computed here,
 * from raw daily NAV history. Pure functions, no I/O.
 *
 * Conventions (documented in docs/METRICS.md):
 * - Series are ascending by date, one point per published NAV day.
 * - Returns ≤ 1y are absolute; > 1y are annualised (CAGR).
 * - Risk ratios use a 3-year window of daily returns, annualised with √252.
 * - Risk-free rate defaults to 6% and is user-adjustable.
 */

export interface NavPoint {
  date: Date;
  nav: number;
}

const TRADING_DAYS = 252;
export const DEFAULT_RISK_FREE = 6; // % p.a.

const DAY_MS = 86_400_000;

/* ---------------- series access ---------------- */

/** Latest point on or before `date`; null if the series starts after it. */
export function navOnOrBefore(series: NavPoint[], date: Date): NavPoint | null {
  let lo = 0;
  let hi = series.length - 1;
  let ans = -1;
  const t = date.getTime();
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid].date.getTime() <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans >= 0 ? series[ans] : null;
}

/** Earliest point on or after `date` (how a SIP instalment actually buys). */
function navOnOrAfter(series: NavPoint[], date: Date): NavPoint | null {
  let lo = 0;
  let hi = series.length - 1;
  let ans = -1;
  const t = date.getTime();
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid].date.getTime() >= t) {
      ans = mid;
      hi = mid - 1;
    } else lo = mid + 1;
  }
  return ans >= 0 ? series[ans] : null;
}

function yearsBetween(a: Date, b: Date): number {
  return (b.getTime() - a.getTime()) / (365.25 * DAY_MS);
}

export function addMonthsClamped(d: Date, months: number): Date {
  const day = d.getDate();
  const res = new Date(d.getFullYear(), d.getMonth() + months, 1);
  const last = new Date(res.getFullYear(), res.getMonth() + 1, 0).getDate();
  res.setDate(Math.min(day, last));
  return res;
}

/* ---------------- point-to-point returns ---------------- */

/** Absolute % between two NAVs. */
export function absoluteReturn(startNav: number, endNav: number): number {
  return ((endNav - startNav) / startNav) * 100;
}

/** Annualised % (CAGR) between two NAVs over `years`. */
export function cagr(startNav: number, endNav: number, years: number): number {
  if (years <= 0 || startNav <= 0) return NaN;
  return (Math.pow(endNav / startNav, 1 / years) - 1) * 100;
}

export interface TrailingReturn {
  label: string;
  /** absolute % for ≤1y, CAGR for >1y */
  value: number;
  annualised: boolean;
  from: Date;
  to: Date;
}

const TRAILING_PERIODS: { label: string; days?: number; months?: number; years?: number }[] = [
  { label: '1W', days: 7 },
  { label: '1M', months: 1 },
  { label: '3M', months: 3 },
  { label: '6M', months: 6 },
  { label: 'YTD' },
  { label: '1Y', years: 1 },
  { label: '2Y', years: 2 },
  { label: '3Y', years: 3 },
  { label: '5Y', years: 5 },
  { label: '7Y', years: 7 },
  { label: '10Y', years: 10 },
];

export function trailingReturns(series: NavPoint[]): TrailingReturn[] {
  if (series.length < 2) return [];
  const latest = series[series.length - 1];
  const out: TrailingReturn[] = [];

  for (const p of TRAILING_PERIODS) {
    let from: Date;
    if (p.label === 'YTD') {
      from = new Date(latest.date.getFullYear() - 1, 11, 31);
    } else if (p.days) {
      from = new Date(latest.date.getTime() - p.days * DAY_MS);
    } else if (p.months) {
      from = addMonthsClamped(latest.date, -p.months);
    } else {
      from = addMonthsClamped(latest.date, -12 * (p.years ?? 0));
    }
    const start = navOnOrBefore(series, from);
    if (!start || start.date.getTime() === latest.date.getTime()) continue;
    // require the series to actually reach back (tolerate a 10-day gap at inception)
    if (start.date.getTime() > from.getTime() + 10 * DAY_MS) continue;
    const yrs = yearsBetween(start.date, latest.date);
    const annualised = yrs > 1.02;
    out.push({
      label: p.label,
      value: annualised
        ? cagr(start.nav, latest.nav, yrs)
        : absoluteReturn(start.nav, latest.nav),
      annualised,
      from: start.date,
      to: latest.date,
    });
  }

  // since inception
  const first = series[0];
  const yrs = yearsBetween(first.date, latest.date);
  out.push({
    label: 'Since launch',
    value: yrs > 1.02 ? cagr(first.nav, latest.nav, yrs) : absoluteReturn(first.nav, latest.nav),
    annualised: yrs > 1.02,
    from: first.date,
    to: latest.date,
  });
  return out;
}

/* ---------------- calendar-year & monthly returns ---------------- */

export interface YearReturn {
  year: number;
  value: number;
  partial: boolean;
}

export function calendarYearReturns(series: NavPoint[]): YearReturn[] {
  if (series.length < 2) return [];
  const first = series[0];
  const last = series[series.length - 1];
  const out: YearReturn[] = [];
  for (let y = first.date.getFullYear(); y <= last.date.getFullYear(); y++) {
    const start = navOnOrBefore(series, new Date(y - 1, 11, 31)) ?? first;
    const end = navOnOrBefore(series, new Date(y, 11, 31));
    if (!end || end.date.getFullYear() < y) continue;
    if (start.date.getTime() >= end.date.getTime()) continue;
    out.push({
      year: y,
      value: absoluteReturn(start.nav, end.nav),
      partial: y === last.date.getFullYear() && last.date.getMonth() < 11,
    });
  }
  return out;
}

export interface MonthCell {
  year: number;
  month: number; // 0-11
  value: number;
}

export function monthlyReturns(series: NavPoint[]): MonthCell[] {
  const out: MonthCell[] = [];
  if (series.length < 2) return out;
  const first = series[0];
  const last = series[series.length - 1];
  const cur = new Date(first.date.getFullYear(), first.date.getMonth(), 1);
  while (cur <= last.date) {
    const prevEnd = navOnOrBefore(series, new Date(cur.getFullYear(), cur.getMonth(), 0));
    const monthEnd = navOnOrBefore(series, new Date(cur.getFullYear(), cur.getMonth() + 1, 0));
    if (prevEnd && monthEnd && monthEnd.date > prevEnd.date) {
      out.push({
        year: cur.getFullYear(),
        month: cur.getMonth(),
        value: absoluteReturn(prevEnd.nav, monthEnd.nav),
      });
    }
    cur.setMonth(cur.getMonth() + 1);
  }
  return out;
}

/* ---------------- rolling returns ---------------- */

export interface RollingPoint {
  date: Date; // window START date
  value: number; // CAGR (or absolute for 1y windows - still annual by construction)
}

export interface RollingStats {
  points: RollingPoint[];
  min: number;
  max: number;
  mean: number;
  median: number;
  positivePct: number;
  /** share of windows in return bands - the "consistency" read */
  bands: { label: string; share: number }[];
  count: number;
}

export function rollingReturns(
  series: NavPoint[],
  windowYears: number,
  stepDays = 5,
): RollingStats | null {
  if (series.length < 2) return null;
  const points: RollingPoint[] = [];
  const last = series[series.length - 1].date;
  for (let i = 0; i < series.length; i += stepDays) {
    const start = series[i];
    const endDate = addMonthsClamped(start.date, windowYears * 12);
    if (endDate > last) break;
    const end = navOnOrBefore(series, endDate);
    if (!end) continue;
    points.push({ date: start.date, value: cagr(start.nav, end.nav, windowYears) });
  }
  if (points.length < 4) return null;

  const vals = points.map((p) => p.value).sort((a, b) => a - b);
  const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
  const median = vals[Math.floor(vals.length / 2)];
  const positivePct = (vals.filter((v) => v > 0).length / vals.length) * 100;
  const bandDefs = [
    { label: 'Below 0%', test: (v: number) => v < 0 },
    { label: '0-8%', test: (v: number) => v >= 0 && v < 8 },
    { label: '8-12%', test: (v: number) => v >= 8 && v < 12 },
    { label: '12-15%', test: (v: number) => v >= 12 && v < 15 },
    { label: '15-20%', test: (v: number) => v >= 15 && v < 20 },
    { label: 'Above 20%', test: (v: number) => v >= 20 },
  ];
  const bands = bandDefs.map((b) => ({
    label: b.label,
    share: (vals.filter(b.test).length / vals.length) * 100,
  }));
  return {
    points,
    min: vals[0],
    max: vals[vals.length - 1],
    mean,
    median,
    positivePct,
    bands,
    count: vals.length,
  };
}

/* ---------------- risk ---------------- */

export interface RiskMetrics {
  windowYears: number;
  annualisedReturn: number;
  volatility: number; // annualised std dev %
  sharpe: number;
  sortino: number;
  maxDrawdown: number; // negative %
  maxDrawdownPeak: Date;
  maxDrawdownTrough: Date;
  recoveredBy: Date | null;
  currentDrawdown: number; // negative %, 0 if at high
}

function dailyReturns(series: NavPoint[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < series.length; i++) {
    out.push(series[i].nav / series[i - 1].nav - 1);
  }
  return out;
}

function stdDev(xs: number[]): number {
  if (xs.length < 2) return NaN;
  const mean = xs.reduce((s, v) => s + v, 0) / xs.length;
  const varr = xs.reduce((s, v) => s + (v - mean) ** 2, 0) / (xs.length - 1);
  return Math.sqrt(varr);
}

export function riskMetrics(
  series: NavPoint[],
  windowYears = 3,
  riskFreePct = DEFAULT_RISK_FREE,
): RiskMetrics | null {
  if (series.length < 2) return null;
  const last = series[series.length - 1];
  const from = addMonthsClamped(last.date, -12 * windowYears);
  let window = series.filter((p) => p.date >= from);
  let effectiveYears = windowYears;
  if (window.length < TRADING_DAYS) {
    // young fund: use whatever history exists, but be honest about the window
    window = series;
    effectiveYears = Math.max(yearsBetween(window[0].date, last.date), 0.5);
    if (window.length < 60) return null;
  }

  const rets = dailyReturns(window);
  const vol = stdDev(rets) * Math.sqrt(TRADING_DAYS) * 100;
  const annRet = cagr(window[0].nav, last.nav, yearsBetween(window[0].date, last.date));
  const rfDaily = riskFreePct / 100 / TRADING_DAYS;
  const downside = rets.filter((r) => r < rfDaily).map((r) => r - rfDaily);
  const downsideDev =
    downside.length > 1
      ? Math.sqrt(downside.reduce((s, v) => s + v * v, 0) / rets.length) *
        Math.sqrt(TRADING_DAYS) *
        100
      : NaN;

  // drawdown over the window
  let peak = window[0];
  let mddPeak = window[0];
  let mddTrough = window[0];
  let mdd = 0;
  let recoveredBy: Date | null = null;
  for (const p of window) {
    if (p.nav > peak.nav) peak = p;
    const dd = ((p.nav - peak.nav) / peak.nav) * 100;
    if (dd < mdd) {
      mdd = dd;
      mddPeak = peak;
      mddTrough = p;
      recoveredBy = null;
    }
    if (recoveredBy === null && mdd < 0 && p.nav >= mddPeak.nav && p.date > mddTrough.date) {
      recoveredBy = p.date;
    }
  }
  const allTimePeak = window.reduce((m, p) => (p.nav > m.nav ? p : m), window[0]);
  const currentDrawdown = ((last.nav - allTimePeak.nav) / allTimePeak.nav) * 100;

  return {
    windowYears: effectiveYears,
    annualisedReturn: annRet,
    volatility: vol,
    sharpe: (annRet - riskFreePct) / vol,
    sortino: Number.isFinite(downsideDev) ? (annRet - riskFreePct) / downsideDev : NaN,
    maxDrawdown: mdd,
    maxDrawdownPeak: mddPeak.date,
    maxDrawdownTrough: mddTrough.date,
    recoveredBy,
    currentDrawdown: Math.min(currentDrawdown, 0),
  };
}

/** Full drawdown curve (for the underwater chart). */
export function drawdownSeries(series: NavPoint[]): { date: Date; value: number }[] {
  let peak = -Infinity;
  return series.map((p) => {
    if (p.nav > peak) peak = p.nav;
    return { date: p.date, value: ((p.nav - peak) / peak) * 100 };
  });
}

/* ---------------- benchmark-relative (via index-fund proxy NAVs) ---------------- */

export interface RelativeMetrics {
  beta: number;
  alpha: number; // annualised %, CAPM
  rSquared: number;
  upCapture: number;
  downCapture: number;
}

export function relativeMetrics(
  fund: NavPoint[],
  benchmark: NavPoint[],
  windowYears = 3,
  riskFreePct = DEFAULT_RISK_FREE,
): RelativeMetrics | null {
  if (fund.length < 2 || benchmark.length < 2) return null;
  const last = fund[fund.length - 1].date;
  const from = addMonthsClamped(last, -12 * windowYears);

  // align on common dates
  const benchByTime = new Map(benchmark.map((p) => [p.date.getTime(), p.nav]));
  const aligned: { f: number; b: number }[] = [];
  let prevF: number | null = null;
  let prevB: number | null = null;
  for (const p of fund) {
    if (p.date < from) continue;
    const b = benchByTime.get(p.date.getTime());
    if (b === undefined) continue;
    if (prevF !== null && prevB !== null) {
      aligned.push({ f: p.nav / prevF - 1, b: b / prevB - 1 });
    }
    prevF = p.nav;
    prevB = b;
  }
  if (aligned.length < 120) return null;

  const fs = aligned.map((a) => a.f);
  const bs = aligned.map((a) => a.b);
  const meanF = fs.reduce((s, v) => s + v, 0) / fs.length;
  const meanB = bs.reduce((s, v) => s + v, 0) / bs.length;
  let cov = 0;
  let varB = 0;
  let varF = 0;
  for (let i = 0; i < aligned.length; i++) {
    cov += (fs[i] - meanF) * (bs[i] - meanB);
    varB += (bs[i] - meanB) ** 2;
    varF += (fs[i] - meanF) ** 2;
  }
  cov /= aligned.length - 1;
  varB /= aligned.length - 1;
  varF /= aligned.length - 1;

  const beta = cov / varB;
  const corr = cov / Math.sqrt(varB * varF);
  const annF = (Math.pow(1 + meanF, TRADING_DAYS) - 1) * 100;
  const annB = (Math.pow(1 + meanB, TRADING_DAYS) - 1) * 100;
  const alpha = annF - (riskFreePct + beta * (annB - riskFreePct));

  const ups = aligned.filter((a) => a.b > 0);
  const downs = aligned.filter((a) => a.b < 0);
  const cap = (rows: { f: number; b: number }[]) => {
    if (rows.length < 10) return NaN;
    const gf = rows.reduce((s, a) => s + a.f, 0) / rows.length;
    const gb = rows.reduce((s, a) => s + a.b, 0) / rows.length;
    return (gf / gb) * 100;
  };

  return {
    beta,
    alpha,
    rSquared: corr * corr,
    upCapture: cap(ups),
    downCapture: cap(downs),
  };
}

/* ---------------- XIRR ---------------- */

export interface Cashflow {
  date: Date;
  amount: number; // negative = money in (invested), positive = money out/value
}

/** Annualised money-weighted return, %. Newton with bisection fallback. */
export function xirr(flows: Cashflow[]): number {
  if (flows.length < 2) return NaN;
  const t0 = flows[0].date.getTime();
  const yrs = flows.map((f) => (f.date.getTime() - t0) / (365.25 * DAY_MS));
  const amts = flows.map((f) => f.amount);
  if (!amts.some((a) => a < 0) || !amts.some((a) => a > 0)) return NaN;

  const npv = (r: number) => amts.reduce((s, a, i) => s + a / Math.pow(1 + r, yrs[i]), 0);
  const dnpv = (r: number) =>
    amts.reduce((s, a, i) => s - (yrs[i] * a) / Math.pow(1 + r, yrs[i] + 1), 0);

  let r = 0.1;
  for (let i = 0; i < 50; i++) {
    const f = npv(r);
    const d = dnpv(r);
    if (Math.abs(d) < 1e-12) break;
    const next = r - f / d;
    if (!Number.isFinite(next) || next <= -0.999) break;
    if (Math.abs(next - r) < 1e-9) return next * 100;
    r = next;
  }
  // bisection fallback
  let lo = -0.99;
  let hi = 10;
  let flo = npv(lo);
  if (flo * npv(hi) > 0) return NaN;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid);
    if (Math.abs(fm) < 1e-9) return mid * 100;
    if (flo * fm < 0) hi = mid;
    else {
      lo = mid;
      flo = fm;
    }
  }
  return ((lo + hi) / 2) * 100;
}

/* ---------------- SIP / SWP / lumpsum backtests ---------------- */

export interface SipResult {
  invested: number;
  finalValue: number;
  units: number;
  instalments: number;
  absoluteReturn: number;
  xirr: number;
  timeline: { date: Date; invested: number; value: number }[];
  yearly: {
    year: number;
    monthlySip: number;
    investedInYear: number;
    cumulativeInvested: number;
    valueAtYearEnd: number;
  }[];
  skipped: number; // instalments that fell after the last NAV
}

/**
 * Backtest a monthly SIP between two real dates on actual NAV history.
 * stepUpPct raises the instalment every 12 instalments (anniversary step-up).
 */
export function simulateSIP(
  series: NavPoint[],
  monthlyAmount: number,
  startDate: Date,
  endDate: Date,
  stepUpPct = 0,
): SipResult | null {
  if (series.length < 2 || monthlyAmount <= 0 || startDate >= endDate) return null;

  const buys: { date: Date; amount: number; units: number }[] = [];
  let amount = monthlyAmount;
  let skipped = 0;
  for (let i = 0; ; i++) {
    const due = addMonthsClamped(startDate, i);
    if (due > endDate) break;
    if (i > 0 && i % 12 === 0 && stepUpPct > 0) amount = amount * (1 + stepUpPct / 100);
    const buy = navOnOrAfter(series, due);
    if (!buy || buy.date > endDate) {
      skipped++;
      continue;
    }
    buys.push({ date: buy.date, amount, units: amount / buy.nav });
  }
  if (buys.length === 0) return null;

  const valueEnd = navOnOrBefore(series, endDate);
  if (!valueEnd) return null;

  const invested = buys.reduce((s, b) => s + b.amount, 0);
  const units = buys.reduce((s, b) => s + b.units, 0);
  const finalValue = units * valueEnd.nav;

  // growth timeline sampled weekly for the chart
  const timeline: { date: Date; invested: number; value: number }[] = [];
  let bi = 0;
  let cumUnits = 0;
  let cumInv = 0;
  const startT = buys[0].date.getTime();
  for (const p of series) {
    if (p.date.getTime() < startT || p.date > endDate) continue;
    while (bi < buys.length && buys[bi].date.getTime() <= p.date.getTime()) {
      cumUnits += buys[bi].units;
      cumInv += buys[bi].amount;
      bi++;
    }
    timeline.push({ date: p.date, invested: cumInv, value: cumUnits * p.nav });
  }
  const sampled = timeline.filter(
    (_, i) => i % Math.max(1, Math.floor(timeline.length / 260)) === 0 || i === timeline.length - 1,
  );

  // year-by-year
  const yearly: SipResult['yearly'] = [];
  const years = new Set(buys.map((b) => b.date.getFullYear()));
  let cum = 0;
  for (const y of [...years].sort()) {
    const inYear = buys.filter((b) => b.date.getFullYear() === y);
    const investedInYear = inYear.reduce((s, b) => s + b.amount, 0);
    cum += investedInYear;
    const yearEnd = navOnOrBefore(series, new Date(Math.min(new Date(y, 11, 31).getTime(), endDate.getTime())));
    const unitsByYearEnd = buys
      .filter((b) => b.date.getFullYear() <= y)
      .reduce((s, b) => s + b.units, 0);
    yearly.push({
      year: y,
      monthlySip: inYear[inYear.length - 1].amount,
      investedInYear,
      cumulativeInvested: cum,
      valueAtYearEnd: yearEnd ? unitsByYearEnd * yearEnd.nav : NaN,
    });
  }

  const flows: Cashflow[] = [
    ...buys.map((b) => ({ date: b.date, amount: -b.amount })),
    { date: valueEnd.date, amount: finalValue },
  ];

  return {
    invested,
    finalValue,
    units,
    instalments: buys.length,
    absoluteReturn: ((finalValue - invested) / invested) * 100,
    xirr: xirr(flows),
    timeline: sampled,
    yearly,
    skipped,
  };
}

export interface SwpResult {
  initialInvestment: number;
  totalWithdrawn: number;
  finalValue: number;
  monthsSustained: number;
  exhausted: boolean;
  exhaustedOn: Date | null;
  xirr: number;
  timeline: { date: Date; value: number; withdrawn: number }[];
}

/**
 * Backtest an SWP: invest a corpus on startDate, withdraw a fixed amount
 * monthly from withdrawalStart (defaults to one month after) until endDate
 * or until the corpus runs out.
 */
export function simulateSWP(
  series: NavPoint[],
  corpus: number,
  monthlyWithdrawal: number,
  startDate: Date,
  endDate: Date,
): SwpResult | null {
  if (series.length < 2 || corpus <= 0 || monthlyWithdrawal <= 0 || startDate >= endDate)
    return null;
  const buy = navOnOrAfter(series, startDate);
  if (!buy || buy.date >= endDate) return null;

  let units = corpus / buy.nav;
  let totalWithdrawn = 0;
  let exhausted = false;
  let exhaustedOn: Date | null = null;
  const flows: Cashflow[] = [{ date: buy.date, amount: -corpus }];
  const withdrawals: { date: Date; amount: number }[] = [];

  for (let i = 1; ; i++) {
    const due = addMonthsClamped(buy.date, i);
    if (due > endDate) break;
    const at = navOnOrAfter(series, due);
    if (!at || at.date > endDate) break;
    const available = units * at.nav;
    const w = Math.min(monthlyWithdrawal, available);
    units -= w / at.nav;
    totalWithdrawn += w;
    withdrawals.push({ date: at.date, amount: w });
    flows.push({ date: at.date, amount: w });
    if (available <= monthlyWithdrawal) {
      exhausted = true;
      exhaustedOn = at.date;
      break;
    }
  }

  const valueEnd = navOnOrBefore(series, exhaustedOn ?? endDate);
  const finalValue = valueEnd ? units * valueEnd.nav : 0;
  if (valueEnd && finalValue > 0.01) flows.push({ date: valueEnd.date, amount: finalValue });

  // timeline
  const timeline: SwpResult['timeline'] = [];
  let wi = 0;
  let u = corpus / buy.nav;
  let wSum = 0;
  for (const p of series) {
    if (p.date < buy.date) continue;
    if (p.date > (exhaustedOn ?? endDate)) break;
    while (wi < withdrawals.length && withdrawals[wi].date.getTime() <= p.date.getTime()) {
      u -= withdrawals[wi].amount / (navOnOrBefore(series, withdrawals[wi].date)?.nav ?? p.nav);
      wSum += withdrawals[wi].amount;
      wi++;
    }
    timeline.push({ date: p.date, value: Math.max(u, 0) * p.nav, withdrawn: wSum });
  }
  const sampled = timeline.filter(
    (_, i) => i % Math.max(1, Math.floor(timeline.length / 260)) === 0 || i === timeline.length - 1,
  );

  return {
    initialInvestment: corpus,
    totalWithdrawn,
    finalValue,
    monthsSustained: withdrawals.length,
    exhausted,
    exhaustedOn,
    xirr: xirr(flows),
    timeline: sampled,
  };
}

export interface LumpsumResult {
  invested: number;
  finalValue: number;
  absoluteReturn: number;
  cagr: number;
  years: number;
}

export function simulateLumpsum(
  series: NavPoint[],
  amount: number,
  startDate: Date,
  endDate: Date,
): LumpsumResult | null {
  const buy = navOnOrAfter(series, startDate);
  const sell = navOnOrBefore(series, endDate);
  if (!buy || !sell || buy.date >= sell.date || amount <= 0) return null;
  const years = yearsBetween(buy.date, sell.date);
  const finalValue = (amount / buy.nav) * sell.nav;
  return {
    invested: amount,
    finalValue,
    absoluteReturn: ((finalValue - amount) / amount) * 100,
    cagr: years > 0 ? cagr(buy.nav, sell.nav, years) : NaN,
    years,
  };
}

/* ---------------- goal planner ---------------- */

/** Monthly SIP needed to reach `target` in `years` at `annualReturnPct`, with annual step-up. */
export function requiredSIP(
  target: number,
  years: number,
  annualReturnPct: number,
  stepUpPct = 0,
): number {
  const r = annualReturnPct / 100 / 12;
  const months = Math.round(years * 12);
  // future value of ₹1/month with step-up, iteratively (no closed form with step-up)
  let fv = 0;
  let instalment = 1;
  for (let m = 0; m < months; m++) {
    if (m > 0 && m % 12 === 0) instalment *= 1 + stepUpPct / 100;
    fv = (fv + instalment) * (1 + r);
  }
  return target / fv;
}

/* ---------------- portfolio overlap ---------------- */

export interface Holding {
  name: string;
  isin?: string;
  weight: number; // % of portfolio
  sector?: string;
  /** EQUITY / DEBT / CASH… - overlap math only uses EQUITY rows */
  nature?: string;
}

export interface OverlapResult {
  /** Dezerv-style overlap: Σ min(wA, wB) over common stocks, % */
  overlapPct: number;
  commonCount: number;
  common: { name: string; sector?: string; weightA: number; weightB: number; min: number }[];
  onlyA: Holding[];
  onlyB: Holding[];
  sectorA: { sector: string; weight: number }[];
  sectorB: { sector: string; weight: number }[];
  tier: 'none' | 'low' | 'moderate' | 'significant' | 'extreme';
}

/**
 * Cross-source stock-name key: "HDFC Bank Ltd" ≡ "HDFC Bank Limited",
 * "Larsen & Toubro" ≡ "Larsen and Toubro". Keep in sync with
 * scripts/pipeline/build-stocks.mjs.
 */
export function nameKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/&/g, ' AND ')
    .replace(/\b(LTD|LIMITED|CO|CORP|CORPORATION|INC|THE)\b\.?/g, '')
    .replace(/[^A-Z0-9]/g, '');
}

function idKey(h: Holding): string | null {
  return h.isin && h.isin.length > 5 ? h.isin : null;
}

function sectorBreakdown(holdings: Holding[]): { sector: string; weight: number }[] {
  const map = new Map<string, number>();
  for (const h of holdings) {
    const s = h.sector?.trim() || 'Other';
    map.set(s, (map.get(s) ?? 0) + h.weight);
  }
  return [...map.entries()]
    .map(([sector, weight]) => ({ sector, weight }))
    .sort((a, b) => b.weight - a.weight);
}

export function portfolioOverlap(a: Holding[], b: Holding[]): OverlapResult {
  // Two-pass matching: stable ids first, then normalised names - so a fund
  // from the bundled snapshot still matches one fetched live with ISINs.
  const byId = new Map<string, Holding>();
  const byName = new Map<string, Holding>();
  for (const h of b) {
    const id = idKey(h);
    if (id && !byId.has(id)) byId.set(id, h);
    const nk = nameKey(h.name);
    if (nk && !byName.has(nk)) byName.set(nk, h);
  }

  const common: OverlapResult['common'] = [];
  const onlyA: Holding[] = [];
  const matchedB = new Set<Holding>();

  for (const h of a) {
    const id = idKey(h);
    const match =
      (id !== null ? byId.get(id) : undefined) ?? byName.get(nameKey(h.name));
    if (match && !matchedB.has(match)) {
      matchedB.add(match);
      common.push({
        name: h.name,
        sector: h.sector ?? match.sector,
        weightA: h.weight,
        weightB: match.weight,
        min: Math.min(h.weight, match.weight),
      });
    } else onlyA.push(h);
  }
  const onlyB = b.filter((h) => !matchedB.has(h));
  const overlapPct = common.reduce((s, c) => s + c.min, 0);
  common.sort((x, y) => y.min - x.min);

  const tier =
    overlapPct <= 0.5
      ? 'none'
      : overlapPct < 20
        ? 'low'
        : overlapPct < 60
          ? 'moderate'
          : overlapPct < 80
            ? 'significant'
            : 'extreme';

  return {
    overlapPct,
    commonCount: common.length,
    common,
    onlyA: onlyA.sort((x, y) => y.weight - x.weight),
    onlyB: onlyB.sort((x, y) => y.weight - x.weight),
    sectorA: sectorBreakdown(a),
    sectorB: sectorBreakdown(b),
    tier,
  };
}
