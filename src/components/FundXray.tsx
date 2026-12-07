/**
 * Home hero panel: a real fund, opened up. Its sector split fills in beside
 * the market's, then its biggest holdings grow in. Switching fund morphs the
 * bars to the new portfolio. Data is baked by scripts/pipeline/build-hero.mjs
 * so the home page never loads the full holdings bundle.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import sample from '../data/hero-sample.json';
import { formatDate, formatNumber } from '../lib/format';

const SECTOR_COLOR: Record<string, string> = {
  Financial: 'var(--series-1)',
  Technology: 'var(--series-5)',
  Industrials: 'var(--series-3)',
  'Consumer Discretionary': 'var(--series-7)',
  'Energy & Utilities': 'var(--series-8)',
  Materials: 'var(--series-2)',
  Healthcare: 'var(--series-6)',
  'Consumer Staples': 'var(--series-4)',
  'Real Estate': 'var(--ink-muted)',
  Diversified: 'var(--hairline-strong)',
};

const EASE = [0.16, 1, 0.3, 1] as const;

type Seg = { sector: string; pct: number };

function StackedBar({ segs, label, delay, animate }: { segs: Seg[]; label: string; delay: number; animate: boolean }) {
  return (
    <div className="xr-bar-row">
      <span className="xr-bar-label">{label}</span>
      <div className="xr-bar" role="img" aria-label={`${label}: ${segs.filter((s) => s.pct >= 1).map((s) => `${s.sector} ${formatNumber(s.pct, 0)}%`).join(', ')}`}>
        <motion.div
          className="xr-bar-fill"
          initial={animate ? { clipPath: 'inset(0 100% 0 0)' } : false}
          animate={{ clipPath: 'inset(0 0% 0 0)' }}
          transition={{ duration: 0.9, delay, ease: EASE }}
        >
          {segs.map((s) => (
            <motion.span
              key={s.sector}
              className="xr-seg"
              style={{ background: SECTOR_COLOR[s.sector] ?? 'var(--hairline)' }}
              initial={false}
              animate={{ width: `${s.pct}%` }}
              transition={{ duration: 0.55, ease: EASE }}
            />
          ))}
        </motion.div>
        {animate && (
          // the "look inside" sweep: one pass, then gone
          <motion.span
            className="xr-scan"
            initial={{ left: '0%', opacity: 1 }}
            animate={{ left: '100%', opacity: 0 }}
            transition={{ duration: 0.9, delay, ease: EASE, opacity: { delay: delay + 0.75, duration: 0.25 } }}
            aria-hidden
          />
        )}
      </div>
    </div>
  );
}

export function FundXray() {
  const reduce = useReducedMotion() ?? false;
  const [i, setI] = useState(0);
  const [touched, setTouched] = useState(false);
  const fund = sample.funds[i];
  const market = sample.market;

  // the fund bar as a share of the whole fund; cash and unplaced holdings last
  const fundSegs: Seg[] = [...fund.sectors, { sector: 'Cash & other', pct: fund.other }];
  const marketSegs: Seg[] = fund.sectors.map((s) => ({
    sector: s.sector,
    pct: (market.weights as Record<string, number>)[s.sector] ?? 0,
  }));

  // the fund's main sectors (and any big market sector it skips), largest first
  const legend = [...fund.sectors]
    .map((s) => ({ ...s, market: (market.weights as Record<string, number>)[s.sector] ?? 0 }))
    .filter((s) => s.pct >= 3 || s.market >= 5)
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 5);
  const maxTop = Math.max(...fund.top.map((t) => t.pct), 1);
  const first = !touched && !reduce;

  return (
    <aside className="xr card" aria-label="A sample fund, opened up">
      <div className="xr-tabs" role="tablist" aria-label="Sample fund">
        {sample.funds.map((f, n) => (
          <button
            key={f.code}
            role="tab"
            aria-selected={n === i}
            className={`xr-tab${n === i ? ' active' : ''}`}
            onClick={() => {
              setTouched(true);
              setI(n);
            }}
          >
            {n === i && (
              <motion.span layoutId="xr-tab-bg" className="xr-tab-bg" transition={{ duration: reduce ? 0 : 0.3, ease: EASE }} />
            )}
            <span className="xr-tab-text" title={f.short}>{f.tab}</span>
          </button>
        ))}
      </div>

      <div className="xr-head">
        <strong>{fund.short}, opened up</strong>
        <span className="muted">
          {fund.category} fund, portfolio as of {formatDate(fund.asOf)}
        </span>
      </div>

      <StackedBar segs={fundSegs} label="This fund" delay={0.15} animate={first} />
      <StackedBar segs={marketSegs} label={market.index} delay={0.45} animate={first} />

      <ul className="xr-legend">
        {legend.map((s) => (
          <li key={s.sector}>
            <i style={{ background: SECTOR_COLOR[s.sector] }} />
            <span className="xr-legend-name">{s.sector}</span>
            <span className="num">{formatNumber(s.pct, 0)}%</span>
            <span className="num muted">vs {formatNumber(s.market, 0)}%</span>
          </li>
        ))}
      </ul>

      <div className="xr-top">
        <span className="xr-sub">Biggest holdings</span>
        {fund.top.map((t, n) => (
          // keyed by rank, so switching fund morphs each bar instead of replacing it
          <div key={n} className="xr-top-row">
            <span className="xr-top-name">{t.name}</span>
            <span className="xr-top-track">
              <motion.span
                className="xr-top-fill"
                style={{ background: SECTOR_COLOR[t.sector] ?? 'var(--indigo)' }}
                initial={first ? { width: 0 } : false}
                animate={{ width: `${(t.pct / maxTop) * 100}%` }}
                transition={{ duration: 0.6, delay: first ? 0.9 + n * 0.07 : 0, ease: EASE }}
              />
            </span>
            <span className="num xr-top-pct">{formatNumber(t.pct, 1)}%</span>
          </div>
        ))}
      </div>

      <Link to={`/fund/${fund.code}`} className="xr-link">
        See everything about {fund.short}
      </Link>
    </aside>
  );
}
