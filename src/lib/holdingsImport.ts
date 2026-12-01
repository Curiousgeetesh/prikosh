/**
 * Turn a broker export (CSV / XLSX) or screenshot text into holdings rows the
 * user reviews before they enter the exposure map. Everything runs on the
 * device: files are read with FileReader, XLSX is unzipped with the browser's
 * own DecompressionStream, screenshots are read by lib/ocr.ts.
 *
 * Header detection is deliberately loose so one parser handles Zerodha
 * (Kite & Console), Groww, Upstox, Angel One, ICICI Direct and hand-made sheets.
 */
import { matchStock, type StockIndex, type StockMatch } from './exposure';
import { nameKey } from './analytics';

export interface ImportedRow {
  /** what the source called it: a symbol, a name, an ISIN */
  label: string;
  isin?: string;
  qty?: number;
  /** current market value, ₹ */
  value?: number;
  /** price used to derive value when no value column/figure exists */
  price?: number;
  /** average buy price, when shown — used to sanity-check the value */
  avg?: number;
  /** where a screenshot value came from: a "Current" label, qty × LTP, invested + P&L, or the largest figure */
  source?: 'label' | 'price' | 'pnl' | 'largest';
  /** value was inferred (largest figure on a screenshot), not read off a label */
  guessed?: boolean;
}

export interface ReviewRow extends ImportedRow {
  id: string;
  match: StockMatch | null;
  /** the value the user will import (editable in the review table) */
  amount: number;
  /** true when the amount was inferred, not read off a "value" figure */
  amountGuessed: boolean;
  include: boolean;
}

/* ---------------- numbers ---------------- */

/** "₹1,23,456.70" → 123456.7 ; "(1,200)" / "-" / "" → undefined */
export function parseAmount(raw: string | undefined | null): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  const s = String(raw).replace(/[₹,\s]|Rs\.?|INR/gi, '');
  if (!s || /^\(.*\)$/.test(s)) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/* ---------------- CSV ---------------- */

export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === '\t' || c === ';') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}

/* ---------------- XLSX (zip + XML, no library) ---------------- */

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(buf: ArrayBuffer, wanted: (name: string) => boolean): Promise<Map<string, string>> {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66_000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not an .xlsx file');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map<string, string>();
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!wanted(name)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const raw = u8.subarray(start, start + size);
    const bytes = method === 0 ? raw : method === 8 ? await inflateRaw(raw) : null;
    if (bytes) out.set(name, dec.decode(bytes));
  }
  return out;
}

const xmlText = (s: string) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

function colIndex(ref: string): number {
  const letters = ref.replace(/\d+/g, '');
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** First worksheet of an .xlsx as a grid of strings. */
export async function parseXLSX(buf: ArrayBuffer): Promise<string[][]> {
  const files = await unzip(buf, (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const sheetName = [...files.keys()].filter((n) => n.startsWith('xl/worksheets/')).sort()[0];
  if (!sheetName) throw new Error('No worksheet found');
  const shared = [...(files.get('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    xmlText(m[1]),
  );
  const rows: string[][] = [];
  for (const rm of files.get(sheetName)!.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1];
      const body = cm[2] ?? '';
      const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
      const type = /\bt="(\w+)"/.exec(attrs)?.[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let val = '';
      if (type === 's' && v !== undefined) val = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') val = xmlText(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? '');
      else if (v !== undefined) val = xmlText(v);
      row[ref ? colIndex(ref) : row.length] = val.trim();
    }
    const filled = Array.from(row, (c) => c ?? '');
    if (filled.some(Boolean)) rows.push(filled);
  }
  return rows;
}

/* ---------------- grid → holdings ---------------- */

const NAME_COL = /^(symbol|instrument|stock|stock name|scrip|scrip name|company|company name|security|security name|name|trading ?symbol|stock symbol)$/;
const QTY_COL = /^(qty\.?|quantity|quantity available|available qty|total qty|net qty|holding qty|shares|qty available|free qty|quantity held)$/;
const VALUE_COL = /(cur(rent)?\.? ?val(ue)?|closing value|market value|present value|mkt\.? ?val(ue)?|holding value|value at ltp|current amount)/;
const PRICE_COL = /^(ltp|cmp|closing price|close price|previous closing price|prev\.? close|current price|last price|market price|last traded price)$/;

const norm = (h: string) => h.toLowerCase().replace(/\s+/g, ' ').replace(/[()]/g, '').trim();

/** Find the header row and map known columns; tolerant of title rows above it. */
export function gridToHoldings(grid: string[][]): ImportedRow[] {
  for (let h = 0; h < Math.min(grid.length, 30); h++) {
    const heads = grid[h].map((c) => norm(c ?? ''));
    const name = heads.findIndex((c) => NAME_COL.test(c));
    const qty = heads.findIndex((c) => QTY_COL.test(c));
    const value = heads.findIndex((c) => VALUE_COL.test(c));
    const price = heads.findIndex((c) => PRICE_COL.test(c));
    const isin = heads.findIndex((c) => c === 'isin' || c === 'isin code' || c === 'isin number');
    if ((name < 0 && isin < 0) || (qty < 0 && value < 0)) continue;

    const rows: ImportedRow[] = [];
    for (const r of grid.slice(h + 1)) {
      const label = (name >= 0 ? r[name] : '') || (isin >= 0 ? r[isin] : '');
      if (!label || /^(total|grand total|net)\b/i.test(label)) continue;
      const row: ImportedRow = {
        label,
        isin: isin >= 0 ? r[isin] || undefined : undefined,
        qty: qty >= 0 ? parseAmount(r[qty]) : undefined,
        value: value >= 0 ? parseAmount(r[value]) : undefined,
        price: price >= 0 ? parseAmount(r[price]) : undefined,
      };
      if (row.value === undefined && row.qty !== undefined && row.price !== undefined) {
        row.value = Math.round(row.qty * row.price * 100) / 100;
      }
      if ((row.qty ?? 0) > 0 || (row.value ?? 0) > 0) rows.push(row);
    }
    if (rows.length) return rows;
  }
  return [];
}

export async function readHoldingsFile(file: File): Promise<ImportedRow[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx')) return gridToHoldings(await parseXLSX(await file.arrayBuffer()));
  if (name.endsWith('.xls')) throw new Error('Old .xls files aren’t supported. Open it and save as .xlsx or .csv.');
  return gridToHoldings(parseCSV(await file.text()));
}

/* ---------------- screenshot text → holdings ---------------- */

/** Words that appear on every broker's holdings screen and are never a company. */
const UI_WORDS = new Set(
  [
    'QTY', 'QTY.', 'AVG', 'AVG.', 'LTP', 'INVESTED', 'CURRENT', 'VALUE', 'PNL', 'P&L', 'TOTAL', 'HOLDINGS',
    'HOLDING', 'DAY', 'DAYS', 'NET', 'CHG', 'RETURNS', 'RETURN', 'SHARES', 'SHARE', 'ALL', 'STOCKS', 'STOCK', 'SORT',
    'FILTER', 'NSE', 'BSE', 'EQ', 'MARKET', 'PORTFOLIO', 'INR', 'RS', 'BUY', 'SELL', 'EXIT', 'ADD', 'MORE', 'PRICE',
    'POSITIONS', 'ORDERS', 'WATCHLIST', 'FUNDS', 'PROFILE', 'ACCOUNT', 'SEARCH', 'OVERALL', 'TODAY', 'ANALYSE',
    'ANALYZE', 'MF', 'MUTUAL', 'GAIN', 'LOSS', 'COST', 'CLOSE', 'OPEN', 'HIGH', 'LOW', 'NEWS', 'EVENTS',
  ].map((w) => w.replace(/[^A-Z0-9&]/g, '')),
);

/* OCR rarely reads "₹" right: it comes back as ¥, %, € or a stray leading
   digit ("₹28,500.00" → "328,500.00", "₹410.00" → "3410.00"). Broker apps
   always use Indian digit grouping, which lets us undo the stray digit. */

/** 1,30,931 / 28,500 / 410 — valid Indian grouping (commas required ≥ 1,000). */
function indianGrouped(int: string): boolean {
  return /^\d{1,3}$/.test(int) || /^\d{1,2}(,\d{2})*,\d{3}$/.test(int);
}

const NUM_TOKEN = /(?<![A-Za-z\d.,])\d[\d,]*(?:\.\d+)?/g;

export function repairRupees(text: string): string {
  // currency glyphs read as other symbols, directly before a number
  let t = text.replace(/(^|[\s(:])(?:[¥%€£₹]|Rs\.?|INR)\s?(?=\d)/g, '$1');
  const usesCommas = /\d,\d{3}\b/.test(t);
  t = t.replace(NUM_TOKEN, (tok) => {
    const [int, dec] = tok.split('.');
    if (!/^[237]/.test(int)) return tok;
    const rest = int.slice(1).replace(/^,/, '');
    if (int.includes(',')) {
      // "328,500" isn't Indian grouping but "28,500" is → the 3 was a ₹
      return !indianGrouped(int) && rest && indianGrouped(rest) ? rest + (dec !== undefined ? `.${dec}` : '') : tok;
    }
    // "3410.00" on a screen that writes 1,000+ with commas → "410.00"
    if (usesCommas && dec !== undefined && int.length >= 4 && int.length <= 6) return `${int.slice(1)}.${dec}`;
    return tok;
  });
  return t;
}

const NUM_RE = /[-+−]?\d[\d,]*(?:\.\d+)?%?/g;

/**
 * Unsigned figures in a line. Skips percentages ("+18.75%") and signed
 * figures ("+1,505.00"), which on a holdings screen are always P&L or day
 * change, never what the holding is worth.
 */
function numbersIn(line: string): number[] {
  return [...line.matchAll(NUM_RE)]
    .filter((m) => !m[0].endsWith('%') && !/^[-+−]/.test(m[0]))
    .map((m) => parseAmount(m[0]))
    .filter((n): n is number => n !== undefined);
}

/** Leading words of a line that could be a company/symbol: "RELIANCE 10 …" → "RELIANCE". */
function nameCandidate(line: string): string {
  const words: string[] = [];
  for (const w of line.split(/\s+/)) {
    if (/\d/.test(w) && !/^[A-Z&-]*\d*[A-Z&-]+$/i.test(w)) break; // stop at numbers (keep "3MINDIA", "M&M")
    if (/^[•·|:%()+-]+$/.test(w)) break;
    words.push(w.replace(/[•·|:,]+$/g, ''));
    if (words.length >= 7) break;
  }
  return words.join(' ').trim();
}

function acceptableOcrMatch(text: string, m: StockMatch | null): m is StockMatch {
  if (!m) return false;
  const key = nameKey(text);
  if (UI_WORDS.has(key)) return false;
  if (m.how === 'fuzzy') return m.confidence >= 0.8 && key.length >= 5;
  if (m.how === 'prefix') return key.length >= 4;
  return true;
}

/**
 * Broker screens differ, but every one shows a holding as a block: the
 * company/symbol line, then qty / average / LTP / value figures on the same
 * or the next one or two lines. We find company lines by matching against
 * the stock master, then read figures inside each block by their labels.
 */
export function parseScreenshotText(text: string, index: StockIndex): ImportedRow[] {
  const lines = repairRupees(text)
    .split(/\r?\n/)
    .map((l) => l.replace(/[“”"']/g, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const starts: { i: number; label: string; match: StockMatch }[] = [];
  lines.forEach((line, i) => {
    const cand = nameCandidate(line);
    if (cand.length < 2) return;
    // try the longest prefix of words first ("HDFC Bank Ltd" before "HDFC")
    const words = cand.split(' ');
    for (let n = words.length; n >= 1; n--) {
      const piece = words.slice(0, n).join(' ');
      const m = matchStock(index, piece);
      if (acceptableOcrMatch(piece, m)) {
        starts.push({ i, label: piece, match: m });
        return;
      }
    }
  });

  // Kite puts "Qty. 10 • Avg. 1,500" on the line ABOVE the symbol; when that
  // happens the block starts one line early and the previous block ends there.
  const QTY_LINE = /\bqty\b/i;
  const blockStart = starts.map((s, k) => {
    const prev = s.i - 1;
    const prevIsOwn = prev >= 0 && QTY_LINE.test(lines[prev]) && (k === 0 || prev > starts[k - 1].i);
    return prevIsOwn ? prev : s.i;
  });

  const rows: ImportedRow[] = [];
  starts.forEach((s, k) => {
    const end = Math.min(blockStart[k + 1] ?? lines.length, s.i + 6);
    const block = lines.slice(blockStart[k], end);
    const joined = block.join(' ');
    /**
     * Figure after a label — but only if the label appears once in the block.
     * When OCR dumps a whole column at the end ("LTP 1,650.50 / LTP 140.00 …"),
     * the last block sees several and none of them can be trusted.
     */
    const afterLabel = (re: RegExp) => {
      const all = [...joined.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`))];
      return all.length === 1 ? parseAmount(all[0][1]) : undefined;
    };
    let qty =
      afterLabel(/\bqty\.?\s*:?\s*([\d,]+(?:\.\d+)?)/i) ??
      afterLabel(/([\d,]+(?:\.\d+)?)\s*(?:shares?|sh\b|qty)/i);
    const ltp = afterLabel(/\bltp\s*:?\s*([\d,]+(?:\.\d+)?)/i);
    const avg = afterLabel(/\bavg\.?\s*(?:price|cost)?\s*:?\s*([\d,]+(?:\.\d+)?)/i);
    const invested = afterLabel(/\b(?:invested|inv\.?\s*amt|buy value|cost value)\s*:?\s*([\d,]+(?:\.\d+)?)/i);
    // A signed rupee figure is P&L — usable only when the block has exactly one.
    const signed = [...joined.matchAll(/(?:^|\s)([-+−])\s?(\d[\d,]*(?:\.\d+)?)(?![\d.,]*\s*%)/g)];
    const pnl =
      signed.length === 1 ? (parseAmount(signed[0][2]) ?? 0) * (signed[0][1] === '+' ? 1 : -1) : undefined;

    let source: ImportedRow['source'];
    let value = afterLabel(
      /\b(?:cur(?:rent)?\.?\s*(?:val(?:ue)?\.?)?|present value|market value|mkt\.?\s*val)\s*:?\s*([\d,]+(?:\.\d+)?)/i,
    );
    if (value !== undefined) source = 'label';

    // Unlabelled layouts (Groww: name + "₹28,500.00", then "10 shares · Avg. ₹2,400.00")
    // Labelled per-share / invested figures can never be the holding's value.
    const unlabelled = joined
      .replace(s.label, '')
      .replace(/\b(?:ltp|avg\.?\s*(?:price|cost)?|invested|inv\.?\s*amt|buy value|cost value|cmp|close)\s*:?\s*\d[\d,]*(?:\.\d+)?/gi, ' ');
    const nums = numbersIn(unlabelled);
    if (qty === undefined) {
      const ints = nums.filter((n) => Number.isInteger(n) && n > 0 && n < 1e6);
      if (ints.length) qty = ints[0];
    }
    if (value === undefined && qty !== undefined && ltp !== undefined) {
      value = Math.round(qty * ltp * 100) / 100;
      source = 'price';
    }
    if (value === undefined && invested !== undefined && pnl !== undefined) {
      value = Math.round((invested + pnl) * 100) / 100;
      source = 'pnl';
    }
    if (value === undefined) {
      // The biggest figure that isn't quantity, a per-share price or the amount invested.
      const pool = nums.filter((n) => n > 0 && n !== qty && n !== avg && n !== ltp && n !== invested);
      if (pool.length) {
        value = Math.max(...pool);
        source = 'largest';
      }
    }
    rows.push({
      label: s.match.stock.symbol ?? s.label,
      qty,
      value,
      price: ltp,
      avg,
      source,
      guessed: source === 'largest',
    });
  });
  return rows;
}

/**
 * Is the value believable for this quantity? A holding is rarely worth less
 * than a fifth or more than 5× what was paid for it.
 */
export function plausible(r: ImportedRow): boolean | null {
  if (!r.value || !r.qty) return null;
  const perShare = r.price ?? r.avg;
  if (!perShare) return null;
  const ratio = r.value / (r.qty * perShare);
  return ratio > 0.2 && ratio < 5;
}

/** Of several transcriptions of one screenshot, keep the most believable. */
export function bestReading(texts: string[], index: StockIndex): ImportedRow[] {
  let best: ImportedRow[] = [];
  let bestScore = -Infinity;
  for (const t of texts) {
    // An unlabelled value that agrees with qty × avg price needs no second look;
    // one that disagrees always does.
    const rows = parseScreenshotText(t, index).map((r) => {
      const ok = plausible(r);
      return ok === null ? r : { ...r, guessed: !ok };
    });
    // Values read off a label or computed from price beat the "largest figure" guess.
    const score = rows.reduce((a, r) => {
      if (!r.value) return a;
      const ok = plausible(r);
      if (ok === false) return a - 5;
      return a + (r.source === 'largest' ? 4 : 10) + (ok ? 2 : 0);
    }, 0);
    if (score > bestScore) {
      best = rows;
      bestScore = score;
    }
  }
  return best;
}

/* ---------------- review ---------------- */

let seq = 0;

export function toReviewRows(rows: ImportedRow[], index: StockIndex): ReviewRow[] {
  const merged = new Map<string, ReviewRow>();
  for (const r of rows) {
    const match = (r.isin ? matchStock(index, r.isin) : null) ?? matchStock(index, r.label);
    const amount = r.value ?? 0;
    const key = match?.stock.symbol ?? match?.stock.name ?? r.label.toUpperCase();
    const prev = merged.get(key);
    if (prev) {
      // same stock twice (e.g. NSE + BSE lots) → add up
      prev.amount += amount;
      prev.qty = (prev.qty ?? 0) + (r.qty ?? 0);
      continue;
    }
    merged.set(key, {
      ...r,
      id: `imp-${++seq}`,
      match,
      amount: Math.round(amount),
      amountGuessed: !!r.guessed,
      include: !!match && amount > 0,
    });
  }
  return [...merged.values()];
}
