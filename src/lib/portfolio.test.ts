import { describe, expect, it } from 'vitest';
import {
  financialYear,
  isEquityOriented,
  isLongTerm,
  lotsFromTransactions,
  portfolioXirr,
  position,
  type PortfolioFund,
} from './portfolio';

const tx = (date: string, amount: number, units: number, nav: number) => ({ date, description: '', amount, units, nav });

const FUND: PortfolioFund = {
  isin: 'INF000000001',
  code: 1,
  name: 'Test Flexi Cap Fund - Direct Plan - Growth',
  plan: 'direct',
  units: 150,
  transactions: [tx('2024-01-10', 10000, 100, 100), tx('2024-07-10', 6000, 50, 120)],
};

describe('lots', () => {
  it('sells the oldest units first and records the gain on them', () => {
    const { open, realised } = lotsFromTransactions([
      tx('2024-01-10', 10000, 100, 100),
      tx('2024-07-10', 6000, 50, 120),
      tx('2025-03-01', -15000, -120, 125),
    ]);
    expect(realised).toEqual([
      { saleDate: '2025-03-01', buyDate: '2024-01-10', units: 100, gain: 2500 },
      { saleDate: '2025-03-01', buyDate: '2024-07-10', units: 20, gain: 100 },
    ]);
    expect(open).toEqual([{ date: '2024-07-10', units: 30, nav: 120 }]);
  });
});

describe('position', () => {
  it('values units at the live NAV, costs them from the lots, and gives the day move', () => {
    const p = position(FUND, { nav: 130, date: new Date('2026-12-04'), previous: 128 });
    expect(p.value).toBe(19500);
    expect(p.invested).toBe(16000);
    expect(p.gain).toBe(3500);
    expect(p.dayChange).toBe(300);
  });

  it('prefers the printed cost, and leaves cost unknown when the lots do not add up', () => {
    expect(position({ ...FUND, costValue: 15500 }, { nav: 130, date: new Date(), previous: null }).invested).toBe(15500);
    const partial = position({ ...FUND, units: 400 }, { nav: 130, date: new Date(), previous: null });
    expect(partial.invested).toBeNull();
    expect(partial.gain).toBeNull();
  });

  it('XIRR uses every purchase and today’s value', () => {
    const p = position(FUND, { nav: 130, date: new Date('2026-01-10'), previous: null });
    const r = portfolioXirr([p], new Date('2026-01-10'));
    expect(r).toBeGreaterThan(9);
    expect(r).toBeLessThan(13);
  });
});

describe('tax helpers', () => {
  it('knows the Indian financial year', () => {
    expect(financialYear(new Date(2026, 11, 7)).label).toBe('FY 2026-27');
    expect(financialYear(new Date(2027, 1, 1)).label).toBe('FY 2026-27');
    expect(financialYear(new Date(2026, 2, 31)).label).toBe('FY 2025-26');
  });

  it('long term means held more than 12 months', () => {
    expect(isLongTerm('2025-12-07', new Date(2026, 11, 7))).toBe(false);
    expect(isLongTerm('2025-12-06', new Date(2026, 11, 7))).toBe(true);
  });

  it('classifies equity-oriented categories', () => {
    expect(isEquityOriented('Equity Scheme - Flexi Cap Fund')).toBe(true);
    expect(isEquityOriented('Equity Scheme - ELSS')).toBe(true);
    expect(isEquityOriented('Hybrid Scheme - Aggressive Hybrid Fund')).toBe(true);
    expect(isEquityOriented('Debt Scheme - Corporate Bond Fund')).toBe(false);
    expect(isEquityOriented('Other Scheme - FoF Overseas')).toBe(false);
    expect(isEquityOriented('Hybrid Scheme - Balanced Advantage')).toBe(false);
  });
});

describe('findDirectTwin', () => {
  const schemes = [
    { schemeCode: 122640, schemeName: 'Parag Parikh Flexi Cap Fund - Regular Plan - Growth' },
    { schemeCode: 122639, schemeName: 'Parag Parikh Flexi Cap Fund - Direct Plan - Growth' },
    { schemeCode: 153964, schemeName: 'Parag Parikh Flexi Cap Fund - Direct Plan - Monthly IDCW Payout' },
  ];
  it('matches the same scheme and option on the direct plan', async () => {
    const { findDirectTwin } = await import('./portfolio');
    expect(findDirectTwin('Parag Parikh Flexi Cap Fund - Regular Plan - Growth', schemes)?.schemeCode).toBe(122639);
    expect(findDirectTwin('Parag Parikh Flexi Cap Fund - Regular Plan Growth', schemes)?.schemeCode).toBe(122639);
    expect(findDirectTwin('Some Other Fund - Regular Plan - Growth', schemes)).toBeNull();
  });
});
