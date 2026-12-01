import { describe, expect, it } from 'vitest';
import stocksFile from '../data/stocks.json';
import { buildStockIndex, type StockMasterFile } from './exposure';
import {
  bestReading,
  gridToHoldings,
  parseAmount,
  parseCSV,
  parseScreenshotText,
  parseXLSX,
  plausible,
  repairRupees,
  toReviewRows,
} from './holdingsImport';

const index = buildStockIndex(stocksFile as unknown as StockMasterFile);

describe('parseAmount', () => {
  it('reads Indian-formatted rupee figures', () => {
    expect(parseAmount('₹1,23,456.70')).toBe(123456.7);
    expect(parseAmount('Rs. 2,400')).toBe(2400);
    expect(parseAmount('(1,200)')).toBeUndefined();
    expect(parseAmount('')).toBeUndefined();
  });
});

describe('broker CSV exports', () => {
  it('Zerodha Kite holdings CSV (value column)', () => {
    const csv = [
      'Instrument,Qty.,Avg. cost,LTP,Invested,Cur. val,P&L,Net chg.,Day chg.',
      'HDFCBANK,10,1500.00,1650.50,15000.00,16505.00,1505.00,10.03,-0.4',
      'IRFC-EQ,200,120.00,140.00,24000.00,28000.00,4000.00,16.67,1.2',
      '"Total",,,,39000,44505,,,',
    ].join('\n');
    const rows = gridToHoldings(parseCSV(csv));
    expect(rows).toEqual([
      { label: 'HDFCBANK', isin: undefined, qty: 10, value: 16505, price: 1650.5 },
      { label: 'IRFC-EQ', isin: undefined, qty: 200, value: 28000, price: 140 },
    ]);
  });
  it('Zerodha Console export (qty × previous close, title rows above header)', () => {
    const csv = [
      'Equity Holdings Statement as on 2026-11-30',
      '',
      'Symbol,ISIN,Sector,Quantity Available,Quantity Discrepant,Average Price,Previous Closing Price,Unrealized P&L',
      'ONGC,INE213A01029,OIL & GAS,100,0,230.5,245.2,1470',
    ].join('\r\n');
    const [row] = gridToHoldings(parseCSV(csv));
    expect(row).toMatchObject({ label: 'ONGC', isin: 'INE213A01029', qty: 100, value: 24520 });
  });
  it('resolves rows to companies and sectors for review', () => {
    const review = toReviewRows(
      [
        { label: 'IRFC-EQ', qty: 200, value: 28000 },
        { label: 'Some Unlisted Thing', qty: 5, value: 500 },
      ],
      index,
    );
    expect(review[0].match?.stock.sector).toBe('Financial');
    expect(review[0].include).toBe(true);
    expect(review[1].match).toBeNull();
    expect(review[1].include).toBe(false);
  });
});

/* -- build a minimal real .xlsx in memory (Groww's export layout) -- */
async function deflateRaw(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function zip(files: Record<string, string>): Promise<ArrayBuffer> {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameB = enc.encode(name);
    const data = await deflateRaw(text);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(8, 8, true);
    lh.setUint32(18, data.length, true);
    lh.setUint16(26, nameB.length, true);
    const local = new Uint8Array([...new Uint8Array(lh.buffer), ...nameB, ...data]);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint16(10, 8, true);
    ch.setUint32(20, data.length, true);
    ch.setUint16(28, nameB.length, true);
    ch.setUint32(42, offset, true);
    centrals.push(new Uint8Array([...new Uint8Array(ch.buffer), ...nameB]));
    locals.push(local);
    offset += local.length;
  }
  const cdSize = centrals.reduce((a, c) => a + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(10, centrals.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const all = [...locals, ...centrals, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((a, c) => a + c.length, 0));
  let p = 0;
  for (const part of all) {
    out.set(part, p);
    p += part.length;
  }
  return out.buffer;
}

describe('XLSX import', () => {
  it('reads a Groww holdings statement', async () => {
    const strings = ['Holdings statement', 'Stock Name', 'ISIN', 'Quantity', 'Closing price', 'Closing value', 'Infosys Limited'];
    const si = strings.map((s) => `<si><t>${s}</t></si>`).join('');
    const sheet = `<worksheet><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c></row>
      <row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" t="s"><v>2</v></c><c r="C3" t="s"><v>3</v></c><c r="D3" t="s"><v>4</v></c><c r="E3" t="s"><v>5</v></c></row>
      <row r="4"><c r="A4" t="s"><v>6</v></c><c r="B4" t="inlineStr"><is><t>INE009A01021</t></is></c><c r="C4"><v>12</v></c><c r="D4"><v>1500.5</v></c><c r="E4"><v>18006</v></c></row>
    </sheetData></worksheet>`;
    const buf = await zip({ 'xl/sharedStrings.xml': `<sst>${si}</sst>`, 'xl/worksheets/sheet1.xml': sheet });
    const rows = gridToHoldings(await parseXLSX(buf));
    expect(rows).toEqual([{ label: 'Infosys Limited', isin: 'INE009A01021', qty: 12, value: 18006, price: 1500.5 }]);
  });
});

describe('screenshot text', () => {
  it('Kite-style blocks with labels', () => {
    const text = `Holdings (3)
Invested 1,20,000.00   Current 1,35,500.00
Qty. 10 • Avg. 1,500.00
HDFCBANK          +1,505.00
Invested 15,000.00    LTP 1,650.50
Qty. 200 • Avg. 120.00
IRFC              +4,000.00
Invested 24,000    LTP 140.00
Qty. 50 • Avg 2,400
RELIANCE          +2,250.00
LTP 2,445.00`;
    const rows = parseScreenshotText(text, index);
    expect(rows.map((r) => r.label)).toEqual(['HDFCBANK', 'IRFC', 'RELIANCE']);
    // qty sits on the line ABOVE the symbol in Kite; value = qty × LTP
    expect(rows[0]).toMatchObject({ qty: 10, price: 1650.5, value: 16505, guessed: false });
    expect(rows[1]).toMatchObject({ qty: 200, price: 140, value: 28000 });
    expect(rows[2]).toMatchObject({ qty: 50, price: 2445, value: 122250 });
  });
  it('Groww-style rows with company names and shares', () => {
    const text = `Stocks
Reliance Industries      ₹28,500.00
10 shares · Avg. ₹2,400.00     +18.75%
HDFC Bank               ₹16,505.00
10 shares · Avg. ₹1,500.00     +10.03%`;
    const rows = parseScreenshotText(text, index);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ qty: 10, value: 28500, guessed: true });
    expect(rows[1]).toMatchObject({ qty: 10, value: 16505 });
  });
  it('undoes a misread rupee sign using Indian digit grouping', () => {
    expect(repairRupees('328,500.00')).toBe('28,500.00'); // ₹28,500 read as 3…
    expect(repairRupees('¥1,30,931.00')).toBe('1,30,931.00'); // valid lakh grouping kept
    expect(repairRupees('%18,006.00')).toBe('18,006.00');
    expect(repairRupees('Avg. 3410.00 on a 21,750.00 screen')).toBe('Avg. 410.00 on a 21,750.00 screen');
    expect(repairRupees('+18.75%')).toBe('+18.75%');
    expect(repairRupees('3MINDIA 2,400.00')).toBe('3MINDIA 2,400.00');
  });

  // Real Tesseract output for a Groww-style screen (two page-segmentation modes).
  const autoMode = `Holdings\nCurrent value\n\n¥1,30,931.00\n\nReliance Industries\n10 shares - Avg. 2,400.00\n\nInfosys\n12 shares - Avg. 1,450.00\n\nITC\n50 shares - Avg. ¥410.00\n\nZomato\n60 shares - Avg. 3180.00\n\nCoal India\n30 shares - Avg. 390.00\n\n328,500.00\n+18.75%\n\n318,006.00\n+3.48%\n\n321,750.00\n+6.10%\n\n314,400.00\n+33.33%\n\n12,075.00\n+3.21%\n`;
  const sparseMode = `Holdings\n\nCurrent value\n\n¥1,30,931.00\n\nReliance Industries\n\n%28,500.00\n\n10 shares - Avg. 2,400.00\n\n+18.75%\n\nInfosys\n\n%18,006.00\n\n12 shares\n\n- Avg. 1,450.00\n\n+3.48%\n\nITC\n\n21,750.00\n\n50 shares\n\n- Avg. 3410.00\n\n+6.10%\n\nZomato\n\n314,400.00\n\n60 shares\n\n+33.33%\n\n- Avg. 180.00\n\nCoal India\n\n12,075.00\n\n30 shares - Avg. 390.00\n\n+3.21%\n`;

  it('picks the reading whose values agree with qty × avg price', () => {
    const rows = bestReading([autoMode, sparseMode], index);
    expect(rows.map((r) => [r.label, r.qty, r.value])).toEqual([
      ['RELIANCE', 10, 28500],
      ['INFY', 12, 18006],
      ['ITC', 50, 21750],
      ['ETERNAL', 60, 14400],
      ['COALINDIA', 30, 12075],
    ]);
    expect(rows.every((r) => plausible(r))).toBe(true);
  });

  // Real Tesseract output for a Kite dark-mode screen. In "auto" mode the
  // right-hand column (P&L, LTP) is dumped after all the stocks.
  const kiteAuto = `Holdings (5)\n\nQty. 10 + Avg. 1,500.00\nHDFCBANK\nInvested 15,000.00\n\nQty. 200 « Avg. 120.00\nIRFC\nInvested 24,000.00\n\nQty. 100 « Avg. 230.50\nONGC\nInvested 23,050.00\n\nQty. 50 « Avg. 380.00\nTATAPOWER\nInvested 19,000.00\n\nQty. 12 « Avg. 1,610.00\nSUNPHARMA\nInvested 19,320.00\n\n+1,505.00\nLTP 1,650.50\n\n+4,000.00\nLTP 140.00\n\n+1,470.00\nLTP 245.20\n\n+1,515.00\nLTP 410.30\n\n+2,044.80\nLTP 1,780.40\n`;
  const kiteSparse = `Holdings (5)\n\nQty. 10 + Avg. 1,500.00\n\nHDFCBANK\n\n+1,505.00\n\nInvested 15,000.00\n\nLTP 1,650.50\n\nQty. 200 « Avg. 120.00\n\nIRFC\n\n+4,000.00\n\nLTP 140.00\n\nInvested 24,000.00\n\nQty. 100 « Avg. 230.50\n\nONGC\n\n+1,470.00\n\nInvested 23,050.00\n\nLTP 245.20\n\nQty. 50 + Avg. 380.00\n\nTATAPOWER\n\n+1,515.00\n\nInvested 19,000.00\n\nLTP 410.30\n\nQty. 12 + Avg. 1,610.00\n\nSUNPHARMA\n\n+2,044.80\n\nInvested 19,320.00\n\nLTP 1,780.40\n`;

  it('never mistakes the invested amount for current value, and ignores a dumped LTP column', () => {
    const auto = parseScreenshotText(kiteAuto, index);
    expect(auto.map((r) => r.value)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it('reads Kite values as qty × LTP from the better reading', () => {
    const rows = bestReading([kiteAuto, kiteSparse], index);
    expect(rows.map((r) => [r.label, r.qty, r.value, r.source])).toEqual([
      ['HDFCBANK', 10, 16505, 'price'],
      ['IRFC', 200, 28000, 'price'],
      ['ONGC', 100, 24520, 'price'],
      ['TATAPOWER', 50, 20515, 'price'],
      ['SUNPHARMA', 12, 21364.8, 'price'],
    ]);
  });

  it('falls back to invested + P&L when no price is shown', () => {
    const [row] = parseScreenshotText('HDFCBANK\nQty. 10\nInvested 15,000.00   +1,505.00', index);
    expect(row).toMatchObject({ value: 16505, source: 'pnl' });
    const [loss] = parseScreenshotText('IRFC\nQty. 200\nInvested 24,000.00   -2,000.00', index);
    expect(loss).toMatchObject({ value: 22000, source: 'pnl' });
  });

  it('flags a value that disagrees with qty × avg price', () => {
    expect(plausible({ label: 'X', qty: 60, avg: 180, value: 314_400 })).toBe(false); // ₹ misread as 3
    expect(plausible({ label: 'X', qty: 60, avg: 180, value: 14_400 })).toBe(true);
    expect(plausible({ label: 'X', qty: 60, value: 14_400 })).toBeNull(); // nothing to check against
  });

  it('ignores screen chrome words', () => {
    expect(parseScreenshotText('Holdings\nPositions\nTotal returns\nCurrent value', index)).toEqual([]);
  });
});
