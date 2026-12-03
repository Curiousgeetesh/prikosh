#!/usr/bin/env node
/**
 * Search & metadata index - third pipeline stage.
 *
 * Bakes two small lookup files into the site so the browser never has to
 * pull megabytes from third-party APIs on first visit:
 *
 *   src/data/schemes.json      every AMFI scheme [code, name] - powers
 *                              instant search from Netlify's CDN
 *   src/data/kuvera-map.json   normalised-name → Kuvera code for growth
 *                              plans - metadata lookups become one call
 *
 * Run: npm run build:data:search   (seconds; part of the monthly refresh)
 */

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'src/data');

// keep in sync with normalizeSchemeName in src/lib/api.ts
const STOP = new Set(['fund', 'plan', 'option', 'scheme', 'the', 'of']);
const norm = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !STOP.has(t))
    .sort()
    .join(' ');

async function main() {
  console.log('▸ MFAPI full scheme list…');
  const mfapi = await (await fetch('https://api.mfapi.in/mf')).json();
  const items = mfapi
    .filter((s) => s.schemeName && Number.isFinite(s.schemeCode))
    .map((s) => [s.schemeCode, s.schemeName]);
  await writeFile(
    path.join(OUT, 'schemes.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), items }),
  );
  console.log(`  ${items.length} schemes baked`);

  console.log('▸ Kuvera fund list…');
  const list = await (
    await fetch('https://api.kuvera.in/mf/api/v4/fund_schemes/list.json')
  ).json();
  const map = {};
  for (const group of Object.values(list)) {
    for (const sub of Object.values(group)) {
      for (const funds of Object.values(sub)) {
        for (const f of funds) {
          if (typeof f.c === 'string' && f.c.endsWith('-GR')) map[norm(f.n)] = f.c;
        }
      }
    }
  }
  await writeFile(
    path.join(OUT, 'kuvera-map.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), map }),
  );
  console.log(`  ${Object.keys(map).length} Kuvera name mappings baked`);

  // ISIN → scheme code, for reading CAS statements (they name funds by ISIN).
  // AMFI's daily NAV file covers every live scheme; MFAPI fills older gaps.
  console.log('▸ ISIN map (AMFI NAVAll + MFAPI)…');
  const isins = {};
  const add = (isin, code) => {
    if (typeof isin === 'string' && /^INF[A-Z0-9]{9}$/.test(isin) && Number.isFinite(code)) isins[isin] ??= code;
  };
  const navAll = await (await fetch('https://www.amfiindia.com/spages/NAVAll.txt')).text();
  for (const line of navAll.split(/\r?\n/)) {
    const [code, isinA, isinB] = line.split(';');
    if (!/^\d+$/.test(code ?? '')) continue;
    add(isinA?.trim(), Number(code));
    add(isinB?.trim(), Number(code));
  }
  const fromAmfi = Object.keys(isins).length;
  for (const s of mfapi) {
    add(s.isinGrowth, s.schemeCode);
    add(s.isinDivReinvestment, s.schemeCode);
  }
  if (fromAmfi < 10000) throw new Error(`AMFI NAVAll gave only ${fromAmfi} ISINs - format changed?`);
  await writeFile(
    path.join(OUT, 'isin-map.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), map: isins }),
  );
  console.log(`  ${Object.keys(isins).length} ISINs mapped (${fromAmfi} from AMFI)`);
}

main().catch((e) => {
  console.error('Search-index build failed:', e);
  process.exit(1);
});
