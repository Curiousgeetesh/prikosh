import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { X } from 'lucide-react';
import { useQueries } from '@tanstack/react-query';
import {
  DEFAULT_RISK_FREE,
  addMonthsClamped,
  navOnOrBefore,
  riskMetrics,
  rollingReturns,
  trailingReturns,
} from '../lib/analytics';
import { getFund } from '../lib/api';
import { formatNumber, formatPercent, tidySchemeName } from '../lib/format';
import { FundSearchBox } from '../components/FundSearchBox';
import { SERIES_VARS, LegendChip, TimeLineChart } from '../components/charts';
import { EmptyState, Explain, PageHeader, Section, Signed } from '../components/ui';
import { useTitle } from '../hooks/useTitle';

const MAX_FUNDS = 4;
const REBASE_RANGES = [
  { label: '1Y', months: 12 },
  { label: '3Y', months: 36 },
  { label: '5Y', months: 60 },
  { label: 'Common max', months: 0 },
] as const;

export default function Compare() {
  useTitle('Compare funds');
  const [params, setParams] = useSearchParams();
  const codes = useMemo(
    () =>
      (params.get('funds') ?? '')
        .split(',')
        .map(Number)
        .filter((n) => Number.isFinite(n) && n > 0)
        .slice(0, MAX_FUNDS),
    [params],
  );
  const [range, setRange] = useState<(typeof REBASE_RANGES)[number]['label']>('3Y');
  const [riskFree, setRiskFree] = useState(DEFAULT_RISK_FREE);

  const queries = useQueries({
    queries: codes.map((code) => ({
      queryKey: ['fund', code],
      queryFn: () => getFund(code),
      staleTime: 60 * 60 * 1000,
      retry: 2,
    })),
  });
  const funds = queries.map((q) => q.data).filter((f) => f !== undefined);
  const loading = queries.some((q) => q.isLoading);

  const setCodes = (next: number[]) =>
    setParams(next.length ? { funds: next.join(',') } : {});

  const rebased = useMemo(() => {
    if (funds.length === 0) return [];
    const months = REBASE_RANGES.find((r) => r.label === range)?.months ?? 0;
    // common window: latest common start … earliest common end
    const start = new Date(Math.max(...funds.map((f) => f.series[0].date.getTime())));
    const end = new Date(Math.min(...funds.map((f) => f.latest.date.getTime())));
    const from = months ? addMonthsClamped(end, -months) : start;
    const effFrom = from < start ? start : from;

    return funds.map((f, i) => {
      const base = navOnOrBefore(f.series, effFrom) ?? f.series[0];
      return {
        name: tidySchemeName(f.meta.schemeName).slice(0, 44),
        color: SERIES_VARS[i],
        points: f.series
          .filter((p) => p.date >= base.date && p.date <= end)
          .map((p) => ({ t: p.date.getTime(), v: (p.nav / base.nav) * 100 })),
      };
    });
  }, [funds, range]);

  const trailing = useMemo(() => funds.map((f) => trailingReturns(f.series)), [funds]);
  const risks = useMemo(
    () => funds.map((f) => riskMetrics(f.series, 3, riskFree)),
    [funds, riskFree],
  );
  const rollings = useMemo(() => funds.map((f) => rollingReturns(f.series, 3)), [funds]);

  const PERIODS = ['1Y', '3Y', '5Y', '10Y', 'Since launch'];

  return (
    <div className="page">
      <PageHeader
        eyebrow="Compare funds"
        title="Side by side, same yardstick"
        sub="Up to four funds on one rebased chart — every fund starts at 100 on the same day, so the lines are directly comparable — with returns, risk and consistency laid out underneath."
      />

      <div className="card card-pad" style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: codes.length < MAX_FUNDS ? 12 : 0 }}>
          {funds.map((f, i) => (
            <span
              key={f.meta.schemeCode}
              className="badge"
              style={{ fontSize: 13, padding: '6px 12px', gap: 8 }}
            >
              <span style={{ width: 9, height: 9, borderRadius: 3, background: SERIES_VARS[i] }} />
              {tidySchemeName(f.meta.schemeName).slice(0, 44)}
              <button
                aria-label={`Remove ${f.meta.schemeName}`}
                onClick={() => setCodes(codes.filter((c) => c !== f.meta.schemeCode))}
                style={{ display: 'inline-flex', color: 'var(--ink-muted)' }}
              >
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
        {codes.length < MAX_FUNDS && (
          <FundSearchBox
            compact
            placeholder={codes.length === 0 ? 'Add the first fund…' : 'Add another fund…'}
            onSelect={(code) => !codes.includes(code) && setCodes([...codes, code])}
          />
        )}
      </div>

      {codes.length === 0 && (
        <EmptyState
          title="Add two or more funds"
          body="Or jump in from the Category leaders page — the “Compare the leaders” button brings the top funds here pre-loaded."
          action={<Link to="/leaders" className="btn btn-primary">Browse category leaders</Link>}
        />
      )}

      {funds.length >= 1 && !loading && (
        <>
          <Section
            title="₹100, same day, every fund"
            sub="Each line is ₹100 invested on the first day both funds have data — where a line ends is what that ₹100 became."
            right={
              <div className="tabs">
                {REBASE_RANGES.map((r) => (
                  <button
                    key={r.label}
                    className={`tab${range === r.label ? ' active' : ''}`}
                    onClick={() => setRange(r.label)}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            }
          >
            <TimeLineChart series={rebased} valueKind="number" height={320} />
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 10 }}>
              {rebased.map((s) => (
                <LegendChip key={s.name} color={s.color}>
                  {s.name}
                </LegendChip>
              ))}
            </div>
          </Section>

          <Section title="Returns" explainKey="cagr">
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Fund</th>
                    {PERIODS.map((p) => (
                      <th key={p} className="r">
                        {p}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {funds.map((f, i) => (
                    <tr key={f.meta.schemeCode}>
                      <td>
                        <LegendChip color={SERIES_VARS[i]}>
                          <Link to={`/fund/${f.meta.schemeCode}`}>
                            {tidySchemeName(f.meta.schemeName).slice(0, 40)}
                          </Link>
                        </LegendChip>
                      </td>
                      {PERIODS.map((p) => {
                        const t = trailing[i]?.find((x) => x.label === p);
                        return (
                          <td key={p} className="r">
                            {t ? <Signed value={t.value}>{formatPercent(t.value, 1)}</Signed> : '—'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section
            title="Risk and consistency"
            sub="3-year window. Consistency is the share of all 3-year holding periods that ended in profit."
            right={
              <label style={{ fontSize: 12.5, color: 'var(--ink-secondary)', display: 'flex', gap: 6, alignItems: 'center' }}>
                Risk-free
                <input
                  className="input"
                  style={{ width: 68, padding: '5px 8px', fontSize: 13 }}
                  type="number"
                  step={0.25}
                  value={riskFree}
                  onChange={(e) => setRiskFree(Number(e.target.value) || 0)}
                />
                %
              </label>
            }
          >
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Fund</th>
                    <th className="r">Volatility</th>
                    <th className="r">Sharpe</th>
                    <th className="r">Sortino</th>
                    <th className="r">Worst fall</th>
                    <th className="r">3y windows in profit</th>
                  </tr>
                </thead>
                <tbody>
                  {funds.map((f, i) => {
                    const r = risks[i];
                    const roll = rollings[i];
                    return (
                      <tr key={f.meta.schemeCode}>
                        <td>
                          <LegendChip color={SERIES_VARS[i]}>
                            {tidySchemeName(f.meta.schemeName).slice(0, 40)}
                          </LegendChip>
                        </td>
                        <td className="r">{r ? formatPercent(r.volatility, 1) : '—'}</td>
                        <td className="r">{r ? formatNumber(r.sharpe) : '—'}</td>
                        <td className="r">{r ? formatNumber(r.sortino) : '—'}</td>
                        <td className="r">
                          {r ? <span className="loss">{formatPercent(r.maxDrawdown, 1)}</span> : '—'}
                        </td>
                        <td className="r">{roll ? formatPercent(roll.positivePct, 0) : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div style={{ marginTop: 8 }}>
              <Explain k="sharpe" />
              <Explain k="maxDrawdown" />
            </div>
          </Section>
        </>
      )}
    </div>
  );
}
