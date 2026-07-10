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
}

main().catch((e) => {
  console.error('Search-index build failed:', e);
  process.exit(1);
});
