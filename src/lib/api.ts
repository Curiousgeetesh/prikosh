/**
 * Data sources (verified July 2026 - see docs/DATA.md):
 *
 * - api.mfapi.in       NAV history + search. Called directly; when the browser
 *                      read fails (MFAPI dropped CORS, 2026-12) it goes through
 *                      our own relay, netlify/functions/mfapi.mjs, then the
 *                      public CORS proxies.
 * - mf.captnemo.in     Kuvera metadata proxy, keyed by ISIN (expense ratio,
 *                      AUM, manager, rating). Open CORS; treated as optional -
 *                      the dashboard degrades gracefully without it.
 * - Holdings           Bundled at build time by scripts/pipeline (Groww
 *                      disclosures have no CORS). Live fallback for uncovered
 *                      funds goes through a public CORS proxy to mfdata.in.
 */

import type { Holding, NavPoint } from './analytics';

const MFAPI = 'https://api.mfapi.in';
const KUVERA = 'https://api.kuvera.in/mf/api';

/* ---------------- types ---------------- */

export interface SearchResult {
  schemeCode: number;
  schemeName: string;
}

export interface FundMeta {
  schemeCode: number;
  schemeName: string;
  fundHouse: string;
  schemeType: string;
  schemeCategory: string;
  isinGrowth: string | null;
}

export interface FundNavData {
  meta: FundMeta;
  /** ascending by date */
  series: NavPoint[];
  latest: NavPoint;
  previous: NavPoint | null;
  launched: Date;
}

export interface FundSnapshot {
  meta: FundMeta;
  latest: NavPoint;
  previous: NavPoint | null;
}

export interface KuveraMeta {
  expenseRatio: number | null;
  expenseRatioDate: string | null;
  aumCr: number | null;
  fundManagers: string[];
  fundRating: number | null;
  riskLevel: string | null;
  volatility: number | null;
  category: string | null;
  investmentObjective: string | null;
  sipMin: number | null;
  lumpMin: number | null;
  portfolioTurnover: number | null;
  maturityType: string | null;
  /** AMC's official scheme-document page (SID/KIM) */
  schemeDocsUrl: string | null;
  returns: { year1: number | null; year3: number | null; year5: number | null; inception: number | null };
}

/** Factsheet fields captured from AMC monthly disclosures (via the pipeline). */
export interface Factsheet {
  benchmark: string | null;
  exitLoad: string | null;
  launchDate: string | null;
  minInvestment: number | null;
  minSip: number | null;
  registrar: string | null;
  schemeDocUrl: string | null;
  categoryAvg: { y1: number | null; y3: number | null; y5: number | null } | null;
}

let factsheetsPromise: Promise<Record<string, Factsheet> | null> | null = null;

export async function getFactsheet(schemeCode: number): Promise<Factsheet | null> {
  factsheetsPromise ??= import('../data/factsheets.json')
    .then((m) => (m.default as { funds: Record<string, Factsheet> }).funds)
    .catch(() => null);
  const all = await factsheetsPromise;
  return all?.[String(schemeCode)] ?? null;
}

async function getJSON<T>(url: string, timeoutMs = 20_000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`${res.status} from ${new URL(url).hostname}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch through public CORS proxies, for the couple of sources that lack
 * CORS headers (same resilience pattern the ecosystem uses). Order:
 * cheapest first, and callers treat total failure as "data unavailable".
 */
const CORS_PROXIES = [
  (u: string) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
  (u: string) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`,
];

/* ---------------- MFAPI ---------------- */

const onLocalhost =
  typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname);
// Vite has no functions, so local runs borrow the deployed relay.
const MFAPI_RELAY = `${onLocalhost ? 'https://prikosh.netlify.app' : ''}/.netlify/functions/mfapi`;
// Once a direct read fails in this tab, skip straight to the relay.
let mfapiDirectBroken = false;

/**
 * Read MFAPI: direct → own relay → public proxies. Outside a browser
 * (tests, scripts) there is no CORS, so only the direct read is tried.
 */
async function getMfapi<T>(path: string, relayQuery: string): Promise<T> {
  if (typeof window === 'undefined') return getJSON<T>(`${MFAPI}${path}`);
  let firstError: unknown = null;
  if (!mfapiDirectBroken) {
    try {
      return await getJSON<T>(`${MFAPI}${path}`);
    } catch (e) {
      firstError = e;
      mfapiDirectBroken = true;
    }
  }
  const fallbacks = [`${MFAPI_RELAY}?${relayQuery}`, ...CORS_PROXIES.map((wrap) => wrap(`${MFAPI}${path}`))];
  for (const url of fallbacks) {
    try {
      return await getJSON<T>(url);
    } catch (e) {
      firstError ??= e;
    }
  }
  throw firstError;
}

export async function searchFunds(query: string): Promise<SearchResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  return getMfapi<SearchResult[]>(`/mf/search?q=${encodeURIComponent(q)}`, `q=${encodeURIComponent(q)}`);
}

const getScheme = (schemeCode: number | string) =>
  getMfapi<MfapiScheme>(`/mf/${schemeCode}`, `code=${encodeURIComponent(String(schemeCode))}`);

interface MfapiScheme {
  meta: {
    fund_house: string;
    scheme_type: string;
    scheme_category: string;
    scheme_code: number;
    scheme_name: string;
    isin_growth: string | null;
  };
  data: { date: string; nav: string }[];
  status: string;
}

/** mfapi dates are DD-MM-YYYY, newest first, nav as string. */
function parseMfapiDate(s: string): Date {
  const [d, m, y] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export async function getFund(schemeCode: number | string): Promise<FundNavData> {
  const raw = await getScheme(schemeCode);
  if (raw.status !== 'SUCCESS' || !raw.data?.length) {
    throw new Error('This fund has no NAV history available.');
  }
  const series: NavPoint[] = [];
  for (let i = raw.data.length - 1; i >= 0; i--) {
    const nav = parseFloat(raw.data[i].nav);
    if (Number.isFinite(nav) && nav > 0) {
      series.push({ date: parseMfapiDate(raw.data[i].date), nav });
    }
  }
  if (series.length < 2) throw new Error('This fund has too little NAV history to analyse.');
  return {
    meta: {
      schemeCode: raw.meta.scheme_code,
      schemeName: raw.meta.scheme_name,
      fundHouse: raw.meta.fund_house,
      schemeType: raw.meta.scheme_type,
      schemeCategory: raw.meta.scheme_category,
      isinGrowth: raw.meta.isin_growth,
    },
    series,
    latest: series[series.length - 1],
    previous: series.length > 1 ? series[series.length - 2] : null,
    launched: series[0].date,
  };
}

/** Latest/previous NAV only. Keeps ticker-style widgets from parsing years of history. */
export async function getFundSnapshot(schemeCode: number | string): Promise<FundSnapshot> {
  const raw = await getScheme(schemeCode);
  if (raw.status !== 'SUCCESS' || !raw.data?.length) {
    throw new Error('This fund has no NAV history available.');
  }
  const points: NavPoint[] = [];
  for (let i = 0; i < raw.data.length && points.length < 2; i++) {
    const nav = parseFloat(raw.data[i].nav);
    if (Number.isFinite(nav) && nav > 0) {
      points.push({ date: parseMfapiDate(raw.data[i].date), nav });
    }
  }
  if (points.length < 1) throw new Error('This fund has too little NAV history to analyse.');
  return {
    meta: {
      schemeCode: raw.meta.scheme_code,
      schemeName: raw.meta.scheme_name,
      fundHouse: raw.meta.fund_house,
      schemeType: raw.meta.scheme_type,
      schemeCategory: raw.meta.scheme_category,
      isinGrowth: raw.meta.isin_growth,
    },
    latest: points[0],
    previous: points[1] ?? null,
  };
}

/* ---------------- Kuvera metadata (direct, CORS-open) ----------------
 *
 * Kuvera has no lookup by AMFI code or ISIN, but its full fund list is one
 * CORS-open request. We match the AMFI scheme name to a Kuvera code by
 * normalised name tokens (validated across the universe: 1,700+ growth
 * plans, ~4 collisions), then fetch the fund's detail directly.
 */

const NAME_STOPWORDS = new Set(['fund', 'plan', 'option', 'scheme', 'the', 'of']);

function normalizeSchemeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !NAME_STOPWORDS.has(t))
    .sort()
    .join(' ');
}

type KuveraListLeaf = { c: string; n: string };
let kuveraIndexPromise: Promise<Map<string, string>> | null = null;

function getKuveraNameIndex(): Promise<Map<string, string>> {
  kuveraIndexPromise ??= (async () => {
    // baked at build time - a 96KB CDN fetch instead of Kuvera's 700KB list
    try {
      const mod = await import('../data/kuvera-map.json');
      const baked = mod.default as unknown as { map: Record<string, string> };
      if (baked.map && Object.keys(baked.map).length > 500) {
        return new Map(Object.entries(baked.map));
      }
    } catch {
      /* fall through to the live list */
    }
    const list = await getJSON<Record<string, Record<string, Record<string, KuveraListLeaf[]>>>>(
      `${KUVERA}/v4/fund_schemes/list.json`,
      30_000,
    );
    const map = new Map<string, string>();
    for (const group of Object.values(list)) {
      for (const sub of Object.values(group)) {
        for (const funds of Object.values(sub)) {
          for (const f of funds) {
            if (typeof f.c === 'string' && f.c.endsWith('-GR')) {
              map.set(normalizeSchemeName(f.n), f.c);
            }
          }
        }
      }
    }
    return map;
  })();
  // let a failed fetch retry next time instead of caching the rejection
  kuveraIndexPromise.catch(() => {
    kuveraIndexPromise = null;
  });
  return kuveraIndexPromise;
}

export async function getKuveraMeta(schemeName: string): Promise<KuveraMeta | null> {
  try {
    const index = await getKuveraNameIndex();
    const code = index.get(normalizeSchemeName(schemeName));
    if (!code) return null;
    const arr = await getJSON<Record<string, unknown>[]>(
      `${KUVERA}/v5/fund_schemes/${code}.json`,
      15_000,
    );
    const k = Array.isArray(arr) ? arr[0] : (arr as unknown as Record<string, unknown>);
    if (!k) return null;
    const num = (v: unknown): number | null => {
      const n = typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : NaN;
      return Number.isFinite(n) ? n : null;
    };
    const returns = (k.returns ?? {}) as Record<string, unknown>;
    const aumRaw = num(k.aum);
    const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
    return {
      expenseRatio: num(k.expense_ratio),
      expenseRatioDate: str(k.expense_ratio_date),
      sipMin: num(k.sip_min),
      lumpMin: num(k.lump_min),
      portfolioTurnover: num(k.portfolio_turnover),
      maturityType: str(k.maturity_type),
      schemeDocsUrl: str(k.detail_info),
      aumCr: aumRaw !== null ? aumRaw / 10 : null, // Kuvera reports ₹ million
      fundManagers:
        typeof k.fund_manager === 'string'
          ? k.fund_manager.split(';').map((s) => s.trim()).filter(Boolean)
          : [],
      fundRating: num(k.fund_rating),
      riskLevel: typeof k.crisil_rating === 'string' ? k.crisil_rating : null,
      volatility: num(k.volatility),
      category: typeof k.fund_category === 'string' ? k.fund_category : null,
      investmentObjective:
        typeof k.investment_objective === 'string' ? k.investment_objective : null,
      returns: {
        year1: num(returns.year_1),
        year3: num(returns.year_3),
        year5: num(returns.year_5),
        inception: num(returns.inception),
      },
    };
  } catch {
    return null; // metadata is a nice-to-have, never block the page on it
  }
}

/* ---------------- Holdings ---------------- */

export interface BundledHoldingsFile {
  generatedAt: string;
  source: string;
  funds: Record<
    string,
    {
      name: string;
      amc: string;
      category: string;
      portfolioDate: string | null;
      holdings: {
        name: string;
        weight: number;
        sector: string | null;
        id: string | null;
        nature: string | null;
      }[];
    }
  >;
}

let bundledHoldings: BundledHoldingsFile | null | undefined;

export interface BundledHoldingsMeta {
  generatedAt: string;
  source: string;
  count: number;
}

let bundledHoldingsMeta: Promise<BundledHoldingsMeta | null> | null = null;

/** Tiny companion file, so pages can show coverage/date without loading portfolios. */
export function getBundledHoldingsMeta(): Promise<BundledHoldingsMeta | null> {
  bundledHoldingsMeta ??= import('../data/holdings-meta.json')
    .then((m) => m.default as BundledHoldingsMeta)
    .catch(() => null);
  return bundledHoldingsMeta;
}

/** Holdings snapshot bundled by the data pipeline (scripts/pipeline). */
export async function getBundledHoldings(): Promise<BundledHoldingsFile | null> {
  if (bundledHoldings !== undefined) return bundledHoldings;
  try {
    const mod = await import('../data/holdings.json');
    bundledHoldings = mod.default as unknown as BundledHoldingsFile;
  } catch {
    bundledHoldings = null;
  }
  return bundledHoldings;
}

async function directTwinEntry(schemeCode: number, bundle: BundledHoldingsFile) {
  const { loadSchemeIndex } = await import('./searchIndex');
  const { findDirectTwin } = await import('./portfolio');
  const schemes = await loadSchemeIndex();
  const name = schemes.find((s) => s.schemeCode === schemeCode)?.schemeName;
  if (!name || !/\bregular\b/i.test(name)) return undefined;
  const twin = findDirectTwin(name, schemes);
  return twin ? bundle.funds[String(twin.schemeCode)] : undefined;
}

export async function getHoldings(
  schemeCode: number,
): Promise<{ holdings: Holding[]; asOf: string | null; source: 'bundled' | 'live' } | null> {
  const bundle = await getBundledHoldings();
  // A regular plan owns exactly what its direct plan owns (only the fee
  // differs), so an unbundled regular plan borrows its direct twin's portfolio.
  const entry = bundle?.funds[String(schemeCode)] ?? (bundle ? await directTwinEntry(schemeCode, bundle) : undefined);
  if (entry) {
    return {
      holdings: entry.holdings.map((h) => ({
        name: h.name,
        weight: h.weight,
        sector: h.sector ?? undefined,
        isin: h.id ?? undefined,
        nature: h.nature ?? undefined,
      })),
      asOf: entry.portfolioDate,
      source: 'bundled',
    };
  }
  return getLiveHoldings(schemeCode);
}

/** Last-resort live path through a public CORS proxy to mfdata.in. */
async function getLiveHoldings(
  schemeCode: number,
): Promise<{ holdings: Holding[]; asOf: string | null; source: 'live' } | null> {
  // 1. our own relay to the fund's Groww page (netlify/functions/fund-holdings)
  try {
    const { loadSchemeIndex } = await import('./searchIndex');
    const name = (await loadSchemeIndex()).find((x) => x.schemeCode === schemeCode)?.schemeName;
    if (name) {
      const base = onLocalhost ? 'https://prikosh.netlify.app' : '';
      const raw = await getJSON<{ asOf: string | null; holdings: Holding[] }>(
        `${base}/.netlify/functions/fund-holdings?code=${schemeCode}&name=${encodeURIComponent(name)}`,
        20_000,
      );
      if (raw.holdings?.length > 3) {
        return {
          holdings: raw.holdings.map((h) => ({ ...h, sector: h.sector ?? undefined, nature: h.nature ?? undefined })),
          asOf: raw.asOf,
          source: 'live',
        };
      }
    }
  } catch {
    // fall through to the public sources
  }
  // 2. mfdata.in, direct then through public CORS proxies
  const target = `https://mfdata.in/api/v1/schemes/${schemeCode}/holdings`;
  const proxies = [(u: string) => u, ...CORS_PROXIES];
  for (const wrap of proxies) {
    try {
      const raw = await getJSON<unknown>(wrap(target), 15_000);
      const rows: unknown[] = Array.isArray(raw)
        ? raw
        : Array.isArray((raw as Record<string, unknown>)?.holdings)
          ? ((raw as Record<string, unknown>).holdings as unknown[])
          : Array.isArray((raw as Record<string, unknown>)?.data)
            ? ((raw as Record<string, unknown>).data as unknown[])
            : [];
      const holdings: Holding[] = [];
      for (const r of rows) {
        const row = r as Record<string, unknown>;
        const name = (row.name ?? row.company_name ?? row.stock_name ?? row.security) as
          | string
          | undefined;
        const weight = Number(row.weight ?? row.corpus_per ?? row.percentage ?? row.weight_pct);
        if (!name || !Number.isFinite(weight) || weight <= 0) continue;
        holdings.push({
          name,
          weight,
          sector: (row.sector ?? row.sector_name ?? undefined) as string | undefined,
          isin: (row.isin ?? undefined) as string | undefined,
        });
      }
      if (holdings.length > 3) return { holdings, asOf: null, source: 'live' };
    } catch {
      // try next proxy
    }
  }
  return null;
}
