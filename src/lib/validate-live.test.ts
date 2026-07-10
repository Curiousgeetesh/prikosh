/**
 * Live cross-validation - the anti-hallucination gate.
 *
 * Recomputes trailing returns from raw MFAPI NAV history using our own
 * analytics and compares them with Kuvera's independently published numbers
 * for a spread of real funds (equity, small cap, index, hybrid). If our math,
 * parsing, ordering or date handling drifts, this fails.
 *
 * Needs network:  npm run validate
 */
import { describe, expect, it } from 'vitest';
import { getFund } from './api';
import { trailingReturns } from './analytics';

const FUNDS: { label: string; schemeCode: number; kuveraCode: string }[] = [
  { label: 'Parag Parikh Flexi Cap (equity)', schemeCode: 122639, kuveraCode: 'PP001ZG-GR' },
  { label: 'quant Small Cap (volatile equity)', schemeCode: 120828, kuveraCode: 'QUIBDG-GR' },
  { label: 'HDFC Mid Cap (large history)', schemeCode: 118989, kuveraCode: 'MCOGT-GR' },
  { label: 'UTI Nifty 50 Index (passive)', schemeCode: 120716, kuveraCode: 'UTNID2-GR' },
];

// Kuvera computes as of its own value date, which can trail ours by a
// business day or two; on a volatile fund that alone moves a 1y number
// by tens of bps. These tolerances catch real defects (sign errors,
// off-by-a-year windows, bad parsing) without flaking on timing noise.
const TOL_1Y = 1.5;
const TOL_3Y = 0.8;

describe.each(FUNDS)('$label', ({ schemeCode, kuveraCode }) => {
  it('our computed returns match Kuvera’s published returns', async () => {
    const [fund, kuveraRes] = await Promise.all([
      getFund(schemeCode),
      fetch(`https://api.kuvera.in/mf/api/v5/fund_schemes/${kuveraCode}.json`).then((r) =>
        r.json(),
      ),
    ]);
    const published = kuveraRes[0]?.returns;
    expect(published, 'Kuvera should publish returns for this fund').toBeTruthy();

    const ours = trailingReturns(fund.series);
    const oneY = ours.find((t) => t.label === '1Y')?.value;
    const threeY = ours.find((t) => t.label === '3Y')?.value;

    expect(oneY, '1y computable').toBeDefined();
    expect(Math.abs(oneY! - published.year_1), `1y: ours ${oneY} vs published ${published.year_1}`).toBeLessThan(TOL_1Y);

    if (threeY !== undefined && published.year_3) {
      expect(
        Math.abs(threeY - published.year_3),
        `3y: ours ${threeY} vs published ${published.year_3}`,
      ).toBeLessThan(TOL_3Y);
    }
  }, 60_000);
});
