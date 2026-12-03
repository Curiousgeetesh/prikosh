import { describe, expect, it } from 'vitest';
import { parseCasText } from './casImport';
import { itemsToLines } from './pdfText';

const ISIN_MAP = {
  INF879O01027: 122639, // Parag Parikh Flexi Cap - Direct Growth
  INF209K01YN0: 119551, // made-up code for the KFintech/ABSL rows
  INF109K016L0: 120586,
};

// CAMS detailed CAS: scheme header, transactions, then a labelled closing line.
const CAMS = `Consolidated Account Statement
01-Jun-2026 To 30-Nov-2026
Folio No: 12345678 / 90   PAN: ABCDE1234F   KYC: OK  PAN: OK
B92Z-Parag Parikh Flexi Cap Fund - Direct Plan Growth - ISIN: INF879O01027(Advisor: DIRECT) Registrar : CAMS
Opening Unit Balance: 1,000.000
05-Jun-2026   Systematic Investment (1)   10,000.00   112.360   89.0000   1,112.360
05-Jul-2026   Systematic Investment (2)   10,000.00   110.011   90.9000   1,222.371
Closing Unit Balance: 1,222.371   NAV on 30-Nov-2026: INR 96.5098   Total Cost Value: 1,05,000.00   Market Value on 30-Nov-2026: INR 1,17,970.79
Folio No: 55555555   PAN: ABCDE1234F
B92Z-Parag Parikh Flexi Cap Fund - Direct Plan Growth - ISIN: INF879O01027(Advisor: DIRECT) Registrar : CAMS
Closing Unit Balance: 100.000   NAV on 30-Nov-2026: INR 96.5098   Market Value on 30-Nov-2026: INR 9,650.98`.split('\n');

// KFintech-style: "Valuation on" instead of "Market Value on".
const KFIN = `Folio No: 1040123456   PAN: ABCDE1234F
Aditya Birla Sun Life Flexi Cap Fund - Growth-Direct Plan - ISIN: INF209K01YN0   Registrar : KFINTECH
Closing Unit Balance: 52.104   NAV on 30-Nov-2026: INR 1,920.55   Valuation on 30-Nov-2026: INR 1,00,068.34`.split('\n');

// NSDL/CDSL depository CAS: table rows for shares and for MF folios.
const NSDL = `NSDL Consolidated Account Statement   as on 30-Nov-2026
Equity Shares
ISIN   Company Name   Shares   Market Price   Value
INE040A01034   HDFC BANK LIMITED   50   1,780.40   89,020.00
INE009A01021   INFOSYS LIMITED   20   1,620.15   32,403.00
Mutual Fund Folios
ISIN   Scheme   Folio No.   Units   NAV   Value   Unrealised
INF109K016L0   ICICI Prudential Bluechip Fund - Direct Growth   9876543/21   250.500   112.4500   28,168.73   3,168.73
INF000Z99999   Some Unlisted Scheme - Direct Growth   1111   10.000   15.0000   150.00   0.00
Summary of holdings
INE040A01034   HDFC BANK LIMITED   50   1,780.40   89,020.00`.split('\n');

describe('parseCasText', () => {
  it('reads CAMS labelled figures and adds folios of the same scheme', () => {
    const r = parseCasText(CAMS, ISIN_MAP);
    expect(r.funds).toHaveLength(1);
    expect(r.funds[0]).toMatchObject({
      isin: 'INF879O01027',
      code: 122639,
      label: 'Parag Parikh Flexi Cap Fund - Direct Plan Growth',
      nav: 96.5098,
      value: 127621.77,
    });
    expect(r.funds[0].units).toBeCloseTo(1322.371, 3);
    expect(r.stocks).toHaveLength(0);
  });

  it('reads KFintech "Valuation on"', () => {
    const r = parseCasText(KFIN, ISIN_MAP);
    expect(r.funds[0]).toMatchObject({ code: 119551, value: 100068.34, nav: 1920.55, units: 52.104 });
    expect(r.funds[0].label).toMatch(/^Aditya Birla Sun Life Flexi Cap Fund/);
  });

  it('reads depository tables: shares and funds, summary repeats counted once', () => {
    const r = parseCasText(NSDL, ISIN_MAP);
    expect(r.asOf).toBe('30-Nov-2026');
    expect(r.stocks.map((s) => [s.isin, s.qty, s.value])).toEqual([
      ['INE040A01034', 50, 89020],
      ['INE009A01021', 20, 32403],
    ]);
    expect(r.stocks[0].label).toBe('HDFC BANK LIMITED');
    expect(r.funds).toEqual([
      expect.objectContaining({ isin: 'INF109K016L0', code: 120586, units: 250.5, nav: 112.45, value: 28168.73 }),
      expect.objectContaining({ isin: 'INF000Z99999', code: null, value: 150 }),
    ]);
    expect(r.funds[0].label).toBe('ICICI Prudential Bluechip Fund - Direct Growth');
  });

  it('keeps a holding it cannot value, with no value', () => {
    const r = parseCasText(['INF879O01027   Parag Parikh Flexi Cap Fund   see page 4'], ISIN_MAP);
    expect(r.funds[0]).toMatchObject({ code: 122639, value: undefined });
  });
});

describe('itemsToLines', () => {
  it('groups text runs into lines by baseline, top to bottom, left to right', () => {
    const at = (s: string, x: number, y: number, width = s.length * 5) => ({ str: s, transform: [1, 0, 0, 1, x, y], width });
    const lines = itemsToLines([
      at('Value', 300, 700),
      at('ISIN', 10, 700),
      at('INE040A01034', 10, 680.5),
      at('89,020.00', 300, 681),
      at('HDFC', 90, 680), // 20pt after the ISIN: a column gap
      at('BANK', 112, 680), // 2pt after HDFC: a word gap
    ]);
    expect(lines).toEqual(['ISIN   Value', 'INE040A01034   HDFC BANK   89,020.00']);
  });
});
