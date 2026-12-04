/**
 * "What if I switch?": move money from one of the user's funds into another
 * fund and compare the sector mix before and after, against the market.
 * Nothing changes until the user presses Apply.
 */
import { forwardRef, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowRight, ArrowUp, Check, Repeat, X } from 'lucide-react';
import { getHoldings } from '../../lib/api';
import {
  assessConcentration,
  computeExposure,
  type ConcentrationLevel,
  type ExposureFundInput,
  type ExposureResult,
  type ExposureStockInput,
  type StockIndex,
} from '../../lib/exposure';
import { formatINRCompact, formatNumber, tidySchemeName } from '../../lib/format';
import { FundSearchBox } from '../FundSearchBox';
import { Explain } from '../ui';

export interface SimFund extends ExposureFundInput {
  id: string;
  code: number;
}

export interface SwitchTarget {
  code: number;
  name: string;
}

const LEVEL_COLOR: Record<ConcentrationLevel, string> = {
  'very-high': 'var(--loss)',
  high: 'var(--loss)',
  watch: 'var(--marigold-ink)',
  balanced: 'var(--ink)',
};

export const SwitchSimulator = forwardRef<
  HTMLDivElement,
  {
    funds: SimFund[];
    stocks: ExposureStockInput[];
    current: ExposureResult;
    index: StockIndex;
    target: SwitchTarget | null;
    onTarget: (t: SwitchTarget | null) => void;
    onApply: (fromId: string, to: SwitchTarget, amount: number) => void;
  }
>(function SwitchSimulator({ funds, stocks, current, index, target, onTarget, onApply }, ref) {
  // default "from": the fund with the most of the user's heaviest sector
  const before = useMemo(() => assessConcentration(current, index.market.weights), [current, index]);
  const heavy = before.flagged[0];
  const defaultFrom = useMemo(() => {
    if (!heavy) return funds[0]?.id ?? '';
    const share = (f: SimFund) =>
      (f.holdings ?? []).filter((h) => h.sector === heavy.sector).reduce((a, h) => a + h.weight, 0) * f.amount;
    return [...funds].sort((a, b) => share(b) - share(a))[0]?.id ?? '';
  }, [funds, heavy]);

  const [fromId, setFromId] = useState('');
  const from = funds.find((f) => f.id === (fromId || defaultFrom)) ?? null;
  const [amountInput, setAmountInput] = useState<number | null>(null);
  const amount = Math.min(amountInput ?? from?.amount ?? 0, from?.amount ?? 0);

  const { data: targetHoldings, isLoading, isError } = useQuery({
    queryKey: ['holdings', target?.code],
    queryFn: () => getHoldings(target!.code),
    enabled: !!target,
    staleTime: 24 * 60 * 60 * 1000,
    retry: 1,
  });

  const after = useMemo(() => {
    if (!from || !target || !targetHoldings?.holdings || amount <= 0) return null;
    const moved: ExposureFundInput[] = funds.flatMap((f) =>
      f.id === from.id ? (f.amount - amount > 0 ? [{ ...f, amount: f.amount - amount }] : []) : [f],
    );
    const existing = moved.findIndex((f) => (f as SimFund).code === target.code);
    if (existing >= 0) moved[existing] = { ...moved[existing], amount: moved[existing].amount + amount };
    else moved.push({ label: tidySchemeName(target.name), amount, holdings: targetHoldings.holdings });
    const result = computeExposure(moved, stocks);
    return assessConcentration(result, index.market.weights);
  }, [from, target, targetHoldings, amount, funds, stocks, index]);

  // biggest moves first; only sectors that matter to this portfolio or the market
  const rows = useMemo(() => {
    if (!after) return [];
    const was = new Map(before.sectors.map((s) => [s.sector, s]));
    return after.sectors
      .map((s) => ({ ...s, was: was.get(s.sector)?.pct ?? 0, wasLevel: was.get(s.sector)?.level ?? 'balanced' }))
      .filter((s) => Math.abs(s.pct - s.was) >= 0.3 || s.level !== 'balanced' || s.wasLevel !== 'balanced')
      .sort((a, b) => Math.abs(b.pct - b.was) - Math.abs(a.pct - a.was))
      .slice(0, 6);
  }, [after, before]);

  const headline = useMemo(() => {
    if (!after || !heavy) return null;
    const now = after.sectors.find((s) => s.sector === heavy.sector);
    if (!now) return null;
    const delta = now.pct - heavy.pct;
    const verb = delta < -0.05 ? 'drops' : delta > 0.05 ? 'rises' : 'stays';
    // sectors this switch would push into "high" that aren't high today
    const wasHigh = new Set(before.flagged.filter((s) => s.level !== 'watch').map((s) => s.sector));
    const newlyHigh = after.flagged.filter((s) => s.level !== 'watch' && !wasHigh.has(s.sector));
    return (
      <>
        <strong>{heavy.sector}</strong> {verb} from {formatNumber(heavy.pct, 1)}% to{' '}
        <strong style={{ color: LEVEL_COLOR[now.level] }}>{formatNumber(now.pct, 1)}%</strong> (market{' '}
        {formatNumber(heavy.marketPct, 1)}%).{' '}
        {newlyHigh.length > 0 ? (
          <span style={{ color: 'var(--marigold-ink)' }}>
            But {newlyHigh.map((s) => `${s.sector} goes to ${formatNumber(s.pct, 1)}% (market ${formatNumber(s.marketPct, 1)}%)`).join(' and ')}
            : try moving less.
          </span>
        ) : after.flagged.length < before.flagged.length ? (
          `Sectors above the market: ${before.flagged.length} → ${after.flagged.length}.`
        ) : (
          ''
        )}
      </>
    );
  }, [after, before, heavy]);

  if (funds.length === 0) return null;

  return (
    <div ref={ref} className="card xray-sim">
      <h3 className="xray-h3">
        <Repeat size={16} /> What if I switch?
      </h3>
      <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
        Move money from one of your funds into another and see how your sector mix would change. Nothing changes until
        you apply it.
      </p>

      <div className="xray-sim-pick">
        <label className="xray-sim-field">
          <span className="muted">Move from</span>
          <select
            className="select"
            value={from?.id ?? ''}
            onChange={(e) => {
              setFromId(e.target.value);
              setAmountInput(null);
            }}
          >
            {funds.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label} · {formatINRCompact(f.amount)}
              </option>
            ))}
          </select>
        </label>
        <label className="xray-sim-field xray-sim-amount">
          <span className="muted">Amount (₹)</span>
          <input
            className="input"
            type="number"
            min="0"
            max={from?.amount}
            value={amount || ''}
            onChange={(e) => setAmountInput(Number(e.target.value))}
          />
        </label>
        <div className="xray-sim-field xray-sim-to">
          <span className="muted">Into</span>
          {target ? (
            <button className="btn btn-ghost xray-picked" onClick={() => onTarget(null)} title="Pick another fund">
              <span>{tidySchemeName(target.name)}</span>
              <X size={14} />
            </button>
          ) : (
            <FundSearchBox compact placeholder="Search the fund to move into…" onSelect={(code, name) => onTarget({ code, name })} />
          )}
        </div>
      </div>

      {target && isLoading && <p className="muted" style={{ marginTop: 12, fontSize: 13 }}>Opening up that fund…</p>}
      {target && (isError || (targetHoldings && !targetHoldings.holdings)) && (
        <p className="xray-error" style={{ marginTop: 12 }}>
          PriKosh doesn’t have that fund’s portfolio, so it can’t show the effect. Try another fund.
        </p>
      )}

      {after && from && target && (
        <div style={{ marginTop: 14 }}>
          {headline && <p style={{ fontSize: 13.5, marginBottom: 10 }}>{headline}</p>}
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Sector</th>
                  <th className="r">Now</th>
                  <th className="r">After</th>
                  <th className="r">Market</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const d = s.pct - s.was;
                  return (
                    <tr key={s.sector}>
                      <td>{s.sector}</td>
                      <td className="r mono" style={{ color: LEVEL_COLOR[s.wasLevel] }}>
                        {formatNumber(s.was, 1)}%
                      </td>
                      <td className="r mono" style={{ color: LEVEL_COLOR[s.level] }}>
                        {formatNumber(s.pct, 1)}%{' '}
                        {Math.abs(d) >= 0.05 &&
                          (d < 0 ? <ArrowDown size={12} aria-label="down" /> : <ArrowUp size={12} aria-label="up" />)}
                      </td>
                      <td className="r mono muted">{formatNumber(s.marketPct, 1)}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="xray-review-foot">
            <button className="btn btn-primary" onClick={() => onApply(from.id, target, amount)}>
              <Check size={15} /> Apply: {formatINRCompact(amount)} <ArrowRight size={13} /> {tidySchemeName(target.name)}
            </button>
          </div>
          <Explain k="switchSim" />
        </div>
      )}
    </div>
  );
});
