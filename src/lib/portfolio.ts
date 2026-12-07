/**
 * "My portfolio": the mutual funds a visitor imported from their CAS, kept
 * on this device only, valued with live NAVs.
 *
 * Pure functions: FIFO purchase lots (for cost, holding period and tax),
 * live value and gains, money-weighted return (XIRR), the Indian financial
 * year, and the equity capital-gains rules used by the tax planner.
 */
import { xirr, type Cashflow } from './analytics';
import type { CasFund, CasTransaction } from './casImport';

export const PORTFOLIO_KEY = 'prikosh.myportfolio.v1';

export interface PortfolioFund {
  isin: string;
  code: number;
  name: string;
  plan: 'direct' | 'regular' | null;
  units: number;
  /** cost of the units still held, as printed on the statement */
  costValue?: number;
  /** value and NAV on the statement date, used until live NAVs arrive */
  statementValue?: number;
  statementNav?: number;
  transactions: CasTransaction[];
}

export interface Portfolio {
  /** the built-in example, not the visitor's own money */
  sample?: boolean;
  importedAt: string;
  /** statement date, when the CAS printed one */
  asOf: string | null;
  funds: PortfolioFund[];
}

export function portfolioFromCas(funds: CasFund[], asOf: string | null): Portfolio {
  return {
    importedAt: new Date().toISOString(),
    asOf,
    funds: funds
      .filter((f) => f.code !== null && (f.units ?? 0) > 0)
      .map((f) => ({
        isin: f.isin,
        code: f.code!,
        name: f.label,
        plan: f.plan,
        units: f.units!,
        costValue: f.costValue,
        statementValue: f.value,
        statementNav: f.nav,
        transactions: f.transactions,
      })),
  };
}

/** A realistic example (three funds, dummy statement on real NAVs) to explore before importing. */
export async function samplePortfolio(): Promise<Portfolio> {
  const m = await import('../data/sample-portfolio.json');
  return m.default as unknown as Portfolio;
}

export function loadPortfolio(): Portfolio | null {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PORTFOLIO_KEY) ?? 'null') as Portfolio | null;
    return raw && Array.isArray(raw.funds) ? raw : null;
  } catch {
    return null;
  }
}

export function savePortfolio(p: Portfolio | null) {
  try {
    if (p) window.localStorage.setItem(PORTFOLIO_KEY, JSON.stringify(p));
    else window.localStorage.removeItem(PORTFOLIO_KEY);
  } catch {
    // private mode / storage full: the page still works for this visit
  }
}

/* ---------------- lots (first in, first out) ---------------- */

export interface Lot {
  date: string;
  units: number;
  /** purchase NAV */
  nav: number;
}

export interface Realised {
  saleDate: string;
  buyDate: string;
  units: number;
  gain: number;
}

/**
 * Replay purchases and redemptions oldest first. Units sold come out of the
 * oldest lots (how Indian capital gains are computed for mutual funds).
 */
export function lotsFromTransactions(txs: CasTransaction[]): { open: Lot[]; realised: Realised[] } {
  const open: Lot[] = [];
  const realised: Realised[] = [];
  for (const t of [...txs].sort((a, b) => a.date.localeCompare(b.date))) {
    if (t.units > 0) {
      open.push({ date: t.date, units: t.units, nav: t.nav });
      continue;
    }
    let toSell = -t.units;
    while (toSell > 1e-6 && open.length) {
      const lot = open[0];
      const used = Math.min(lot.units, toSell);
      realised.push({ saleDate: t.date, buyDate: lot.date, units: used, gain: used * (t.nav - lot.nav) });
      lot.units -= used;
      toSell -= used;
      if (lot.units <= 1e-6) open.shift();
    }
  }
  return { open, realised };
}

/** Lots only describe the holding when they add up to the units held. */
export function lotsMatch(fund: PortfolioFund, lots: Lot[]): boolean {
  const total = lots.reduce((a, l) => a + l.units, 0);
  return Math.abs(total - fund.units) <= Math.max(0.01, fund.units * 0.001);
}

/* ---------------- value, gain, return ---------------- */

export interface LiveNav {
  nav: number;
  date: Date;
  previous: number | null;
}

export interface FundPosition {
  fund: PortfolioFund;
  value: number;
  /** null when the statement has no cost and no full transaction history */
  invested: number | null;
  gain: number | null;
  dayChange: number | null;
  navDate: Date | null;
}

export function position(fund: PortfolioFund, live: LiveNav | undefined): FundPosition {
  const nav = live?.nav ?? fund.statementNav ?? null;
  const value = nav !== null ? fund.units * nav : (fund.statementValue ?? 0);
  const { open } = lotsFromTransactions(fund.transactions);
  const fromLots = lotsMatch(fund, open) ? open.reduce((a, l) => a + l.units * l.nav, 0) : null;
  const invested = fund.costValue ?? fromLots;
  return {
    fund,
    value,
    invested,
    gain: invested !== null ? value - invested : null,
    dayChange: live && live.previous !== null ? fund.units * (live.nav - live.previous) : null,
    navDate: live?.date ?? null,
  };
}

/**
 * Money-weighted return over the funds whose full history is on the
 * statement: every purchase as money in, redemptions as money out, today's
 * value as the final inflow. NaN when there isn't enough history.
 */
export function portfolioXirr(positions: FundPosition[], today: Date): number {
  const flows: Cashflow[] = [];
  let end = 0;
  for (const p of positions) {
    const { open } = lotsFromTransactions(p.fund.transactions);
    if (!p.fund.transactions.length || !lotsMatch(p.fund, open)) continue;
    for (const t of p.fund.transactions) flows.push({ date: new Date(t.date), amount: -t.amount });
    end += p.value;
  }
  if (!flows.length || end <= 0) return NaN;
  flows.sort((a, b) => a.date.getTime() - b.date.getTime());
  flows.push({ date: today, amount: end });
  return xirr(flows);
}

/* ---------------- tax (equity-oriented funds, FY 2025-26 rules) ---------------- */

export const LTCG_EXEMPTION = 125_000;
export const LTCG_RATE = 12.5;
export const STCG_RATE = 20;

/** Indian financial year that contains `d`: April to March */
export function financialYear(d: Date): { start: Date; end: Date; label: string } {
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return {
    start: new Date(y, 3, 1),
    end: new Date(y + 1, 2, 31, 23, 59, 59),
    label: `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}`,
  };
}

/** Taxed like equity: 12-month clock, 12.5% LTCG over ₹1.25 lakh, 20% STCG. */
export function isEquityOriented(category: string): boolean {
  const c = category.toLowerCase();
  if (/gold|silver|debt|gilt|bond|liquid|overnight|money market|fund of funds|fof|international|global|overseas/.test(c))
    return false;
  return /equity scheme|elss|aggressive hybrid|arbitrage|equity savings|index fund|etf/.test(c);
}

export const isElss = (category: string) => /elss/i.test(category);

/** held more than 12 months on `on`? (equity rule) */
export function isLongTerm(buyDate: string, on: Date): boolean {
  const b = new Date(buyDate);
  const limit = new Date(b.getFullYear() + 1, b.getMonth(), b.getDate());
  return on.getTime() > limit.getTime();
}

export function addYears(iso: string, years: number): Date {
  const d = new Date(iso);
  return new Date(d.getFullYear() + years, d.getMonth(), d.getDate());
}

/* ---------------- regular → direct ---------------- */

/** a scheme name with the plan words removed, so both plans share a key */
export function twinKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/\b(direct|regular|plan|option|fund|scheme|the)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .sort()
    .join(' ');
}

/** The direct plan of the same scheme and option, from the full scheme list. */
export function findDirectTwin(
  name: string,
  schemes: { schemeCode: number; schemeName: string }[],
): { schemeCode: number; schemeName: string } | null {
  const key = twinKey(name);
  return schemes.find((s) => /\bdirect\b/i.test(s.schemeName) && twinKey(s.schemeName) === key) ?? null;
}
