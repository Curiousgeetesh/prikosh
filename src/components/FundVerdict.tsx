/**
 * The fund page's answer first: three plain sentences a first-time investor
 * can read before any chart. How it has grown against similar funds, what
 * its worst fall felt like in rupees, and what it costs.
 */
import { formatINR, formatNumber } from '../lib/format';
import type { TrailingReturn } from '../lib/analytics';

export function FundVerdict({
  category,
  schemeName,
  trailing,
  categoryAvg,
  worstFall,
  expenseRatio,
}: {
  category: string;
  schemeName: string;
  trailing: TrailingReturn[];
  categoryAvg: { y3: number | null; y5: number | null } | null;
  worstFall: number | null;
  expenseRatio: number | null;
}) {
  const kind = category.replace(/^.*? - /, '').replace(/\bFund\b/i, '').trim().toLowerCase() || 'mutual';
  const y5 = trailing.find((t) => t.label === '5Y');
  const y3 = trailing.find((t) => t.label === '3Y');
  const pick = y5 && categoryAvg?.y5 != null ? { r: y5, avg: categoryAvg.y5, yrs: 5 } : y3 ? { r: y3, avg: categoryAvg?.y3 ?? null, yrs: 3 } : null;
  const regular = /\bregular\b/i.test(schemeName);

  let growth = `A ${kind} fund`;
  if (pick) {
    growth += ` that has grown ${formatNumber(pick.r.value, 1)}% a year over ${pick.yrs} years`;
    if (pick.avg !== null) {
      const diff = pick.r.value - pick.avg;
      growth +=
        Math.abs(diff) < 0.5
          ? `, about the same as similar funds (${formatNumber(pick.avg, 1)}%)`
          : diff > 0
            ? `, ahead of similar funds (${formatNumber(pick.avg, 1)}%)`
            : `, behind similar funds (${formatNumber(pick.avg, 1)}%)`;
    }
  } else {
    growth += ' with less than 3 years of history, so there’s little track record yet';
  }

  const fall =
    worstFall !== null && worstFall < -0.5
      ? ` At its worst in the last 3 years it fell ${formatNumber(Math.abs(worstFall), 0)}%: ₹1 lakh would have dipped to about ${formatINR(100000 * (1 + worstFall / 100))} before recovering.`
      : '';
  const cost =
    expenseRatio !== null
      ? ` It costs ${formatNumber(expenseRatio, 2)}% a year (${formatINR(expenseRatio * 1000)} on every ₹1 lakh)${regular ? ', including a distributor’s commission' : ''}.`
      : regular
        ? ' This is a regular plan, so part of its yearly fee is a distributor’s commission.'
        : '';

  return (
    <p className="fund-verdict">
      {growth}.{fall}
      {cost}
    </p>
  );
}
