/**
 * "My exposure map" engine — pure functions, no React.
 *
 * 1. Stock master: resolve whatever a user types, exports or screenshots
 *    ("HDFCBANK", "HDFC Bank", "HDFC Bank Limited", "INE040A01034", "Paytm")
 *    to one company and its sector, in the same 10-sector taxonomy the fund
 *    portfolios use (src/data/stocks.json, built by scripts/pipeline/build-stocks.mjs).
 * 2. Look-through: combine fund portfolios (× amount invested) and direct
 *    stocks into one company- and sector-level exposure.
 * 3. Concentration vs the market (Nifty 500 sector mix) and the sectors the
 *    portfolio is light in, with funds that lean into them.
 */
import { nameKey, type Holding } from './analytics';
import type { BundledHoldingsFile } from './api';

/* ---------------- stock master ---------------- */

export interface StockMasterFile {
  generatedAt: string;
  sectors: string[];
  /** size buckets: Large, Mid, Small, Other (listed outside the Nifty 500) */
  caps?: string[];
  market: {
    index: string;
    proxy: string;
    asOf: string | null;
    weights: Record<string, number>;
    /** the market's size mix, % */
    caps?: Record<string, number>;
  };
  aliases: Record<string, string>;
  /** [symbol|null, name, isin|null, sectorId|-1, capId|-1] */
  stocks: [string | null, string, string | null, number, number?][];
}

export interface StockRef {
  symbol: string | null;
  name: string;
  isin: string | null;
  sector: string | null;
  /** Large / Mid / Small / Other, or null when unknown */
  cap?: string | null;
}

export interface StockIndex {
  sectors: string[];
  market: StockMasterFile['market'];
  list: (StockRef & { key: string })[];
  bySymbol: Map<string, StockRef>;
  byIsin: Map<string, StockRef>;
  byKey: Map<string, StockRef>;
  aliases: Map<string, StockRef>;
}

let masterPromise: Promise<StockIndex | null> | null = null;

/** Lazy-loaded (~55 KB gzipped) — only the exposure map needs it. */
export function loadStockIndex(): Promise<StockIndex | null> {
  masterPromise ??= import('../data/stocks.json')
    .then((m) => buildStockIndex(m.default as unknown as StockMasterFile))
    .catch(() => null);
  return masterPromise;
}

export function buildStockIndex(file: StockMasterFile): StockIndex {
  const list: StockIndex['list'] = [];
  const bySymbol = new Map<string, StockRef>();
  const byIsin = new Map<string, StockRef>();
  const byKey = new Map<string, StockRef>();
  for (const [symbol, name, isin, sectorId, capId] of file.stocks) {
    const ref: StockRef = {
      symbol,
      name,
      isin,
      sector: file.sectors[sectorId] ?? null,
      cap: capId !== undefined && capId >= 0 ? (file.caps?.[capId] ?? null) : null,
    };
    const key = nameKey(name);
    list.push({ ...ref, key });
    if (symbol) bySymbol.set(symbol.toUpperCase(), ref);
    if (isin) byIsin.set(isin.toUpperCase(), ref);
    // Prefer the entry that carries a symbol / sector when names collide.
    const prev = byKey.get(key);
    if (!prev || (!prev.symbol && symbol) || (!prev.sector && ref.sector)) byKey.set(key, ref);
  }
  const aliases = new Map<string, StockRef>();
  for (const [alias, symbol] of Object.entries(file.aliases)) {
    const ref = bySymbol.get(symbol.toUpperCase());
    if (ref) aliases.set(nameKey(alias), ref);
  }
  return { sectors: file.sectors, market: file.market, list, bySymbol, byIsin, byKey, aliases };
}

/** Strip exchange decorations brokers add: "NSE:RELIANCE", "IRFC-EQ", "TCS.NS". */
export function cleanTicker(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/^(NSE|BSE)\s*[:-]\s*/, '')
    .replace(/[-.](EQ|BE|BZ|SM|ST|NS|BO|NSE|BSE)$/, '')
    .replace(/\s+#$/, '')
    .trim();
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** Sørensen–Dice similarity over character bigrams, 0..1. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const A = bigrams(a);
  const B = bigrams(b);
  let overlap = 0;
  for (const [g, n] of A) overlap += Math.min(n, B.get(g) ?? 0);
  return (2 * overlap) / (a.length - 1 + (b.length - 1));
}

export type MatchHow = 'symbol' | 'isin' | 'alias' | 'name' | 'prefix' | 'fuzzy';
export interface StockMatch {
  stock: StockRef;
  how: MatchHow;
  /** 1 = certain; below ~0.85 the UI asks the user to confirm. */
  confidence: number;
}

const ISIN_RE = /^IN[EF0-9][A-Z0-9]{8}\d$/;

export function matchStock(index: StockIndex, raw: string): StockMatch | null {
  const text = raw.trim();
  if (!text) return null;
  const ticker = cleanTicker(text);
  if (ISIN_RE.test(ticker)) {
    const s = index.byIsin.get(ticker);
    if (s) return { stock: s, how: 'isin', confidence: 1 };
  }
  const bySym = index.bySymbol.get(ticker) ?? index.bySymbol.get(ticker.replace(/\s+/g, ''));
  if (bySym) return { stock: bySym, how: 'symbol', confidence: 1 };

  const key = nameKey(text);
  if (key.length < 2) return null;
  const alias = index.aliases.get(key);
  if (alias) return { stock: alias, how: 'alias', confidence: 1 };
  const exact = index.byKey.get(key);
  if (exact) return { stock: exact, how: 'name', confidence: 1 };

  // "Bajaj Finance" → "Bajaj Finance Ltd" works above; "Tata Consultancy" →
  // a unique company whose name starts with it is nearly as safe.
  if (key.length >= 4) {
    const starts = index.list.filter((s) => s.key.startsWith(key));
    if (starts.length === 1) return { stock: starts[0], how: 'prefix', confidence: 0.95 };
    if (starts.length > 1) {
      const best = starts.reduce((a, b) => (a.key.length <= b.key.length ? a : b));
      return { stock: best, how: 'prefix', confidence: 0.75 };
    }
  }

  // OCR damage ("HDFC Bamk") — best bigram match above a floor.
  let best: StockRef | null = null;
  let bestScore = 0;
  for (const s of index.list) {
    if (Math.abs(s.key.length - key.length) > Math.max(6, key.length)) continue;
    const score = similarity(key, s.key);
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  if (best && bestScore >= 0.72) return { stock: best, how: 'fuzzy', confidence: Math.min(0.9, bestScore) };
  return null;
}

/** Typeahead: symbol and name prefixes first, then word starts, then contains. */
export function searchStocks(index: StockIndex, query: string, limit = 8): StockRef[] {
  const q = query.trim();
  if (q.length < 1) return [];
  const ticker = cleanTicker(q);
  const key = nameKey(q);
  const words = q.toUpperCase().split(/\s+/).filter(Boolean);
  const scored: { s: StockRef; score: number }[] = [];
  for (const s of index.list) {
    let score = 0;
    const sym = s.symbol ?? '';
    const upperName = s.name.toUpperCase();
    if (sym === ticker) score = 100;
    else if (key && s.key === key) score = 95;
    else if (sym.startsWith(ticker)) score = 80 - Math.min(20, sym.length - ticker.length);
    else if (key && s.key.startsWith(key)) score = 75 - Math.min(20, s.key.length - key.length) / 2;
    else if (words.every((w) => upperName.split(/[\s.&-]+/).some((part) => part.startsWith(w)))) score = 55;
    else if (key.length >= 3 && s.key.includes(key)) score = 35;
    if (score > 0) {
      if (s.sector) score += 3; // prefer companies we can place in a sector
      scored.push({ s, score });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.s.name.localeCompare(b.s.name));
  return scored.slice(0, limit).map((x) => x.s);
}

/* ---------------- look-through ---------------- */

export interface ExposureFundInput {
  label: string;
  amount: number;
  /** null while loading / when the portfolio couldn't be fetched */
  holdings: Holding[] | null;
}

export interface ExposureStockInput {
  name: string;
  sector: string;
  amount: number;
}

export interface ExposureRow {
  name: string;
  sector: string;
  value: number;
  /** share of everything entered (funds + stocks), % */
  pct: number;
  /** share of the equity we could look through, % — what we compare to the market */
  eqPct: number;
  sources: string[];
}

export interface ExposureResult {
  total: number;
  /** ₹ that resolved to listed equity rows */
  mapped: number;
  unmappedFunds: number;
  stockRows: ExposureRow[];
  sectorRows: { sector: string; value: number; pct: number; eqPct: number }[];
  /** size mix of the looked-through equity (only when sizes were supplied) */
  capRows: { cap: string; value: number; eqPct: number }[];
}

export const FOREIGN = 'Abroad';

/** Fund holdings of overseas shares are labelled like "Alphabet Inc Forgn. Eq (GOOGL)". */
export function isForeignHolding(name: string): boolean {
  return /\bforgn\b|\bforeign\b|\(usa?\)|\bADR\b|\bGDR\b/i.test(name);
}

export const UNSPECIFIED = 'Unspecified';

export function cleanSector(sector: string | undefined | null): string {
  if (!sector || sector === 'Entities' || sector === 'Other') return UNSPECIFIED;
  return sector;
}

export function computeExposure(
  funds: ExposureFundInput[],
  stocks: ExposureStockInput[],
  /** size bucket for a company name; leave out to skip the size mix */
  capOf?: (name: string) => string | null,
): ExposureResult {
  const byStock = new Map<string, Omit<ExposureRow, 'pct' | 'eqPct'>>();
  const bySector = new Map<string, number>();
  let total = 0;
  let mapped = 0;
  let unmappedFunds = 0;

  const add = (name: string, sector: string, value: number, source: string) => {
    if (!Number.isFinite(value) || value <= 0) return;
    const key = nameKey(name) || name;
    const row = byStock.get(key) ?? { name, sector, value: 0, sources: [] };
    row.value += value;
    if (row.sector === UNSPECIFIED && sector !== UNSPECIFIED) row.sector = sector;
    if (!row.sources.includes(source)) row.sources.push(source);
    byStock.set(key, row);
    mapped += value;
  };

  for (const f of funds) {
    if (!(f.amount > 0)) continue;
    total += f.amount;
    const equity = (f.holdings ?? []).filter((h) => !h.nature || h.nature === 'EQUITY');
    if (equity.length < 3) {
      unmappedFunds += 1;
      continue;
    }
    for (const h of equity) add(h.name, cleanSector(h.sector), f.amount * (h.weight / 100), f.label);
  }
  for (const s of stocks) {
    if (!s.name.trim() || !(s.amount > 0)) continue;
    total += s.amount;
    add(s.name.trim(), cleanSector(s.sector), s.amount, 'Direct stock');
  }

  // Sector totals from the merged rows, so a stock's sector is decided once.
  for (const r of byStock.values()) bySector.set(r.sector, (bySector.get(r.sector) ?? 0) + r.value);

  const share = (v: number, of: number) => (of > 0 ? (v / of) * 100 : 0);
  const stockRows = [...byStock.values()]
    .map((r) => ({ ...r, pct: share(r.value, total), eqPct: share(r.value, mapped) }))
    .sort((a, b) => b.value - a.value);
  const sectorRows = [...bySector.entries()]
    .map(([sector, value]) => ({ sector, value, pct: share(value, total), eqPct: share(value, mapped) }))
    .sort((a, b) => b.value - a.value);
  const byCap = new Map<string, number>();
  if (capOf) {
    for (const r of stockRows) {
      const cap = isForeignHolding(r.name) ? FOREIGN : (capOf(r.name) ?? UNSPECIFIED);
      byCap.set(cap, (byCap.get(cap) ?? 0) + r.value);
    }
  }
  const capRows = [...byCap.entries()].map(([cap, value]) => ({ cap, value, eqPct: share(value, mapped) }));
  return { total, mapped, unmappedFunds, stockRows, sectorRows, capRows };
}

/* ---------------- concentration vs market ---------------- */

export type ConcentrationLevel = 'balanced' | 'watch' | 'high' | 'very-high';

export interface SectorVerdict {
  sector: string;
  /** your share of looked-through equity, % */
  pct: number;
  /** the market's (Nifty 500) share, % */
  marketPct: number;
  /** pct / marketPct */
  ratio: number;
  level: ConcentrationLevel;
}

/**
 * A sector is judged against how big it is in the market, not a flat line:
 * 35% in Financials (market ≈ 30%) is normal; 35% in Real Estate (≈ 1%) is a
 * big bet. Absolute caps still apply so no sector can quietly dominate.
 */
export function sectorLevel(pct: number, marketPct: number): ConcentrationLevel {
  const ratio = marketPct > 0 ? pct / marketPct : Infinity;
  if (pct >= 45 || (pct >= 15 && ratio >= 1.75)) return 'very-high';
  if (pct >= 35 || (pct >= 10 && ratio >= 1.35)) return 'high';
  if (pct >= 10 && ratio >= 1.15) return 'watch';
  return 'balanced';
}

export function stockLevel(pct: number): ConcentrationLevel {
  if (pct >= 20) return 'very-high';
  if (pct >= 10) return 'high';
  if (pct >= 7) return 'watch';
  return 'balanced';
}

export interface ExploreIdea {
  sector: string;
  pct: number;
  marketPct: number;
  /** percentage points short of the market */
  gap: number;
}

export interface ConcentrationReport {
  sectors: SectorVerdict[];
  /** worst-first sectors at watch level or above */
  flagged: SectorVerdict[];
  /** single companies at watch level or above (share of everything entered) */
  stockFlags: (ExposureRow & { level: ConcentrationLevel })[];
  /** sectors the portfolio is clearly light in, biggest gap first */
  explore: ExploreIdea[];
}

const LEVEL_RANK: Record<ConcentrationLevel, number> = { balanced: 0, watch: 1, high: 2, 'very-high': 3 };

export function assessConcentration(
  exposure: ExposureResult,
  marketWeights: Record<string, number>,
): ConcentrationReport {
  const mine = new Map(exposure.sectorRows.filter((r) => r.sector !== UNSPECIFIED).map((r) => [r.sector, r]));
  // Re-base onto sectors we can place, so "Unspecified" doesn't dilute the comparison.
  const placed = [...mine.values()].reduce((a, r) => a + r.value, 0);
  const sectorNames = new Set([...Object.keys(marketWeights), ...mine.keys()]);
  const sectors: SectorVerdict[] = [...sectorNames].map((sector) => {
    const pct = placed > 0 ? ((mine.get(sector)?.value ?? 0) / placed) * 100 : 0;
    const marketPct = marketWeights[sector] ?? 0;
    return {
      sector,
      pct,
      marketPct,
      ratio: marketPct > 0 ? pct / marketPct : pct > 0 ? Infinity : 0,
      level: sectorLevel(pct, marketPct),
    };
  });
  sectors.sort((a, b) => b.pct - a.pct || b.marketPct - a.marketPct);

  const flagged = sectors
    .filter((s) => s.level !== 'balanced')
    .sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level] || b.pct - b.marketPct - (a.pct - a.marketPct));

  const stockFlags = exposure.stockRows
    .map((r) => ({ ...r, level: stockLevel(r.pct) }))
    .filter((r) => r.level !== 'balanced');

  const explore =
    placed > 0
      ? sectors
          .filter((s) => s.marketPct >= 5 && s.pct < s.marketPct * 0.6)
          .map((s) => ({ sector: s.sector, pct: s.pct, marketPct: s.marketPct, gap: s.marketPct - s.pct }))
          .sort((a, b) => b.gap - a.gap)
          .slice(0, 3)
      : [];

  return { sectors, flagged, stockFlags, explore };
}

/* ---------------- funds that lean into a sector ---------------- */

/** Categories that are mostly debt/arbitrage — not a way to add sector equity. */
const NOT_FOR_SECTOR_TILT = new Set(['Arbitrage', 'Equity Savings', 'Conservative Hybrid', 'Balanced Advantage']);

export interface SectorFundIdea {
  code: number;
  name: string;
  category: string;
  /** % of the fund's portfolio in the sector */
  weight: number;
  /** % of the fund in the sector the user is already heavy in (when given) */
  heavyWeight?: number;
}

export function fundsLeaningInto(
  sector: string,
  bundle: BundledHoldingsFile,
  exclude: Set<number> = new Set(),
  limit = 3,
  /**
   * The user's most over-weight sector. Funds that hold more of it than the
   * market does are skipped: they'd add the new sector but deepen the old bet.
   */
  avoid?: { sector: string; marketPct: number },
): SectorFundIdea[] {
  const ideas: SectorFundIdea[] = [];
  for (const [code, f] of Object.entries(bundle.funds)) {
    if (NOT_FOR_SECTOR_TILT.has(f.category) || exclude.has(Number(code))) continue;
    let weight = 0;
    let heavy = 0;
    for (const h of f.holdings) {
      if (h.nature !== 'EQUITY') continue;
      if (h.sector === sector) weight += h.weight;
      if (avoid && h.sector === avoid.sector) heavy += h.weight;
    }
    if (avoid && heavy > avoid.marketPct) continue;
    if (weight > 0) {
      ideas.push({
        code: Number(code),
        name: f.name,
        category: f.category,
        weight,
        ...(avoid ? { heavyWeight: heavy } : {}),
      });
    }
  }
  return ideas.sort((a, b) => b.weight - a.weight).slice(0, limit);
}
