/**
 * "What if I'd chosen differently?": every rupee the statement shows going
 * in (and coming out), on the same dates, replayed into a Nifty 50 index
 * fund, a gold fund, a fixed deposit and PPF. Funds without full history on
 * the statement are left out of both sides.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { getFund } from '../../lib/api';
import { navOnOrBefore, type NavPoint } from '../../lib/analytics';
import { formatINRCompact, formatPercent } from '../../lib/format';
import { lotsFromTransactions, lotsMatch } from '../../lib/portfolio';
import type { PortfolioLive } from '../../hooks/usePortfolioLive';
import { Explain, Skeleton } from '../ui';

const NIFTY_INDEX_FUND = 120716; // UTI Nifty 50 Index Fund - Direct - Growth
const GOLD_FUND = 118663; // Nippon India Gold Savings Fund - Direct - Growth
const YEAR_MS = 365.25 * 86_400_000;

type Flow = { date: Date; amount: number }; // + money in, - money taken out

function replayInFund(flows: Flow[], series: NavPoint[] | undefined): number | null {
  if (!series?.length) return null;
  let units = 0;
  for (const f of flows) {
    const p = navOnOrBefore(series, f.date);
    if (!p) return null; // fund didn't exist yet on that date
    units += f.amount / p.nav;
  }
  return units * series[series.length - 1].nav;
}

function replayAtRate(flows: Flow[], ratePct: number, today: Date): number {
  return flows.reduce((a, f) => a + f.amount * (1 + ratePct / 100) ** ((today.getTime() - f.date.getTime()) / YEAR_MS), 0);
}

export function WhatIf({ live }: { live: PortfolioLive }) {
  const [fdRate, setFdRate] = useState(7);
  const ppfRate = 7.1;
  const nifty = useQuery({ queryKey: ['fund', NIFTY_INDEX_FUND], queryFn: () => getFund(NIFTY_INDEX_FUND), staleTime: 30 * 60 * 1000 });
  const gold = useQuery({ queryKey: ['fund', GOLD_FUND], queryFn: () => getFund(GOLD_FUND), staleTime: 30 * 60 * 1000 });

  const included = live.positions.filter((x) => {
    const { open } = lotsFromTransactions(x.fund.transactions);
    return x.fund.transactions.length > 0 && lotsMatch(x.fund, open);
  });
  if (included.length === 0) return null;
  const flows: Flow[] = included
    .flatMap((x) => x.fund.transactions.map((t) => ({ date: new Date(t.date), amount: t.amount })))
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  const today = new Date();
  const actual = included.reduce((a, x) => a + x.value, 0);
  const putIn = flows.reduce((a, f) => a + Math.max(0, f.amount), 0);

  const rows = [
    { label: 'What you actually hold', value: actual, you: true },
    { label: 'Nifty 50 index fund', value: replayInFund(flows, nifty.data?.series), loading: nifty.isLoading },
    { label: 'Gold fund', value: replayInFund(flows, gold.data?.series), loading: gold.isLoading },
    { label: `Fixed deposit at ${fdRate}%`, value: replayAtRate(flows, fdRate, today) },
    { label: `PPF at ${ppfRate}%`, value: replayAtRate(flows, ppfRate, today) },
  ];
  const max = Math.max(...rows.map((r) => r.value ?? 0), 1);

  return (
    <section className="card card-pad" style={{ marginBottom: 20 }}>
      <h2 style={{ fontSize: 19 }}>What if you’d chosen differently?</h2>
      <p style={{ marginTop: 6, color: 'var(--ink-secondary)', maxWidth: '72ch', fontSize: 14 }}>
        The same {formatINRCompact(putIn)} you put in, on the same dates (and any money you took out), placed somewhere
        else instead. Worth today:
      </p>
      <div className="wi-rows">
        {rows.map((r) => (
          <div key={r.label} className={`wi-row${r.you ? ' is-you' : ''}`}>
            <span className="wi-label">{r.label}</span>
            <span className="wi-track">
              {r.value !== null && (
                <motion.span
                  className="wi-fill"
                  initial={{ width: 0 }}
                  animate={{ width: `${(r.value / max) * 100}%` }}
                  transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
                />
              )}
            </span>
            <span className="wi-val num">
              {r.loading ? (
                <Skeleton h={14} w={70} />
              ) : r.value === null ? (
                <span className="muted">not available</span>
              ) : (
                <>
                  {formatINRCompact(r.value)}
                  {!r.you && actual > 0 && (
                    <span className={`wi-diff ${r.value > actual ? 'loss' : 'gain'}`}>
                      {formatPercent(((r.value - actual) / actual) * 100, 0, true)}
                    </span>
                  )}
                </>
              )}
            </span>
          </div>
        ))}
      </div>
      <label className="wi-rate">
        FD rate
        <input
          type="range"
          min={5}
          max={9}
          step={0.25}
          value={fdRate}
          onChange={(e) => setFdRate(Number(e.target.value))}
          aria-label="Fixed deposit interest rate"
        />
        <span className="num">{fdRate}%</span>
      </label>
      <Explain text="FD and PPF figures are before tax; FD interest is taxed every year at your slab, PPF is tax-free. Index and gold use real fund NAVs on each date. The difference beside each option is versus what you hold." />
    </section>
  );
}
