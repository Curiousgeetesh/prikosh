#!/usr/bin/env node
/**
 * Stock master + market sector weights — fourth pipeline stage.
 *
 * Powers "My exposure map" on the Overlap page: lets a user's direct stocks
 * (typed, CSV-imported or read off a screenshot) be matched to a company and a
 * sector in the SAME 10-sector taxonomy the fund portfolios use, and gives the
 * whole-market sector mix to compare against.
 *
 *   src/data/stocks.json
 *     sectors   the 10 Groww sector names (index = sector id below)
 *     market    Nifty 500 sector weights, from a Nifty 500 index fund's
 *               disclosed portfolio (same "index fund as benchmark" call as
 *               src/lib/benchmarks.ts)
 *     stocks    [symbol|null, name, isin|null, sectorId|-1, capId|-1]
 *               capId: 0 large (Nifty 100), 1 mid (Midcap 150),
 *               2 small (Smallcap 250), 3 other listed; -1 unknown
 *     aliases   brand / old names → symbol (Paytm → PAYTM, Zomato → ETERNAL)
 *
 * Sector precedence: the sector Groww gives the stock inside fund portfolios
 * (so direct and fund exposure always land in the same bucket), else NSE's
 * index "Industry" mapped to that taxonomy, else -1 (user picks).
 *
 * Inputs: src/data/holdings.json (run build:data first), NSE EQUITY_L.csv,
 * niftyindices.com constituent CSVs, one Groww fund page.
 *
 * Run: npm run build:data:stocks   (seconds; part of the monthly refresh)
 */

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'src/data/stocks.json');

const BROWSER_UA = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36',
};
const EQUITY_L = 'https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv';
// size buckets, as SEBI defines them: top 100 large, next 150 mid, next 250 small
export const CAPS = ['Large', 'Mid', 'Small', 'Other'];
const CAP_LISTS = [
  'https://niftyindices.com/IndexConstituent/ind_nifty100list.csv',
  'https://niftyindices.com/IndexConstituent/ind_niftymidcap150list.csv',
  'https://niftyindices.com/IndexConstituent/ind_niftysmallcap250list.csv',
];
const INDEX_LISTS = [
  'https://niftyindices.com/IndexConstituent/ind_niftytotalmarket_list.csv',
  'https://niftyindices.com/IndexConstituent/ind_niftymicrocap250_list.csv',
];
const GROWW_SEARCH = (q) =>
  `https://groww.in/v1/api/search/v3/query/global/st_query?query=${encodeURIComponent(q)}`;
const GROWW_PAGE = (id) => `https://groww.in/mutual-funds/${id}`;

export const SECTORS = [
  'Financial',
  'Technology',
  'Industrials',
  'Consumer Discretionary',
  'Energy & Utilities',
  'Materials',
  'Healthcare',
  'Consumer Staples',
  'Real Estate',
  'Diversified',
];

// NSE index "Industry" → Groww sector. Derived by majority vote over the ~570
// stocks that appear in both sources (Nov 2026); every row below won ≥ 70%.
const NSE_INDUSTRY = {
  'Financial Services': 'Financial',
  'Information Technology': 'Technology',
  Telecommunication: 'Technology',
  'Media Entertainment & Publication': 'Consumer Discretionary',
  'Capital Goods': 'Industrials',
  Construction: 'Industrials',
  Services: 'Industrials',
  'Automobile and Auto Components': 'Consumer Discretionary',
  'Consumer Durables': 'Consumer Discretionary',
  'Consumer Services': 'Consumer Discretionary',
  Textiles: 'Consumer Discretionary',
  Power: 'Energy & Utilities',
  Utilities: 'Energy & Utilities',
  'Oil Gas & Consumable Fuels': 'Energy & Utilities',
  Chemicals: 'Materials',
  'Construction Materials': 'Materials',
  'Metals & Mining': 'Materials',
  'Forest Materials': 'Materials',
  Healthcare: 'Healthcare',
  'Fast Moving Consumer Goods': 'Consumer Staples',
  Realty: 'Real Estate',
  Diversified: 'Diversified',
};

// Names people type or see in apps that aren't the listed company name.
const ALIASES = {
  PAYTM: 'PAYTM',
  'ONE 97': 'PAYTM',
  ZOMATO: 'ETERNAL',
  NYKAA: 'NYKAA',
  IRFC: 'IRFC',
  IREDA: 'IREDA',
  HAL: 'HAL',
  BEL: 'BEL',
  LIC: 'LICI',
  'POLICY BAZAAR': 'POLICYBZR',
  POLICYBAZAAR: 'POLICYBZR',
  'L&T': 'LT',
  'M&M': 'M&M',
  SBI: 'SBIN',
  'AIRTEL': 'BHARTIARTL',
  'JIO FINANCE': 'JIOFIN',
};

/** Same key as nameKey() in src/lib/analytics.ts — keep in sync. */
export function nameKey(name) {
  return name
    .toUpperCase()
    .replace(/&/g, ' AND ')
    .replace(/\b(LTD|LIMITED|CO|CORP|CORPORATION|INC|THE)\b\.?/g, '')
    .replace(/[^A-Z0-9]/g, '');
}

/** "ETERNAL LIMITED" → "Eternal Limited"; mixed-case names are left alone. */
function tidyName(name) {
  if (name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function parseCSV(text) {
  // NSE files are simple: no quoted commas in the columns we read.
  const [head, ...rows] = text.trim().split(/\r?\n/);
  const cols = head.split(',').map((c) => c.trim());
  return rows.map((line) => {
    const cells = line.split(',');
    return Object.fromEntries(cols.map((c, i) => [c, (cells[i] ?? '').trim()]));
  });
}

async function fetchText(url, headers = BROWSER_UA) {
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
      if (res.ok) return await res.text();
      throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      if (i === 2) throw new Error(`${url}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
  }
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

/** Nifty 500 sector mix from a plain (not momentum/value/equal-weight) index fund. */
async function marketWeights() {
  const search = JSON.parse(await fetchText(GROWW_SEARCH('Nifty 500 Index Fund')));
  const plain = deepFindSchemes(search).filter(
    (s) =>
      /nifty-500-index-fund-direct-growth$/.test(s.search_id) &&
      !/momentum|value|equal|quality|alpha|low-vol/.test(s.search_id),
  );
  for (const scheme of plain) {
    try {
      const html = await fetchText(GROWW_PAGE(scheme.search_id));
      const m = html.match(/<script id="__NEXT_DATA__" type="application\/json"[^>]*>(.*?)<\/script>/s);
      const rows = JSON.parse(m[1])?.props?.pageProps?.mfServerSideData?.holdings ?? [];
      const sums = {};
      let total = 0;
      for (const r of rows) {
        if (r.nature_name !== 'EQUITY' || !SECTORS.includes(r.sector_name)) continue;
        sums[r.sector_name] = (sums[r.sector_name] ?? 0) + Number(r.corpus_per);
        total += Number(r.corpus_per);
      }
      if (rows.length < 400 || total < 90) continue; // partial page — try next fund
      const weights = Object.fromEntries(
        SECTORS.map((s) => [s, Math.round(((sums[s] ?? 0) / total) * 1000) / 10]),
      );
      return {
        index: 'Nifty 500',
        proxy: scheme.title ?? scheme.search_id,
        asOf: rows[0]?.portfolio_date ?? null,
        weights,
        // equity rows kept so the market's size mix can be worked out once caps are known
        rows: rows
          .filter((r) => r.nature_name === 'EQUITY')
          .map((r) => ({ name: r.company_name ?? r.instrument_name ?? '', w: Number(r.corpus_per) || 0 })),
      };
    } catch (e) {
      console.warn(`  ✗ ${scheme.search_id}: ${e.message}`);
    }
  }
  throw new Error('No Nifty 500 index fund portfolio could be read');
}

async function main() {
  const holdings = JSON.parse(await readFile(path.join(ROOT, 'src/data/holdings.json'), 'utf8'));

  // 1. Groww sectors, as the fund portfolios tag them (majority per stock).
  const growwVotes = new Map(); // key → {sector: count}
  const growwName = new Map();
  for (const f of Object.values(holdings.funds)) {
    for (const h of f.holdings) {
      if (h.nature !== 'EQUITY' || !SECTORS.includes(h.sector)) continue;
      const k = nameKey(h.name);
      const v = growwVotes.get(k) ?? {};
      v[h.sector] = (v[h.sector] ?? 0) + 1;
      growwVotes.set(k, v);
      if (!growwName.has(k)) growwName.set(k, h.name);
    }
  }
  const growwSector = new Map(
    [...growwVotes].map(([k, v]) => [k, Object.entries(v).sort((a, b) => b[1] - a[1])[0][0]]),
  );

  // 2. NSE index industries (≈1,000 stocks: total market + microcap 250).
  const nseIndustry = new Map(); // symbol → sector
  for (const url of INDEX_LISTS) {
    for (const r of parseCSV(await fetchText(url))) {
      const sector = NSE_INDUSTRY[r.Industry];
      if (r.Symbol && sector && !nseIndustry.has(r.Symbol)) nseIndustry.set(r.Symbol, sector);
    }
  }

  // 2b. Size buckets. A failed download keeps sizes unknown rather than wrong.
  const capBySymbol = new Map();
  for (const [i, url] of CAP_LISTS.entries()) {
    try {
      for (const r of parseCSV(await fetchText(url))) if (r.Symbol) capBySymbol.set(r.Symbol, i);
    } catch (e) {
      console.warn(`  ✗ size list ${url}: ${e.message}`);
    }
  }
  const capsKnown = capBySymbol.size >= 450;
  if (!capsKnown) console.warn(`  size lists incomplete (${capBySymbol.size} of 500): sizes left unknown`);

  // 3. Every NSE-listed equity: symbol, name, ISIN.
  const listed = parseCSV(await fetchText(EQUITY_L)).filter((r) =>
    ['EQ', 'BE', 'BZ', 'SM', 'ST'].includes(r.SERIES ?? r[' SERIES'] ?? 'EQ'),
  );

  const stocks = [];
  const seenKeys = new Set();
  let fromGroww = 0;
  let fromNse = 0;
  for (const r of listed) {
    const symbol = r.SYMBOL;
    const name = r['NAME OF COMPANY'];
    const isin = r['ISIN NUMBER'] || null;
    if (!symbol || !name) continue;
    const k = nameKey(name);
    let sector = growwSector.get(k);
    if (sector) fromGroww++;
    else if ((sector = nseIndustry.get(symbol))) fromNse++;
    seenKeys.add(k);
    const cap = capsKnown ? (capBySymbol.get(symbol) ?? 3) : -1;
    stocks.push([symbol, growwName.get(k) ?? tidyName(name), isin, sector ? SECTORS.indexOf(sector) : -1, cap]);
  }
  // Stocks only funds know about (name drift, BSE-only, recent listings).
  let growwOnly = 0;
  for (const [k, sector] of growwSector) {
    if (seenKeys.has(k)) continue;
    stocks.push([null, growwName.get(k), null, SECTORS.indexOf(sector), -1]);
    growwOnly++;
  }
  stocks.sort((a, b) => a[1].localeCompare(b[1]));

  const symbols = new Set(stocks.map((s) => s[0]).filter(Boolean));
  const aliases = Object.fromEntries(Object.entries(ALIASES).filter(([, sym]) => symbols.has(sym)));

  const { rows: marketRows, ...market } = await marketWeights();
  if (capsKnown) {
    const capByKey = new Map(stocks.filter((s) => s[4] >= 0).map((s) => [nameKey(s[1]), s[4]]));
    for (const s of listed) {
      const c = capBySymbol.get(s.SYMBOL);
      if (c !== undefined) capByKey.set(nameKey(s['NAME OF COMPANY']), c);
    }
    const sums = [0, 0, 0, 0];
    let placed = 0;
    for (const r of marketRows) {
      const c = capByKey.get(nameKey(r.name));
      if (c === undefined) continue;
      sums[c] += r.w;
      placed += r.w;
    }
    if (placed > 90) market.caps = Object.fromEntries(CAPS.map((c, i) => [c, Math.round((sums[i] / placed) * 1000) / 10]));
    else console.warn(`  market size mix: only ${placed.toFixed(1)}% placed, left out`);
  }

  const out = {
    generatedAt: new Date().toISOString(),
    source: 'NSE EQUITY_L + niftyindices.com constituents + Groww fund portfolios',
    sectors: SECTORS,
    caps: CAPS,
    market,
    aliases,
    stocks,
  };
  await writeFile(OUT, JSON.stringify(out));

  const withSector = stocks.filter((s) => s[3] >= 0).length;
  console.log(
    `stocks.json: ${stocks.length} stocks, ${withSector} with a sector ` +
      `(${fromGroww} from fund portfolios, ${fromNse} from NSE industry, ${growwOnly} fund-only), ` +
      `${Object.keys(aliases).length} aliases`,
  );
  console.log(`market: ${market.index} via ${market.proxy} (${market.asOf})`);
  if (market.caps) console.log('  sizes: ' + Object.entries(market.caps).map(([c, w]) => `${c} ${w}%`).join(', '));
  console.log(`  ${stocks.filter((s) => s[4] >= 0 && s[4] < 3).length} stocks in a size bucket`);
  console.log('  ' + Object.entries(market.weights).map(([s, w]) => `${s} ${w}%`).join(', '));
  if (withSector < 900 || Object.values(market.weights).reduce((a, b) => a + b, 0) < 95) {
    console.error('Stock master looks incomplete — refusing to continue.');
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
