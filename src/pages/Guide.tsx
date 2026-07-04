import { motion } from 'framer-motion';
import { EXPLAIN } from '../lib/explain';
import { PageHeader } from '../components/ui';
import { useTitle } from '../hooks/useTitle';

interface Entry {
  term: string;
  k: keyof typeof EXPLAIN;
  more?: string;
}

const SECTIONS: { title: string; intro: string; entries: Entry[] }[] = [
  {
    title: 'Reading returns',
    intro: 'Different return numbers answer different questions. Know which question each one answers before comparing funds on it.',
    entries: [
      { term: 'NAV', k: 'nav', more: 'A ₹500 NAV fund is not “costlier” than a ₹50 one — only the growth rate matters, not the sticker price.' },
      { term: 'Absolute return', k: 'absoluteReturn' },
      { term: 'CAGR', k: 'cagr', more: 'Use it to compare anything held for more than a year — it strips out the effect of time.' },
      { term: 'Trailing return', k: 'trailingReturn', more: 'A great 1-year trailing number often just means the market rallied recently. Look at longer windows too.' },
      { term: 'Calendar-year return', k: 'calendarReturn' },
      { term: 'Rolling returns', k: 'rollingReturn', more: 'The single most under-rated chart on a fund page. A fund whose worst 5-year window still made money is a very different animal from one that occasionally lost.' },
      { term: 'XIRR', k: 'xirr', more: 'For SIPs, XIRR is the only honest number — plain CAGR ignores that your money went in bit by bit.' },
    ],
  },
  {
    title: 'Reading risk',
    intro: 'Return tells you what you got; risk tells you what you went through to get it. Two funds with the same return can be wildly different rides.',
    entries: [
      { term: 'Volatility (standard deviation)', k: 'volatility', more: 'Equity funds typically sit between 10% and 20%. Higher isn’t bad by itself — it must be paid for with higher returns.' },
      { term: 'Sharpe ratio', k: 'sharpe', more: 'Below 0.5 is weak, around 1 is good, above 1.5 is excellent for an Indian equity fund over 3 years.' },
      { term: 'Sortino ratio', k: 'sortino' },
      { term: 'Maximum drawdown', k: 'maxDrawdown', more: 'Ask yourself honestly: if my ₹10 lakh became ₹6 lakh on paper, would I stay invested? That is what this number tests.' },
      { term: 'Beta', k: 'beta' },
      { term: 'Alpha', k: 'alpha', more: 'For index funds alpha should be ~0. For active funds, a consistently negative alpha means you are paying fees for underperformance.' },
      { term: 'Upside / downside capture', k: 'upCapture', more: 'The dream combination: catches most of the rallies (high upside) and misses part of the crashes (low downside).' },
      { term: 'Risk-free rate', k: 'riskFreeRate' },
    ],
  },
  {
    title: 'Costs and structure',
    intro: 'Costs are the only part of a fund’s future you can know in advance. Take them seriously.',
    entries: [
      { term: 'Expense ratio', k: 'expenseRatio', more: 'On a ₹10 lakh corpus, a 1% higher expense ratio quietly costs about ₹10,000 every year — always prefer the Direct plan of the same fund.' },
      { term: 'AUM (fund size)', k: 'aum' },
      { term: 'Exit load', k: 'exitLoad' },
      { term: 'Benchmark', k: 'benchmark' },
      { term: 'Fund rating', k: 'fundRating' },
      { term: 'Riskometer', k: 'riskLevel' },
    ],
  },
  {
    title: 'Ways to invest and withdraw',
    intro: 'The same fund behaves differently depending on how the money goes in and comes out.',
    entries: [
      { term: 'SIP', k: 'sip' },
      { term: 'Step-up SIP', k: 'stepUpSip', more: 'A ₹10,000 SIP stepped up 10% yearly invests ~2× more over 15 years than a flat one — and typically ends far ahead.' },
      { term: 'SWP', k: 'swp', more: 'Popular with retirees: withdrawals count as redemptions, so they are taxed as capital gains — usually gentler than interest income at slab.' },
      { term: 'Lumpsum', k: 'lumpsum' },
      { term: 'Portfolio overlap', k: 'overlap', more: 'Owning three funds that all hold the same ten banks is one bet wearing three costumes. Check overlap before adding a “different” fund.' },
    ],
  },
];

export default function Guide() {
  useTitle('Plain-words guide');
  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <PageHeader
        eyebrow="Plain-words guide"
        title="Every number on this dashboard, in one line each"
        sub="The same one-liners Explain mode shows in place, collected here — with a little extra context where it helps. No formulas required; the goal is knowing what a number is telling you when you see it."
      />
      {SECTIONS.map((s, si) => (
        <motion.section
          key={s.title}
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-40px' }}
          transition={{ duration: 0.45, delay: si === 0 ? 0.1 : 0 }}
          style={{ marginBottom: 34 }}
        >
          <h2 style={{ fontSize: 21, marginBottom: 6 }}>{s.title}</h2>
          <p className="muted" style={{ fontSize: 14, marginBottom: 16, maxWidth: '64ch' }}>
            {s.intro}
          </p>
          <div style={{ display: 'grid', gap: 10 }}>
            {s.entries.map((e) => (
              <div key={e.term} className="card" style={{ padding: '14px 18px' }}>
                <h3 style={{ fontSize: 15, marginBottom: 4 }}>{e.term}</h3>
                <p style={{ fontSize: 14, color: 'var(--ink-secondary)' }}>{EXPLAIN[e.k]}</p>
                {e.more && (
                  <p
                    style={{
                      fontSize: 13,
                      color: 'var(--marigold-ink)',
                      marginTop: 8,
                      paddingLeft: 10,
                      borderLeft: '2px solid var(--marigold)',
                    }}
                  >
                    {e.more}
                  </p>
                )}
              </div>
            ))}
          </div>
        </motion.section>
      ))}
    </div>
  );
}
