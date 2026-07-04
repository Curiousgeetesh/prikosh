/**
 * Instant fund search.
 *
 * MFAPI's /mf/search endpoint matches whole words only ("para" → nothing,
 * "parag" → 15 results) and can take seconds. So PriKosh builds its own
 * index: the full scheme list (gzipped in transit) is fetched once in the
 * background, cached in IndexedDB for a day, and every keystroke is answered
 * locally in a few milliseconds with prefix-aware ranking.
 */
import { get as idbGet, set as idbSet } from 'idb-keyval';

export interface SchemeEntry {
  schemeCode: number;
  schemeName: string;
}

interface IndexedScheme extends SchemeEntry {
  /** lowercase name */
  l: string;
  /** lowercase name tokens */
  t: string[];
}

const CACHE_KEY = 'prikosh.schemeIndex.v1';
const CACHE_TTL = 24 * 60 * 60 * 1000; // AMFI adds/renames schemes rarely; a day is fresh
const LIST_URL = 'https://api.mfapi.in/mf';

let index: IndexedScheme[] | null = null;
let loadPromise: Promise<IndexedScheme[]> | null = null;

function buildIndex(items: SchemeEntry[]): IndexedScheme[] {
  const out: IndexedScheme[] = [];
  for (const s of items) {
    if (!s.schemeName || !Number.isFinite(s.schemeCode)) continue;
    const l = s.schemeName.toLowerCase();
    out.push({ schemeCode: s.schemeCode, schemeName: s.schemeName, l, t: l.split(/[^a-z0-9]+/) });
  }
  return out;
}

/** Kick off (or reuse) the index load. Resolves when local search is ready. */
export function loadSchemeIndex(): Promise<IndexedScheme[]> {
  if (index) return Promise.resolve(index);
  loadPromise ??= (async () => {
    // 1. The baked list ships with the site — one compressed CDN fetch,
    //    cached by the browser. Search is ready in well under a second.
    try {
      const mod = await import('../data/schemes.json');
      const baked = mod.default as unknown as { items: [number, string][] };
      if (baked.items?.length > 1000) {
        index = buildIndex(
          baked.items.map(([schemeCode, schemeName]) => ({ schemeCode, schemeName })),
        );
        return index;
      }
    } catch {
      /* fall through to the network path */
    }

    // 2. Fallback (bundle missing/corrupt): cached copy, then the live API.
    try {
      const cached = await idbGet<{ ts: number; items: SchemeEntry[] }>(CACHE_KEY);
      if (cached && Date.now() - cached.ts < CACHE_TTL && cached.items.length > 1000) {
        index = buildIndex(cached.items);
        return index;
      }
    } catch {
      /* IndexedDB unavailable (private mode) — fall through to network */
    }

    const res = await fetch(LIST_URL);
    if (!res.ok) throw new Error(`scheme list: HTTP ${res.status}`);
    const raw = (await res.json()) as SchemeEntry[];
    const items = raw.map((s) => ({ schemeCode: s.schemeCode, schemeName: s.schemeName }));
    index = buildIndex(items);
    idbSet(CACHE_KEY, { ts: Date.now(), items }).catch(() => {});
    return index;
  })();
  loadPromise.catch(() => {
    loadPromise = null; // allow a retry after a failed fetch
  });
  return loadPromise;
}

export function isIndexReady(): boolean {
  return index !== null;
}

/**
 * Rank a scheme against query tokens. 0 = no match; higher is better.
 * Every query token must prefix-match a name token (or appear as a
 * substring), so "para", "parag fle", "hdfc mid" all behave as expected.
 */
function score(s: IndexedScheme, qTokens: string[], q: string): number {
  let sc = 0;
  for (const qt of qTokens) {
    let best = 0;
    for (let i = 0; i < s.t.length; i++) {
      const nt = s.t[i];
      if (nt === qt) {
        best = Math.max(best, 30 - i); // exact token, earlier is better
      } else if (nt.startsWith(qt)) {
        best = Math.max(best, 20 - i);
      }
    }
    if (best === 0) {
      // substring anywhere (e.g. mid-token) — too noisy for 1-letter queries
      if (qt.length >= 2 && s.l.includes(qt)) best = 4;
      else return 0; // a query token found nowhere → not a match
    }
    sc += best;
  }
  if (s.l.startsWith(q)) sc += 40;
  // investors overwhelmingly want direct growth plans — surface them first
  if (s.l.includes('direct')) sc += 6;
  if (s.l.includes('growth')) sc += 4;
  if (s.l.includes('idcw') || s.l.includes('dividend')) sc -= 3;
  return sc;
}

/** Search the local index — works from the very first letter. */
export function searchIndex(query: string, limit = 12): SchemeEntry[] {
  if (!index) return [];
  const q = query.trim().toLowerCase();
  if (q.length < 1) return [];
  const qTokens = q.split(/[^a-z0-9]+/).filter(Boolean);
  if (qTokens.length === 0) return [];

  const scored: { s: IndexedScheme; sc: number }[] = [];
  for (const s of index) {
    const sc = score(s, qTokens, q);
    if (sc > 0) scored.push({ s, sc });
  }
  scored.sort((a, b) => b.sc - a.sc || a.s.l.length - b.s.l.length);
  return scored.slice(0, limit).map(({ s }) => ({ schemeCode: s.schemeCode, schemeName: s.schemeName }));
}
