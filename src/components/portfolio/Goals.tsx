/**
 * Goals on the real portfolio: what each goal will cost by then (today's
 * price grown by inflation), what the share of the portfolio set aside for
 * it grows to at the chosen return, and the monthly SIP that closes any gap.
 * Goals are saved in this browser only.
 */
import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { requiredSIP } from '../../lib/analytics';
import { formatINRCompact, formatNumber } from '../../lib/format';
import type { PortfolioLive } from '../../hooks/usePortfolioLive';
import { Explain } from '../ui';

const KEY = 'prikosh.goals.v1';

interface Goal {
  id: string;
  name: string;
  /** cost in today's rupees */
  cost: number;
  years: number;
  /** % of the portfolio set aside for this goal */
  share: number;
}

const STARTER: Goal[] = [{ id: 'g1', name: 'Retirement', cost: 20_000_000, years: 20, share: 100 }];

function load(): Goal[] {
  try {
    const g = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Goal[] | null;
    return Array.isArray(g) && g.length ? g : STARTER;
  } catch {
    return STARTER;
  }
}

export function Goals({ live }: { live: PortfolioLive }) {
  const [goals, setGoals] = useState<Goal[]>(load);
  const [growth, setGrowth] = useState(11);
  const [inflation, setInflation] = useState(6);
  useEffect(() => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(goals));
    } catch {
      // storage unavailable: goals last for this visit
    }
  }, [goals]);

  const update = (id: string, patch: Partial<Goal>) => setGoals((gs) => gs.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  const shareUsed = goals.reduce((a, g) => a + g.share, 0);

  return (
    <section className="card card-pad" style={{ marginBottom: 20 }}>
      <h2 style={{ fontSize: 19 }}>Goals</h2>
      <p style={{ marginTop: 6, color: 'var(--ink-secondary)', maxWidth: '72ch', fontSize: 14 }}>
        Set aside part of today’s {formatINRCompact(live.total)} for each goal and see whether it gets there, and the
        monthly SIP that closes any gap.
      </p>

      <div className="goal-assume">
        <label>
          Growth a year
          <input className="input" type="number" min={1} max={20} step={0.5} value={growth} onChange={(e) => setGrowth(Number(e.target.value) || 0)} />
        </label>
        <label>
          Inflation
          <input className="input" type="number" min={0} max={12} step={0.5} value={inflation} onChange={(e) => setInflation(Number(e.target.value) || 0)} />
        </label>
        {Number.isFinite(live.xirr) && (
          <button className="btn btn-ghost" onClick={() => setGrowth(Math.round(Math.min(live.xirr, 15) * 2) / 2)}>
            Use my own return ({formatNumber(live.xirr, 1)}%)
          </button>
        )}
      </div>

      <div className="goal-list">
        {goals.map((g) => {
          const target = g.cost * (1 + inflation / 100) ** g.years;
          const set = (live.total * g.share) / 100;
          const grows = set * (1 + growth / 100) ** g.years;
          const gap = target - grows;
          const sip = gap > 0 && g.years > 0 ? requiredSIP(gap, g.years, growth) : 0;
          const pct = Math.min(100, (grows / target) * 100);
          return (
            <div key={g.id} className="goal card">
              <div className="goal-inputs">
                <input className="input goal-name" value={g.name} onChange={(e) => update(g.id, { name: e.target.value })} aria-label="Goal name" />
                <label>
                  Costs today (₹)
                  <input className="input" type="number" min={0} value={g.cost || ''} onChange={(e) => update(g.id, { cost: Number(e.target.value) })} />
                </label>
                <label>
                  In years
                  <input className="input" type="number" min={1} max={50} value={g.years || ''} onChange={(e) => update(g.id, { years: Number(e.target.value) })} />
                </label>
                <label>
                  Share of portfolio (%)
                  <input className="input" type="number" min={0} max={100} value={g.share} onChange={(e) => update(g.id, { share: Number(e.target.value) })} />
                </label>
                <button className="icon-btn" onClick={() => setGoals((gs) => gs.filter((x) => x.id !== g.id))} aria-label={`Remove ${g.name}`}>
                  <Trash2 size={15} />
                </button>
              </div>
              <div className="goal-track" aria-hidden>
                <span className={`goal-fill${gap <= 0 ? ' is-done' : ''}`} style={{ width: `${pct}%` }} />
              </div>
              <p className="goal-verdict">
                {gap <= 0 ? (
                  <>
                    <strong className="gain">On track.</strong> {formatINRCompact(set)} today grows to about {formatINRCompact(grows)},
                    above the {formatINRCompact(target)} it will cost in {g.years} years.
                  </>
                ) : (
                  <>
                    <strong>Short by {formatINRCompact(gap)}.</strong> It will cost about {formatINRCompact(target)} in {g.years} years;
                    {` ${formatINRCompact(set)}`} today grows to {formatINRCompact(grows)}. A SIP of{' '}
                    <strong>{formatINRCompact(sip)} a month</strong> closes the gap.
                  </>
                )}
              </p>
            </div>
          );
        })}
      </div>
      {shareUsed > 100 && <p className="xray-error">Shares add up to {shareUsed}%: the same money is being counted twice.</p>}
      <button
        className="btn btn-ghost"
        style={{ marginTop: 10 }}
        onClick={() => setGoals((gs) => [...gs, { id: `g${Date.now()}`, name: 'New goal', cost: 2_500_000, years: 10, share: 0 }])}
      >
        <Plus size={15} /> Add a goal
      </button>
      <Explain k="goalSip" />
    </section>
  );
}
