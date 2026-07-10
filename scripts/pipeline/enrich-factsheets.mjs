#!/usr/bin/env node
/**
 * Factsheet enrichment - second pipeline stage.
 *
 * For every fund already covered by holdings.json, re-reads its Groww
 * disclosure page and extracts the factsheet fields investors check before
 * buying: benchmark index, exit load, launch date, minimum investments,
 * lock-in, registrar, and the official SID/KIM document link.
 *
 * Output: src/data/factsheets.json (keyed by AMFI scheme code).
 * Run after build-data.mjs:  npm run build:data:factsheets
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'src/data/factsheets.json');
const HOLDINGS = path.join(ROOT, 'src/data/holdings.json');
const HOLDINGS_META = path.join(ROOT, 'src/data/holdings-meta.json');

const UA = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) prikosh-pipeline/1.0' };
const GROWW_SEARCH = (q) =>
  `https://groww.in/v1/api/search/v3/query/global/st_query?query=${encodeURIComponent(q)}`;
const GROWW_PAGE = (id) => `https://groww.in/mutual-funds/${id}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchWithRetry(url, asJson, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30_000) });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) return null;
      return asJson ? await res.json() : await res.text();
    } catch (e) {
      if (i === tries - 1) {
        console.warn(`  ✗ ${url} - ${e.message}`);
        return null;
      }
      await sleep(700 * (i + 1));
    }
  }
  return null;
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

function cleanForSearch(name) {
  return name.replace(/direct|growth|plan/gi, '').replace(/\s+/g, ' ').trim();
}

const num = (v) => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) ? n : null;
};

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

async function fetchFactsheet(schemeCode, name) {
  const search = await fetchWithRetry(GROWW_SEARCH(cleanForSearch(name)), true);
  const schemes = deepFindSchemes(search);
  const match =
    schemes.find((s) => String(s.scheme_code) === String(schemeCode)) ??
    schemes.find((s) => /direct/i.test(s.search_id ?? '')) ??
    schemes[0];
  if (!match) return null;

  const html = await fetchWithRetry(GROWW_PAGE(match.search_id), false);
  if (!html) return null;
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json"[^>]*>(.*?)<\/script>/s);
  if (!m) return null;

  let mf;
  try {
    mf = JSON.parse(m[1])?.props?.pageProps?.mfServerSideData;
  } catch {
    return null;
  }
  if (!mf) return null;

  // category-average returns for context (same disclosure feed)
  const catAvg = Array.isArray(mf.stats)
    ? mf.stats.find((s) => s.type === 'CATEGORY_AVG_RETURN')
    : null;

  return {
    benchmark: mf.benchmark_name ?? null,
    exitLoad: mf.exit_load ?? null,
    launchDate: mf.launch_date ?? null,
    minInvestment: num(mf.min_investment_amount),
    minSip: num(mf.min_sip_investment),
    lockIn: mf.lock_in ?? null,
    registrar: mf.registrar_agent ?? null,
    schemeDocUrl: mf.sid_url ?? mf.scheme_info_link ?? null,
    categoryAvg:
      catAvg != null
        ? { y1: num(catAvg.stat_1y), y3: num(catAvg.stat_3y), y5: num(catAvg.stat_5y) }
        : null,
  };
}

/**
 * Widely-held funds that aren't current top-10 leaders but that people
 * search for constantly - bundle their portfolios and factsheets too.
 */
const POPULAR_EXTRAS = [122639, 120828, 118989, 120586, 120716, 119598, 118825, 122640];

async function fetchMfapiName(code) {
  const j = await fetchWithRetry(`https://api.mfapi.in/mf/${code}/latest`, true);
  return j?.meta?.scheme_name ?? null;
}

async function main() {
  const holdings = JSON.parse(await readFile(HOLDINGS, 'utf8'));

  // pull popular extras into the holdings bundle first
  const missing = POPULAR_EXTRAS.filter((c) => !holdings.funds[String(c)]);
  if (missing.length) {
    console.log(`▸ Adding ${missing.length} popular funds to the holdings bundle…`);
    for (const code of missing) {
      const name = await fetchMfapiName(code);
      if (!name) continue;
      const search = await fetchWithRetry(GROWW_SEARCH(cleanForSearch(name)), true);
      const schemes = deepFindSchemes(search);
      const match =
        schemes.find((s) => String(s.scheme_code) === String(code)) ??
        schemes.find((s) => /direct/i.test(s.search_id ?? ''));
      if (!match) continue;
      const html = await fetchWithRetry(GROWW_PAGE(match.search_id), false);
      const m = html?.match(/<script id="__NEXT_DATA__" type="application\/json"[^>]*>(.*?)<\/script>/s);
      if (!m) continue;
      let mf;
      try {
        mf = JSON.parse(m[1])?.props?.pageProps?.mfServerSideData;
      } catch {
        continue;
      }
      const rows = (mf?.holdings ?? [])
        .map((h) => ({
          name: h.company_name,
          weight: num(h.corpus_per),
          sector: h.sector_name ?? null,
          id: h.stock_search_id ?? null,
          nature: h.nature_name ?? null,
        }))
        .filter((h) => h.name && h.weight !== null && h.weight > 0);
      if (rows.length < 3) continue;
      holdings.funds[String(code)] = {
        name,
        amc: mf.fund_house ?? '',
        category: mf.sub_category ?? '',
        portfolioDate: mf.holdings?.[0]?.portfolio_date ?? null,
        holdings: rows,
      };
      console.log(`  + ${name} (${rows.length} rows)`);
      await sleep(300);
    }
    await writeFile(HOLDINGS, JSON.stringify(holdings, null, 1));
  }

  await writeFile(
    HOLDINGS_META,
    JSON.stringify(
      {
        generatedAt: holdings.generatedAt,
        source: holdings.source,
        count: Object.keys(holdings.funds).length,
      },
      null,
      2,
    ),
  );

  const entries = Object.entries(holdings.funds);
  console.log(`▸ Enriching factsheets for ${entries.length} funds…`);

  const facts = {};
  let ok = 0;
  await pool(entries, 4, async ([code, fund]) => {
    const f = await fetchFactsheet(code, fund.name);
    await sleep(250);
    if (f) {
      facts[code] = f;
      ok++;
    }
  });

  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(
    OUT,
    JSON.stringify(
      { generatedAt: new Date().toISOString(), source: 'Groww fund disclosures', funds: facts },
      null,
      1,
    ),
  );
  console.log(`✓ factsheets.json - ${ok}/${entries.length} funds enriched`);
}

main().catch((e) => {
  console.error('Enrichment failed:', e);
  process.exit(1);
});
