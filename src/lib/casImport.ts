/**
 * Read a Consolidated Account Statement (CAS) into fund and stock holdings.
 *
 * Works on the plain text lines from lib/pdfText, and leans on the one thing
 * every CAS layout shares: each holding is named by its ISIN.
 *   INF… = a mutual fund scheme → scheme code via src/data/isin-map.json
 *   INE… = a listed share (depository CAS from NSDL/CDSL) → stock index
 *
 * Value per holding, in order of trust:
 *   1. a labelled figure: "Market Value on 30-Nov-2026: INR 1,05,432.10"
 *      (CAMS) or "Valuation on …: INR …" (KFintech)
 *   2. a table row where units × price ≈ value (NSDL/CDSL tables)
 * Anything else comes through with no value for the user to fill in.
 */
import type { ImportedRow } from './holdingsImport';

export interface CasFund {
  isin: string;
  code: number | null;
  /** name as printed on the statement */
  label: string;
  units?: number;
  nav?: number;
  value?: number;
}

export interface CasResult {
  funds: CasFund[];
  /** INE holdings, ready for the stock review table */
  stocks: ImportedRow[];
  /** statement date, when printed ("as on 30-Nov-2026") */
  asOf: string | null;
}

const ISIN = /\b(IN[FE][A-Z0-9]{9})\b/g;
const NUMBER = /(?<![\w.])-?\d{1,3}(?:,\d{2,3})*(?:\.\d+)?(?![\w])|(?<![\w.,])-?\d+(?:\.\d+)?(?![\w,])/g;

const toNum = (s: string) => Number(s.replace(/,/g, ''));

function numbersIn(text: string): number[] {
  return [...text.matchAll(NUMBER)].map((m) => toNum(m[0])).filter((n) => Number.isFinite(n) && n > 0);
}

/** A units × price = value triple in a table row; the largest such value wins. */
function tripleValue(nums: number[]): { units: number; nav: number; value: number } | null {
  let best: { units: number; nav: number; value: number } | null = null;
  for (let i = 0; i < nums.length; i++) {
    for (let j = 0; j < nums.length; j++) {
      if (i === j) continue;
      const product = nums[i] * nums[j];
      if (product < 1) continue;
      for (let k = 0; k < nums.length; k++) {
        if (k === i || k === j) continue;
        const v = nums[k];
        if (Math.abs(product - v) <= Math.max(1, v * 0.005) && (!best || v > best.value)) {
          best = { units: nums[i], nav: nums[j], value: v };
        }
      }
    }
  }
  return best;
}

function labelledFigure(text: string, re: RegExp): number | undefined {
  const m = text.match(re);
  return m ? toNum(m[1]) : undefined;
}

/** "B92Z-Aditya Birla … Fund - Growth - ISIN: INF…" → "Aditya Birla … Fund - Growth" */
function cleanLabel(before: string, after: string): string {
  let s = before
    .replace(/ISIN\s*:?\s*$/i, '')
    .replace(/^\s*[A-Z0-9]{2,8}\s*-\s*(?=[A-Za-z])/, '') // CAMS product code
    .replace(/[\s:-]+$/, '')
    .trim();
  if (s.length < 4) {
    // table layout: the name follows the ISIN, up to the first number
    s = after.trim().replace(/\(.*$/, '').split(/\s{3,}|\s\d/)[0].trim();
  }
  return s.replace(/\s+/g, ' ');
}

export function parseCasText(lines: string[], isinToCode: Record<string, number>): CasResult {
  const text = lines.join('\n');
  const asOf =
    text.match(/(?:as on|as of|for the period[^\n]*?to)\s+(\d{1,2}[-/ ][A-Za-z]{3}[-/ ]\d{4})/i)?.[1] ?? null;

  // every ISIN mention, with the text that belongs to it (up to the next ISIN)
  const hits = [...text.matchAll(ISIN)];
  type Entry = { isin: string; label: string; units?: number; nav?: number; value?: number; labelled: boolean };
  const entries: Entry[] = [];
  hits.forEach((m, n) => {
    const start = m.index!;
    const end = n + 1 < hits.length ? hits[n + 1].index! : text.length;
    const lineStart = text.lastIndexOf('\n', start) + 1;
    const lineEnd = text.indexOf('\n', start) === -1 ? text.length : text.indexOf('\n', start);
    const before = text.slice(lineStart, start);
    const after = text.slice(start + m[0].length, lineEnd);
    const block = text.slice(start, Math.min(end, start + 20000));

    const value =
      labelledFigure(block, /Market\s+Value\s+on[^:]*:\s*INR\s*([\d,]+(?:\.\d+)?)/i) ??
      labelledFigure(block, /Valuation\s+on[^:]*:\s*INR\s*([\d,]+(?:\.\d+)?)/i);
    if (value !== undefined) {
      entries.push({
        isin: m[1],
        label: cleanLabel(before, after),
        units: labelledFigure(block, /Closing\s+Unit\s+Balance\s*:?\s*([\d,]+(?:\.\d+)?)/i),
        nav: labelledFigure(block, /NAV\s+on[^:]*:\s*INR\s*([\d,]+(?:\.\d+)?)/i),
        value,
        labelled: true,
      });
      return;
    }
    // table row: the ISIN's line and, for wrapped names, the next two
    const rowText = text.slice(start + m[0].length, Math.min(end, nthNewline(text, start, 3)));
    const t = tripleValue(numbersIn(rowText.replace(/\d{1,2}[-/][A-Za-z]{3}[-/]\d{2,4}/g, ' ')));
    entries.push({
      isin: m[1],
      label: cleanLabel(before, after),
      units: t?.units,
      nav: t?.nav,
      value: t?.value,
      labelled: false,
    });
  });

  // one row per ISIN: labelled figures are per folio (add them up); table
  // rows repeat across summary pages (count each distinct one once)
  const byIsin = new Map<string, Entry[]>();
  for (const e of entries) byIsin.set(e.isin, [...(byIsin.get(e.isin) ?? []), e]);

  const funds: CasFund[] = [];
  const stocks: ImportedRow[] = [];
  for (const [isin, list] of byIsin) {
    const labelled = list.filter((e) => e.labelled);
    const valued = labelled.length ? labelled : uniqueBy(list.filter((e) => e.value !== undefined), (e) => `${e.units}|${e.value}`);
    const label = list.map((e) => e.label).find((l) => l.length >= 4) ?? isin;
    const value = valued.length ? round2(valued.reduce((a, e) => a + (e.value ?? 0), 0)) : undefined;
    const units = valued.length && valued.every((e) => e.units !== undefined) ? valued.reduce((a, e) => a + e.units!, 0) : undefined;
    const nav = valued.find((e) => e.nav !== undefined)?.nav;

    if (isin.startsWith('INF')) {
      funds.push({ isin, code: isinToCode[isin] ?? null, label, units, nav, value });
    } else {
      stocks.push({
        label,
        isin,
        qty: units,
        price: nav,
        value,
        source: value !== undefined ? 'label' : undefined,
        guessed: value === undefined,
      });
    }
  }
  return { funds, stocks, asOf };
}

function nthNewline(text: string, from: number, n: number): number {
  let i = from;
  for (let k = 0; k < n; k++) {
    const next = text.indexOf('\n', i + 1);
    if (next === -1) return text.length;
    i = next;
  }
  return i;
}

function uniqueBy<T>(xs: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  return xs.filter((x) => (seen.has(key(x)) ? false : (seen.add(key(x)), true)));
}

const round2 = (n: number) => Math.round(n * 100) / 100;

let isinMapPromise: Promise<Record<string, number>> | null = null;
export function loadIsinMap(): Promise<Record<string, number>> {
  isinMapPromise ??= import('../data/isin-map.json').then((m) => (m.default as { map: Record<string, number> }).map);
  return isinMapPromise;
}
