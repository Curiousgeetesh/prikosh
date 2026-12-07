/**
 * Golden tests for the exposure map: stock matching, look-through math,
 * concentration vs market and sector ideas.
 */
import { describe, expect, it } from 'vitest';
import stocksFile from '../data/stocks.json';
import {
  assessConcentration,
  buildStockIndex,
  cleanTicker,
  computeExposure,
  fundsLeaningInto,
  matchStock,
  searchStocks,
  sectorLevel,
  type StockMasterFile,
} from './exposure';
import type { BundledHoldingsFile } from './api';

const mini: StockMasterFile = {
  generatedAt: '2026-11-10',
  sectors: ['Financial', 'Technology', 'Energy & Utilities'],
  market: { index: 'Nifty 500', proxy: 'x', asOf: null, weights: { Financial: 30, Technology: 13, 'Energy & Utilities': 10 } },
  aliases: { PAYTM: 'PAYTM' },
  stocks: [
    ['HDFCBANK', 'HDFC Bank Ltd', 'INE040A01034', 0],
    ['HDFCLIFE', 'HDFC Life Insurance Company Ltd', 'INE795G01014', 0],
    ['TCS', 'Tata Consultancy Services Ltd', 'INE467B01029', 1],
    ['PAYTM', 'One 97 Communications Ltd', 'INE982J01020', 1],
    ['RELIANCE', 'Reliance Industries Ltd', 'INE002A01018', 2],
    ['TINYCO', 'Tiny Co Limited', 'INE000000001', -1],
  ],
};
const idx = buildStockIndex(mini);

describe('stock matching', () => {
  it('cleans broker ticker decorations', () => {
    expect(cleanTicker('NSE:RELIANCE')).toBe('RELIANCE');
    expect(cleanTicker('irfc-eq')).toBe('IRFC');
    expect(cleanTicker('TCS.NS')).toBe('TCS');
  });
  it('resolves symbol, ISIN, alias and name variants to one company', () => {
    expect(matchStock(idx, 'HDFCBANK')?.stock.name).toBe('HDFC Bank Ltd');
    expect(matchStock(idx, 'INE040A01034')?.how).toBe('isin');
    expect(matchStock(idx, 'HDFC Bank Limited')?.stock.symbol).toBe('HDFCBANK');
    expect(matchStock(idx, 'Paytm')?.stock.symbol).toBe('PAYTM');
    expect(matchStock(idx, 'Tata Consultancy')).toMatchObject({ how: 'prefix', stock: { symbol: 'TCS' } });
  });
  it('survives OCR damage but flags it as lower confidence', () => {
    const m = matchStock(idx, 'Reliance Industrles');
    expect(m?.stock.symbol).toBe('RELIANCE');
    expect(m?.confidence).toBeLessThan(1);
  });
  it('returns null for text that is not a company', () => {
    expect(matchStock(idx, 'Total investment')).toBeNull();
  });
  it('typeahead ranks exact symbol first', () => {
    expect(searchStocks(idx, 'hdfc')[0].symbol).toMatch(/^HDFC/);
    expect(searchStocks(idx, 'TCS')[0].symbol).toBe('TCS');
  });
});

describe('real stock master (src/data/stocks.json)', () => {
  const real = buildStockIndex(stocksFile as unknown as StockMasterFile);
  it('places popular retail stocks in the funds’ sector taxonomy', () => {
    expect(matchStock(real, 'HDFCBANK')?.stock.sector).toBe('Financial');
    expect(matchStock(real, 'IRFC')?.stock.sector).toBe('Financial');
    expect(matchStock(real, 'ONGC')?.stock.sector).toBe('Energy & Utilities');
    expect(matchStock(real, 'Zomato')?.stock.symbol).toBe('ETERNAL');
  });
  it('market weights cover ~100% of the Nifty 500', () => {
    const sum = Object.values(real.market.weights).reduce((a, b) => a + b, 0);
    expect(sum).toBeGreaterThan(98);
    expect(sum).toBeLessThan(101);
  });
});

describe('computeExposure', () => {
  const fund = {
    label: 'Fund A',
    amount: 100_000,
    holdings: [
      { name: 'HDFC Bank Ltd', weight: 10, sector: 'Financial', nature: 'EQUITY' },
      { name: 'TCS Ltd', weight: 30, sector: 'Technology', nature: 'EQUITY' },
      { name: 'Reliance Industries Ltd', weight: 40, sector: 'Energy & Utilities', nature: 'EQUITY' },
      { name: 'TREPS', weight: 20, sector: null as unknown as string, nature: 'CASH' },
    ],
  };
  const r = computeExposure([fund], [{ name: 'HDFC Bank Limited', sector: 'Financial', amount: 20_000 }]);

  it('looks through funds by amount × weight and ignores cash', () => {
    expect(r.total).toBe(120_000);
    expect(r.mapped).toBe(100_000); // 80k fund equity + 20k direct
  });
  it('merges a direct stock with the same company inside a fund', () => {
    const hdfc = r.stockRows.find((s) => s.name.startsWith('HDFC'));
    expect(hdfc?.value).toBe(30_000);
    expect(hdfc?.sources).toEqual(['Fund A', 'Direct stock']);
    expect(r.stockRows).toHaveLength(3);
  });
  it('reports shares of total and of looked-through equity', () => {
    const fin = r.sectorRows.find((s) => s.sector === 'Financial')!;
    expect(fin.pct).toBeCloseTo(25, 6); // 30k / 120k
    expect(fin.eqPct).toBeCloseTo(30, 6); // 30k / 100k
  });
  it('counts funds without a portfolio as unmapped', () => {
    const x = computeExposure([{ label: 'B', amount: 50_000, holdings: null }], []);
    expect(x.unmappedFunds).toBe(1);
    expect(x.mapped).toBe(0);
  });
});

describe('concentration vs market', () => {
  it('judges a sector relative to its market weight', () => {
    expect(sectorLevel(33, 30)).toBe('balanced'); // financials near market
    expect(sectorLevel(41, 30)).toBe('high'); // 1.37× market
    expect(sectorLevel(50, 30)).toBe('very-high'); // absolute cap
    expect(sectorLevel(12, 1)).toBe('high'); // small sector, big bet
    expect(sectorLevel(20, 1)).toBe('very-high');
  });
  it('flags heavy sectors and single stocks, and suggests light sectors', () => {
    const market = { Financial: 30, Technology: 13, Healthcare: 8, 'Energy & Utilities': 10 };
    const exposure = computeExposure(
      [],
      [
        { name: 'HDFC Bank', sector: 'Financial', amount: 60_000 },
        { name: 'ICICI Bank', sector: 'Financial', amount: 20_000 },
        { name: 'TCS', sector: 'Technology', amount: 20_000 },
      ],
    );
    const rep = assessConcentration(exposure, market);
    expect(rep.flagged[0]).toMatchObject({ sector: 'Financial', level: 'very-high' });
    expect(rep.stockFlags[0]).toMatchObject({ name: 'HDFC Bank', level: 'very-high' });
    expect(rep.explore.map((e) => e.sector)).toEqual(['Energy & Utilities', 'Healthcare']);
  });
  it('ignores unplaced stocks when comparing to the market', () => {
    const exposure = computeExposure(
      [],
      [
        { name: 'Tiny Co', sector: '', amount: 50_000 },
        { name: 'TCS', sector: 'Technology', amount: 50_000 },
      ],
    );
    const rep = assessConcentration(exposure, { Technology: 13 });
    expect(rep.sectors.find((s) => s.sector === 'Technology')?.pct).toBe(100);
  });
});

describe('fundsLeaningInto', () => {
  const bundle = {
    generatedAt: '',
    source: '',
    funds: {
      '1': { name: 'Pharma-tilt Flexi', amc: '', category: 'Flexi Cap', portfolioDate: null, holdings: [
        { name: 'Sun', weight: 12, sector: 'Healthcare', id: null, nature: 'EQUITY' },
        { name: 'Cipla', weight: 6, sector: 'Healthcare', id: null, nature: 'EQUITY' },
      ] },
      '2': { name: 'Arb', amc: '', category: 'Arbitrage', portfolioDate: null, holdings: [
        { name: 'Sun', weight: 40, sector: 'Healthcare', id: null, nature: 'EQUITY' },
      ] },
      '3': { name: 'Mild', amc: '', category: 'Large Cap', portfolioDate: null, holdings: [
        { name: 'Sun', weight: 5, sector: 'Healthcare', id: null, nature: 'EQUITY' },
      ] },
    },
  } as unknown as BundledHoldingsFile;
  it('ranks equity funds by their weight in the sector, skipping arbitrage and held funds', () => {
    expect(fundsLeaningInto('Healthcare', bundle).map((f) => f.code)).toEqual([1, 3]);
    expect(fundsLeaningInto('Healthcare', bundle, new Set([1])).map((f) => f.code)).toEqual([3]);
    expect(fundsLeaningInto('Healthcare', bundle)[0].weight).toBe(18);
  });
  it('skips funds that would deepen the sector the user is already heavy in', () => {
    const b = {
      generatedAt: '',
      source: '',
      funds: {
        '1': { name: 'Pharma but bank-heavy', amc: '', category: 'Flexi Cap', portfolioDate: null, holdings: [
          { name: 'Sun', weight: 20, sector: 'Healthcare', id: null, nature: 'EQUITY' },
          { name: 'HDFC Bank', weight: 40, sector: 'Financial', id: null, nature: 'EQUITY' },
        ] },
        '2': { name: 'Pharma, light on banks', amc: '', category: 'Flexi Cap', portfolioDate: null, holdings: [
          { name: 'Sun', weight: 10, sector: 'Healthcare', id: null, nature: 'EQUITY' },
          { name: 'HDFC Bank', weight: 12, sector: 'Financial', id: null, nature: 'EQUITY' },
        ] },
      },
    } as unknown as BundledHoldingsFile;
    const ideas = fundsLeaningInto('Healthcare', b, new Set(), 3, { sector: 'Financial', marketPct: 30 });
    expect(ideas).toEqual([
      { code: 2, name: 'Pharma, light on banks', category: 'Flexi Cap', weight: 10, heavyWeight: 12 },
    ]);
  });
});

describe('size and abroad mix', () => {
  it('splits looked-through equity into size buckets, overseas shares apart', async () => {
    const { computeExposure, isForeignHolding, FOREIGN } = await import('./exposure');
    expect(isForeignHolding('Alphabet Inc Forgn. Eq (GOOGL)')).toBe(true);
    expect(isForeignHolding('Amazon. com Inc. (USA) Forgn. Eq (AMZN)')).toBe(true);
    expect(isForeignHolding('Madras Fertilizers Ltd')).toBe(false);
    const caps: Record<string, string> = { 'HDFC Bank Ltd': 'Large', 'Dixon Technologies': 'Mid' };
    const r = computeExposure(
      [
        {
          label: 'F',
          amount: 1000,
          holdings: [
            { name: 'HDFC Bank Ltd', weight: 50, sector: 'Financial' },
            { name: 'Dixon Technologies', weight: 30, sector: 'Technology' },
            { name: 'Alphabet Inc Forgn. Eq (GOOGL)', weight: 20, sector: 'Technology' },
          ],
        },
      ],
      [],
      (n) => caps[n] ?? null,
    );
    const mix = Object.fromEntries(r.capRows.map((c) => [c.cap, Math.round(c.eqPct)]));
    expect(mix).toEqual({ Large: 50, Mid: 30, [FOREIGN]: 20 });
  });
});
