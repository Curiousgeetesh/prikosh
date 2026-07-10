#!/usr/bin/env node
/**
 * PriKosh data pipeline
 * ==================
 * Generates the static datasets the dashboard ships with:
 *
 *   src/data/leaders.json    top funds per category (ranked by 3y return),
 *                            from Kuvera's public API, joined to AMFI scheme
 *                            codes via ISIN using MFAPI's full list
 *   src/data/holdings.json   stock-level portfolios for the leading funds,
 *                            parsed from Groww's monthly disclosure pages
 *   src/data/categories.json the category menu the Leaders page renders
 *
 * Run:  npm run build:data          (full refresh, ~3-5 minutes)
 * Holdings change once a month (SEBI disclosure cycle) - refreshing around
 * the 10th of each month is plenty. See docs/DATA.md.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_DIR = path.join(ROOT, 'src/data');

const KUVERA_LIST = 'https://api.kuvera.in/mf/api/v4/fund_schemes/list.json';
const KUVERA_FUND = (code) => `https://api.kuvera.in/mf/api/v5/fund_schemes/${code}.json`;
const MFAPI_LIST = 'https://api.mfapi.in/mf';
const GROWW_SEARCH = (q) =>
  `https://groww.in/v1/api/search/v3/query/global/st_query?query=${encodeURIComponent(q)}`;
const GROWW_PAGE = (id) => `https://groww.in/mutual-funds/${id}`;

const UA = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) kosh-pipeline/1.0' };

/** Categories shown on the Leaders page: [kuvera top-level, kuvera subcategory, display name, group] */
const CATEGORIES = [
  ['Equity', 'Small Cap Fund', 'Small Cap', 'Equity'],
  ['Equity', 'Mid Cap Fund', 'Mid Cap', 'Equity'],
  ['Equity', 'Large Cap Fund', 'Large Cap', 'Equity'],
  ['Equity', 'Large & Mid Cap fund', 'Large & Mid Cap', 'Equity'],
  ['Equity', 'Flexi Cap Fund', 'Flexi Cap', 'Equity'],
  ['Equity', 'Multi Cap Fund', 'Multi Cap', 'Equity'],
  ['Equity', 'Focused Fund', 'Focused', 'Equity'],
  ['Equity', 'Value Fund', 'Value', 'Equity'],
  ['Equity', 'Contra Fund', 'Contra', 'Equity'],
  ['Equity', 'Dividend Yield Fund', 'Dividend Yield', 'Equity'],
  ['Equity', 'ELSS', 'ELSS (Tax Saver)', 'Equity'],
  ['Hybrid', 'Aggressive Hybrid Fund', 'Aggressive Hybrid', 'Hybrid'],
  ['Hybrid', 'Dynamic Asset Allocation or Balanced Advantage', 'Balanced Advantage', 'Hybrid'],
  ['Hybrid', 'Multi Asset Allocation', 'Multi Asset', 'Hybrid'],
  ['Hybrid', 'Equity Savings', 'Equity Savings', 'Hybrid'],
  ['Hybrid', 'Arbitrage Fund', 'Arbitrage', 'Hybrid'],
  ['Hybrid', 'Conservative Hybrid Fund', 'Conservative Hybrid', 'Hybrid'],
  ['Debt', 'Liquid Fund', 'Liquid', 'Debt'],
  ['Debt', 'Corporate Bond Fund', 'Corporate Bond', 'Debt'],
  ['Debt', 'Short Duration Fund', 'Short Duration', 'Debt'],
  ['Debt', 'Gilt Fund', 'Gilt', 'Debt'],
];

const HOLDINGS_PER_CATEGORY = 10; // leaders whose portfolios we bundle
const LEADERS_KEPT = 10; // funds kept per category in leaders.json

/* ---------------- small utils ---------------- */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJSON(url, { tries = 3, headers = UA } = {}) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) return null;
      return await res.json();
    } catch (e) {
      if (i === tries - 1) {
        console.warn(`  ✗ ${url} - ${e.message}`);
        return null;
      }
      await sleep(800 * (i + 1));
    }
  }
  return null;
}

async function fetchText(url, { tries = 3 } = {}) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30_000) });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) return null;
      return await res.text();
    } catch (e) {
      if (i === tries - 1) {
        console.warn(`  ✗ ${url} - ${e.message}`);
        return null;
      }
      await sleep(800 * (i + 1));
    }
  }
  return null;
}

/** Run tasks with bounded concurrency. */
async function pool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function lane() {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return results;
}

const num = (v) => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) ? n : null;
};

/* ---------------- stage 1: fund universe ---------------- */

async function loadUniverse() {
  console.log('▸ Kuvera fund list…');
  const list = await fetchJSON(KUVERA_LIST);
  if (!list) throw new Error('Could not fetch Kuvera fund list');

  console.log('▸ MFAPI full scheme list (for ISIN → scheme code join)…');
  const mfapi = await fetchJSON(MFAPI_LIST);
  if (!mfapi) throw new Error('Could not fetch MFAPI scheme list');
  const isinToCode = new Map();
  for (const s of mfapi) {
    if (s.isinGrowth) isinToCode.set(s.isinGrowth.trim(), s.schemeCode);
  }
  console.log(`  ${isinToCode.size} ISIN mappings`);
  return { list, isinToCode };
}

/* ---------------- stage 2: rank categories ---------------- */

function collectCategoryCodes(list, top, sub) {
  const byAmc = list?.[top]?.[sub];
  if (!byAmc) return [];
  const codes = [];
  for (const funds of Object.values(byAmc)) {
    for (const f of funds) {
      if (typeof f.c === 'string' && f.c.endsWith('-GR')) codes.push(f.c);
    }
  }
  return [...new Set(codes)];
}

async function rankCategory(top, sub, display, list, isinToCode) {
  const codes = collectCategoryCodes(list, top, sub);
  if (codes.length === 0) {
    console.warn(`  ⚠ no funds found for ${top} / ${sub}`);
    return null;
  }
  const details = await pool(codes, 10, async (code) => {
    const arr = await fetchJSON(KUVERA_FUND(code));
    return Array.isArray(arr) ? arr[0] : null;
  });

  const funds = details
    .filter(Boolean)
    .filter((k) => k.direct === 'Y') // -GR in the code already means Growth option
    .map((k) => ({
      name: k.name,
      kuveraCode: k.code,
      isin: k.ISIN ?? null,
      schemeCode: k.ISIN ? (isinToCode.get(k.ISIN) ?? null) : null,
      fundHouse: k.fund_name ?? null, // Kuvera's fund_name is the AMC display name
      launched: k.start_date ?? null,
      expenseRatio: num(k.expense_ratio),
      aumCr: num(k.aum) !== null ? num(k.aum) / 10 : null, // Kuvera aum is ₹ million

      volatility: num(k.volatility),
      fundRating: num(k.fund_rating),
      riskLevel: k.crisil_rating ?? null,
      managers: typeof k.fund_manager === 'string' ? k.fund_manager.split(';').map((s) => s.trim()) : [],
      returns: {
        y1: num(k.returns?.year_1),
        y3: num(k.returns?.year_3),
        y5: num(k.returns?.year_5),
        inception: num(k.returns?.inception),
      },
    }))
    // rank by 3y, falling back to 1y then inception for young categories
    .sort((a, b) => {
      const ka = a.returns.y3 ?? a.returns.y1 ?? a.returns.inception ?? -Infinity;
      const kb = b.returns.y3 ?? b.returns.y1 ?? b.returns.inception ?? -Infinity;
      return kb - ka;
    });

  console.log(`  ${display}: ${funds.length} direct-growth funds ranked`);
  return { display, group: top, sub, universe: funds.length, funds: funds.slice(0, LEADERS_KEPT) };
}

/* ---------------- stage 3: holdings from Groww ---------------- */

function cleanForSearch(name) {
  return name
    .replace(/direct/gi, '')
    .replace(/growth/gi, '')
    .replace(/plan/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function deepFindSchemes(obj, out = []) {
  if (!obj || typeof obj !== 'object') return out;
  if (Array.isArray(obj)) {
    for (const v of obj) deepFindSchemes(v, out);
    return out;
  }
  if (obj.entity_type === 'Scheme' && obj.search_id) out.push(obj);
  for (const v of Object.values(obj)) deepFindSchemes(v, out);
  return out;
}

async function fetchGrowwHoldings(fund) {
  const search = await fetchJSON(GROWW_SEARCH(cleanForSearch(fund.name)));
  const schemes = deepFindSchemes(search);
  if (schemes.length === 0) return null;

  const match =
    schemes.find((s) => String(s.scheme_code) === String(fund.schemeCode)) ??
    schemes.find((s) => /direct/i.test(s.search_id ?? '') || /direct/i.test(s.title ?? '')) ??
    schemes[0];

  const html = await fetchText(GROWW_PAGE(match.search_id));
  if (!html) return null;
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json"[^>]*>(.*?)<\/script>/s);
  if (!m) return null;

  let data;
  try {
    data = JSON.parse(m[1]);
  } catch {
    return null;
  }
  const mf = data?.props?.pageProps?.mfServerSideData;
  const rows = mf?.holdings;
  if (!Array.isArray(rows) || rows.length === 0) return null;

  const holdings = rows
    .map((h) => ({
      name: h.company_name,
      weight: num(h.corpus_per),
      sector: h.sector_name ?? null,
      id: h.stock_search_id ?? null,
      nature: h.nature_name ?? null,
    }))
    .filter((h) => h.name && h.weight !== null && h.weight > 0);
  if (holdings.length < 3) return null;

  return {
    schemeCode: fund.schemeCode,
    name: fund.name,
    amc: fund.fundHouse ?? '',
    portfolioDate: rows[0]?.portfolio_date ?? null,
    holdings,
  };
}

/* ---------------- main ---------------- */

async function main() {
  const startedAt = new Date().toISOString();
  const { list, isinToCode } = await loadUniverse();

  console.log('▸ Ranking categories via Kuvera…');
  const categories = [];
  for (const [top, sub, display] of CATEGORIES) {
    const ranked = await rankCategory(top, sub, display, list, isinToCode);
    if (ranked) categories.push(ranked);
  }

  console.log('▸ Fetching holdings from Groww for category leaders…');
  const wanted = new Map();
  for (const cat of categories) {
    if (cat.group === 'Debt') continue; // stock-overlap is an equity/hybrid question
    for (const f of cat.funds.slice(0, HOLDINGS_PER_CATEGORY)) {
      if (f.schemeCode && !wanted.has(f.schemeCode)) wanted.set(f.schemeCode, f);
    }
  }
  console.log(`  ${wanted.size} funds to fetch`);

  const fetched = await pool([...wanted.values()], 4, async (fund) => {
    const h = await fetchGrowwHoldings(fund);
    await sleep(300); // be polite - this is a scrape-adjacent source
    return h;
  });

  const holdingFunds = {};
  let equityRows = 0;
  for (const h of fetched.filter(Boolean)) {
    const cat = categories.find((c) => c.funds.some((f) => f.schemeCode === h.schemeCode));
    holdingFunds[String(h.schemeCode)] = {
      name: h.name,
      amc: h.amc,
      category: cat?.display ?? '',
      portfolioDate: h.portfolioDate,
      holdings: h.holdings, // keep `nature` - the overlap analyzer needs to exclude cash/repo rows
    };
    equityRows += h.holdings.length;
  }
  console.log(`  holdings captured for ${Object.keys(holdingFunds).length} funds (${equityRows} rows)`);

  const holdingsMeta = {
    generatedAt: startedAt,
    source: 'Groww monthly portfolio disclosures',
    count: Object.keys(holdingFunds).length,
  };

  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(
    path.join(OUT_DIR, 'leaders.json'),
    JSON.stringify({ generatedAt: startedAt, source: 'Kuvera public API + MFAPI', categories }, null, 1),
  );
  await writeFile(
    path.join(OUT_DIR, 'holdings.json'),
    JSON.stringify(
      { ...holdingsMeta, funds: holdingFunds },
      null,
      1,
    ),
  );
  await writeFile(
    path.join(OUT_DIR, 'holdings-meta.json'),
    JSON.stringify(holdingsMeta, null, 2),
  );
  await writeFile(
    path.join(OUT_DIR, 'categories.json'),
    JSON.stringify(
      {
        generatedAt: startedAt,
        categories: categories.map((c) => ({ display: c.display, group: c.group, universe: c.universe })),
      },
      null,
      2,
    ),
  );

  console.log('✓ Wrote src/data/{leaders,holdings,holdings-meta,categories}.json');
}

main().catch((e) => {
  console.error('Pipeline failed:', e);
  process.exit(1);
});
