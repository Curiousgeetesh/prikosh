/**
 * Golden tests for the analytics engine — every formula tested against
 * hand-computable cases. `npm test` must pass before any release.
 */
import { describe, expect, it } from 'vitest';
import {
  cagr,
  calendarYearReturns,
  navOnOrBefore,
  portfolioOverlap,
  requiredSIP,
  riskMetrics,
  rollingReturns,
  simulateLumpsum,
  simulateSIP,
  simulateSWP,
  trailingReturns,
  xirr,
  type NavPoint,
} from './analytics';

/** Synthetic series: NAV grows exactly 1% per month for `months` months. */
function steadySeries(months: number, startNav = 10): NavPoint[] {
  const out: NavPoint[] = [];
  let nav = startNav;
  for (let m = 0; m <= months; m++) {
    // ~21 trading points per month for realism
    for (let d = 0; d < 21; d++) {
      out.push({ date: new Date(2015, m, 1 + d), nav });
    }
    nav *= 1.01;
  }
  return out;
}

describe('cagr', () => {
  it('doubles in 2 years → 41.42%', () => {
    expect(cagr(100, 200, 2)).toBeCloseTo(41.4214, 3);
  });
  it('flat → 0%', () => {
    expect(cagr(100, 100, 5)).toBeCloseTo(0, 6);
  });
});

describe('xirr', () => {
  it('matches a single-flow CAGR exactly', () => {
    const r = xirr([
      { date: new Date(2020, 0, 1), amount: -100_000 },
      { date: new Date(2023, 0, 1), amount: 150_000 },
    ]);
    // (1.5)^(1/3) - 1, small deviation only from the 365.25-day year
    expect(r).toBeCloseTo(14.47, 1);
  });
  it('returns NaN when all flows point the same way', () => {
    expect(
      xirr([
        { date: new Date(2020, 0, 1), amount: -1 },
        { date: new Date(2021, 0, 1), amount: -1 },
      ]),
    ).toBeNaN();
  });
  it('handles a loss-making stream', () => {
    const r = xirr([
      { date: new Date(2020, 0, 1), amount: -100_000 },
      { date: new Date(2022, 0, 1), amount: 64_000 },
    ]);
    expect(r).toBeCloseTo(-20, 0); // 0.8^2 = 0.64
  });
});

describe('navOnOrBefore', () => {
  const series = steadySeries(12);
  it('finds the latest point on or before a date', () => {
    const p = navOnOrBefore(series, new Date(2015, 3, 15));
    expect(p).not.toBeNull();
    expect(p!.date.getTime()).toBeLessThanOrEqual(new Date(2015, 3, 15).getTime());
  });
  it('returns null before the series starts', () => {
    expect(navOnOrBefore(series, new Date(2014, 0, 1))).toBeNull();
  });
});

describe('trailingReturns', () => {
  it('1% monthly compounding shows ~12.68% over a year', () => {
    const t = trailingReturns(steadySeries(30));
    const oneY = t.find((x) => x.label === '1Y');
    expect(oneY).toBeDefined();
    expect(oneY!.value).toBeGreaterThan(11.5);
    expect(oneY!.value).toBeLessThan(13.5);
  });
});

describe('calendarYearReturns', () => {
  it('flags only the incomplete year as partial', () => {
    const years = calendarYearReturns(steadySeries(30)); // ends mid-2017
    expect(years.filter((y) => y.partial)).toHaveLength(1);
    expect(years[years.length - 1].partial).toBe(true);
  });
});

describe('rollingReturns', () => {
  it('a steady compounding fund has near-identical min and max windows', () => {
    const r = rollingReturns(steadySeries(60), 1);
    expect(r).not.toBeNull();
    expect(r!.max - r!.min).toBeLessThan(1.5);
    expect(r!.positivePct).toBe(100);
  });
  it('refuses when history is shorter than the window', () => {
    expect(rollingReturns(steadySeries(10), 3)).toBeNull();
  });
});

describe('riskMetrics', () => {
  it('a monotonic fund has ~zero volatility-driven drawdown', () => {
    const r = riskMetrics(steadySeries(48), 3, 6);
    expect(r).not.toBeNull();
    expect(r!.maxDrawdown).toBeCloseTo(0, 5);
    expect(r!.currentDrawdown).toBeCloseTo(0, 5);
  });
});

describe('simulateSIP', () => {
  it('on a flat NAV: value equals invested, XIRR ~0', () => {
    const flat: NavPoint[] = [];
    for (let m = 0; m < 36; m++)
      for (let d = 0; d < 20; d++) flat.push({ date: new Date(2020, m, 1 + d), nav: 25 });
    const r = simulateSIP(flat, 10_000, new Date(2020, 0, 1), new Date(2022, 10, 15));
    expect(r).not.toBeNull();
    expect(r!.finalValue).toBeCloseTo(r!.invested, 4);
    expect(Math.abs(r!.xirr)).toBeLessThan(0.05);
  });
  it('counts instalments correctly across the window', () => {
    const r = simulateSIP(steadySeries(30), 5_000, new Date(2015, 0, 1), new Date(2016, 0, 1));
    expect(r!.instalments).toBe(13); // both endpoints inclusive, monthly
  });
});

describe('simulateSWP', () => {
  it('flags exhaustion when withdrawals outrun the corpus', () => {
    const flat: NavPoint[] = [];
    for (let m = 0; m < 36; m++)
      for (let d = 0; d < 20; d++) flat.push({ date: new Date(2020, m, 1 + d), nav: 10 });
    const r = simulateSWP(flat, 100_000, 20_000, new Date(2020, 0, 1), new Date(2022, 11, 1));
    expect(r).not.toBeNull();
    expect(r!.exhausted).toBe(true);
    expect(r!.totalWithdrawn).toBeCloseTo(100_000, 0);
  });
});

describe('simulateLumpsum', () => {
  it('round-trips invested amount at flat NAV', () => {
    const flat: NavPoint[] = [];
    for (let m = 0; m < 24; m++)
      for (let d = 0; d < 20; d++) flat.push({ date: new Date(2020, m, 1 + d), nav: 50 });
    const r = simulateLumpsum(flat, 200_000, new Date(2020, 1, 1), new Date(2021, 6, 1));
    expect(r!.finalValue).toBeCloseTo(200_000, 4);
  });
});

describe('requiredSIP', () => {
  it('recovers the target when simulated forward', () => {
    const target = 1_00_00_000;
    const sip = requiredSIP(target, 15, 12, 0);
    // FV of `sip`/month at 1% monthly for 180 months should hit the target
    let fv = 0;
    for (let m = 0; m < 180; m++) fv = (fv + sip) * (1 + 0.12 / 12);
    expect(fv).toBeCloseTo(target, -2);
  });
});

describe('portfolioOverlap', () => {
  it('sums the min weight over shared stocks', () => {
    const r = portfolioOverlap(
      [
        { name: 'HDFC Bank Ltd', isin: 'hdfc-bank-ltd', weight: 5 },
        { name: 'Infosys Ltd', isin: 'infosys-ltd', weight: 3 },
      ],
      [
        { name: 'HDFC Bank Ltd', isin: 'hdfc-bank-ltd', weight: 4 },
        { name: 'TCS Ltd', isin: 'tcs-ltd', weight: 2 },
      ],
    );
    expect(r.overlapPct).toBeCloseTo(4, 6);
    expect(r.commonCount).toBe(1);
    expect(r.onlyA).toHaveLength(1);
    expect(r.onlyB).toHaveLength(1);
  });

  it('matches across sources by normalised name when ids differ', () => {
    const r = portfolioOverlap(
      [{ name: 'HDFC Bank Ltd', isin: 'hdfc-bank-ltd', weight: 5 }],
      [{ name: 'HDFC Bank Limited', isin: 'INE040A01034', weight: 4 }],
    );
    expect(r.commonCount).toBe(1);
    expect(r.overlapPct).toBeCloseTo(4, 6);
  });

  it('classifies tiers at the documented boundaries', () => {
    const mk = (w: number) => [{ name: 'X', isin: 'x', weight: w }];
    expect(portfolioOverlap(mk(10), mk(10)).tier).toBe('low');
    expect(portfolioOverlap(mk(30), mk(30)).tier).toBe('moderate');
    expect(portfolioOverlap(mk(70), mk(70)).tier).toBe('significant');
    expect(portfolioOverlap(mk(85), mk(85)).tier).toBe('extreme');
  });
});
