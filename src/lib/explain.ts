/**
 * The Explain layer — Kosh's signature.
 *
 * Every metric on the dashboard has a one-line, plain-language explanation.
 * With Explain mode on, these appear under the numbers everywhere.
 * Written for someone seeing the term for the first time; no jargon,
 * no hedging, one sentence each.
 */

export const EXPLAIN: Record<string, string> = {
  nav: 'The price of one unit of the fund — you buy and sell at this price.',
  aum: 'Total money the fund manages — bigger means more trusted, but very big can slow down small-cap funds.',
  expenseRatio: 'The yearly fee the fund quietly deducts from your returns — lower means more stays with you.',
  absoluteReturn: 'Plain growth of your money over the period — ₹100 becoming ₹120 is a 20% absolute return.',
  cagr: 'The steady per-year rate your money grew at — as if the journey had no ups and downs.',
  trailingReturn: 'Growth measured from a past date to today — one single window, so recent luck can flatter it.',
  calendarReturn: 'What the fund did in each January-to-December year — good for spotting strong and weak years.',
  rollingReturn: 'Returns for every possible start date, not just one — the honest test of how consistent a fund is.',
  rollingPositive: 'Out of all possible start dates, how often you would have ended with a profit.',
  xirr: 'Your personal yearly return, counting exactly when each rupee went in or came out — the right measure for SIPs.',
  volatility: 'How much the fund swings around its own average — higher means a bumpier ride on the way to returns.',
  sharpe: 'Return earned per unit of risk taken — above 1 is good; between two similar funds, prefer the higher Sharpe.',
  sortino: 'Like Sharpe, but only counts the downward swings — because nobody minds volatility that goes up.',
  maxDrawdown: 'The deepest fall from a peak the fund has seen — the worst-case dip a real investor sat through.',
  currentDrawdown: 'How far the fund is below its own all-time high right now — 0% means it is at a fresh peak.',
  beta: 'How strongly the fund moves when the market moves — 1 means in step, above 1 amplifies, below 1 cushions.',
  alpha: 'What the fund manager added beyond what the market alone would have given — the skill premium.',
  rSquared: 'How closely the fund tracks its benchmark — near 1 means the benchmark explains most of its moves.',
  upCapture: 'In months the market rose, how much of that rise the fund caught — above 100% means it rose more.',
  downCapture: 'In months the market fell, how much of the fall the fund took — below 100% means it fell less.',
  riskFreeRate: 'What you could earn with almost no risk (like a government bond) — the bar a fund must clear.',
  sip: 'Investing a fixed amount every month, regardless of market mood — you buy more units when prices are low.',
  stepUpSip: 'A SIP you raise every year as your income grows — small yearly increases compound into a much larger corpus.',
  swp: 'The reverse of a SIP — you withdraw a fixed amount monthly while the rest stays invested and keeps growing.',
  lumpsum: 'Investing the full amount in one go — works best when you have time to ride out the swings.',
  overlap: 'How much two funds hold the same stocks — high overlap means you are not as diversified as you think.',
  sectorAllocation: 'How the fund spreads its money across industries — heavy concentration in one sector adds risk.',
  exitLoad: 'A small charge for leaving the fund too early — check the period before you redeem.',
  benchmark: 'The index the fund is measured against — beating it is the whole point of paying an active manager.',
  fundRating: 'A third-party score of past risk-adjusted performance — a starting point, not a verdict.',
  riskLevel: 'SEBI’s riskometer label for the scheme — where it sits between low and very high risk.',
  goalSip: 'Works backwards from your target: how much you must invest monthly to reach that amount in time.',
};

export type ExplainKey = keyof typeof EXPLAIN;
