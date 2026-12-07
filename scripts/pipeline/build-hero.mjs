#!/usr/bin/env node
/**
 * Home-page "fund, opened up" panel data - runs after build:data and
 * build:data:stocks.
 *
 * The home page must not pull the 2 MB holdings bundle, so this bakes a few
 * kilobytes: for each sample fund, its sector split (share of the whole
 * fund, cash and unplaced holdings kept apart) and its five largest
 * holdings, plus the market's sector mix to set it against.
 *
 *   src/data/hero-sample.json
 *
 * Run: npm run build:data:hero   (instant; part of the monthly refresh)
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA = path.join(ROOT, 'src/data');

// shown in this order; keep to funds with bundled portfolios
const SAMPLES = [
  { code: 122639, short: 'Parag Parikh Flexi Cap', tab: 'Flexi cap' },
  { code: 120828, short: 'Quant Small Cap', tab: 'Small cap' },
  { code: 120586, short: 'ICICI Pru Large Cap', tab: 'Large cap' },
];

const round1 = (n) => Math.round(n * 10) / 10;

async function main() {
  const holdings = JSON.parse(await readFile(path.join(DATA, 'holdings.json'), 'utf8'));
  const stocks = JSON.parse(await readFile(path.join(DATA, 'stocks.json'), 'utf8'));
  const sectors = stocks.sectors; // Groww's 10-sector taxonomy, fixed order

  const funds = [];
  for (const s of SAMPLES) {
    const f = holdings.funds[String(s.code)];
    if (!f) {
      console.warn(`  skipping ${s.code}: no bundled portfolio`);
      continue;
    }
    const bySector = Object.fromEntries(sectors.map((x) => [x, 0]));
    let total = 0;
    for (const h of f.holdings) {
      const w = Number(h.weight) || 0;
      if (w <= 0) continue;
      total += w;
      if (h.nature === 'EQUITY' && sectors.includes(h.sector)) bySector[h.sector] += w;
    }
    const placed = Object.values(bySector).reduce((a, b) => a + b, 0);
    const top = [...f.holdings]
      .filter((h) => h.nature === 'EQUITY')
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 5)
      .map((h) => ({ name: h.name.replace(/\s+(Ltd|Limited)\.?$/i, ''), sector: h.sector, pct: round1(h.weight) }));
    funds.push({
      code: s.code,
      short: s.short,
      tab: s.tab,
      category: f.category,
      asOf: f.portfolioDate,
      sectors: sectors.map((x) => ({ sector: x, pct: round1(bySector[x]) })),
      // cash, debt, and holdings without a sector: everything not placed above
      other: round1(Math.max(0, Math.max(total, 100) - placed)),
      top,
    });
  }
  if (funds.length === 0) throw new Error('No sample fund has a bundled portfolio');

  const out = {
    generatedAt: new Date().toISOString(),
    market: { index: stocks.market.index, weights: stocks.market.weights },
    funds,
  };
  await writeFile(path.join(DATA, 'hero-sample.json'), JSON.stringify(out));
  console.log(`  hero sample: ${funds.map((f) => f.short).join(', ')}`);
}

main().catch((e) => {
  console.error('Hero sample build failed:', e);
  process.exit(1);
});
