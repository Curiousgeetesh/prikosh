import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs Netlify Function, no types
import { num, rowFromGooglePage } from '../../netlify/functions/market-indices.mjs';

// Fragments copied from https://www.google.com/finance/quote/NIFTY_50:INDEXNSE
// (2026-12-04). If Google changes its page, this is the test that should fail.
const PAGE = [
  `AF_initDataCallback({key: 'ds:2', hash: '6', data:[[[["/m/04t5sp",["NIFTY_50","INDEXNSE"],"NIFTY 50",1,null,[25648.5,-21.5,-0.08375536,2,2,3],null,25670,null,null,null,[1796292079],"Asia/Calcutta",19800]]]]});`,
  `AF_initDataCallback({key: 'ds:8', hash: '10', data:[[[[null,["NIFTY_50","INDEXNSE"]],null,25779.85,"/m/04t5sp",25480.75,25820,25648.5,2,-21.5,2]]]});`,
  `AF_initDataCallback({key: 'ds:11', hash: '13', data:[[[["NIFTY_50","INDEXNSE"],"/m/04t5sp",null,[[[1],[` +
    [
      [11, 4, 23960.6],
      [11, 26, 25884.5],
      [11, 27, 25607.2],
      [11, 30, 25700.1],
      [12, 1, 25690.0],
      [12, 2, 25670],
      [12, 3, 25648.5],
    ]
      .map(([m, d, v]) => `[[2026,${m},${d},15,30,null,null,[19800]],[${v},0,0,2,2,2]]`)
      .join(',') +
    `]]]]]]});`,
].join('\n');

describe('market-indices: Google Finance fallback', () => {
  it('reads the quote, day range and anchors from the embedded data', () => {
    const row = rowFromGooglePage('NIFTY 50', 'NIFTY_50', PAGE);
    expect(row).toMatchObject({
      index: 'NIFTY 50',
      last: 25648.5,
      variation: -21.5,
      open: 25779.85,
      low: 25480.75,
      high: 25820,
      previousClose: 25670,
      previousDayVal: 25670,
    });
    expect(row.percentChange).toBeCloseTo(-0.0838, 3);
    // the session is 03-Dec, so "previous day" must be 02-Dec, not the session itself
    expect(row.previousDay).toBe('02-Dec-2026');
    expect(row.oneWeekAgo).toBe('26-Nov-2026');
    expect(row.oneWeekAgoVal).toBe(25884.5);
    expect(row.date30dAgo).toBe('04-Nov-2026');
    expect(row.oneMonthAgoVal).toBe(23960.6);
  });

  it('returns null when the quote is missing', () => {
    expect(rowFromGooglePage('NIFTY 50', 'NIFTY_50', '<html>consent page</html>')).toBeNull();
  });

  it('keeps a missing anchor missing instead of turning it into 0', () => {
    // a page without the month of daily closes: 5D/1M must stay unknown,
    // or the desk would show a change measured against zero
    const quoteOnly = PAGE.split('\n').slice(0, 2).join('\n');
    const row = rowFromGooglePage('NIFTY 50', 'NIFTY_50', quoteOnly);
    expect(row.oneWeekAgoVal).toBeNull();
    expect(row.oneMonthAgoVal).toBeNull();
    expect([num(null), num(undefined), num(''), num('-'), num('1,234.5'), num(0)]).toEqual([null, null, null, null, 1234.5, 0]);
  });
});
