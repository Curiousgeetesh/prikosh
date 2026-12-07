/**
 * Hidden commission check: a regular plan is the same portfolio as its
 * direct twin with a distributor's commission taken out of the NAV every
 * day. The gap is measured, not estimated: the direct plan's 3-year return
 * minus the regular plan's, from both NAV histories.
 */
import { useQueries, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { getFund } from '../../lib/api';
import { trailingReturns } from '../../lib/analytics';
import { loadSchemeIndex } from '../../lib/searchIndex';
import { findDirectTwin } from '../../lib/portfolio';
import { formatINRCompact, formatNumber, tidySchemeName } from '../../lib/format';
import type { PortfolioLive } from '../../hooks/usePortfolioLive';
import { Explain, Skeleton } from '../ui';

/** growth assumed for the 10-year figure; stated beside it */
const ASSUMED_GROWTH = 10;

function cagrFor(series: { date: Date; nav: number }[] | undefined): { pct: number; label: string } | null {
  if (!series) return null;
  const t = trailingReturns(series);
  const pick = t.find((r) => r.label === '3Y') ?? t.find((r) => r.label === '1Y');
  return pick ? { pct: pick.value, label: pick.label === '3Y' ? '3 years' : '1 year' } : null;
}

/** The commission numbers, shared by this section and the page's summary. */
export function useCommission(live: PortfolioLive) {
  const regular = live.positions.filter((x) => x.fund.plan === 'regular');
  const { data: schemes } = useQuery({
    queryKey: ['scheme-index'],
    queryFn: loadSchemeIndex,
    enabled: regular.length > 0,
    staleTime: Infinity,
  });
  const pairs = regular.map((x) => {
    const official = schemes?.find((s) => s.schemeCode === x.fund.code)?.schemeName ?? x.fund.name;
    return { x, twin: schemes ? findDirectTwin(official, schemes) : null };
  });
  const histories = useQueries({
    queries: pairs.flatMap(({ x, twin }) => [
      { queryKey: ['fund', x.fund.code], queryFn: () => getFund(x.fund.code), staleTime: 30 * 60 * 1000 },
      {
        queryKey: ['fund', twin?.schemeCode],
        queryFn: () => getFund(twin!.schemeCode),
        enabled: !!twin,
        staleTime: 30 * 60 * 1000,
      },
    ]),
  });
  const rows = pairs.map(({ x, twin }, i) => {
    const reg = cagrFor(histories[i * 2]?.data?.series);
    const dir = cagrFor(histories[i * 2 + 1]?.data?.series);
    const gap = reg && dir && reg.label === dir.label ? dir.pct - reg.pct : null;
    return { x, twin, reg, dir, gap, loading: histories[i * 2]?.isLoading || histories[i * 2 + 1]?.isLoading };
  });
  const yearly = rows.reduce((a, r) => a + (r.gap !== null && r.gap > 0 ? (r.x.value * r.gap) / 100 : 0), 0);
  const tenYears = rows.reduce((a, r) => {
    if (r.gap === null || r.gap <= 0) return a;
    const g = ASSUMED_GROWTH / 100;
    return a + r.x.value * ((1 + g) ** 10 - (1 + g - r.gap / 100) ** 10);
  }, 0);
  return { regular, schemes, rows, yearly, tenYears, loading: rows.some((r) => r.loading) };
}

export function CommissionCheck({ live }: { live: PortfolioLive }) {
  const { regular, schemes, rows, yearly, tenYears } = useCommission(live);

  if (regular.length === 0) {
    return (
      <section id="pf-commission" className="card card-pad pf-ok" style={{ marginBottom: 20 }}>
        <h2 style={{ fontSize: 19, display: 'flex', alignItems: 'center', gap: 8 }}>
          <CheckCircle2 size={18} className="gain" /> No hidden commissions
        </h2>
        <p className="muted" style={{ marginTop: 6 }}>
          Every fund here is a direct plan, so no distributor commission is taken out of your returns.
        </p>
      </section>
    );
  }

  return (
    <section id="pf-commission" className="card card-pad pf-alert" style={{ marginBottom: 20 }}>
      <h2 style={{ fontSize: 19 }}>
        {regular.length} regular plan{regular.length === 1 ? '' : 's'}: commission is coming out of your returns
      </h2>
      <p style={{ marginTop: 6, color: 'var(--ink-secondary)', maxWidth: '72ch' }}>
        A regular plan holds exactly the same stocks as its direct plan; the difference is a distributor’s commission
        taken from the NAV every day. Measured on real NAVs, it is costing you about{' '}
        <strong className="loss">{formatINRCompact(yearly)} a year</strong> at today’s value, and about{' '}
        <strong className="loss">{formatINRCompact(tenYears)}</strong> over 10 years if markets grow {ASSUMED_GROWTH}% a
        year.
      </p>
      <div className="table-wrap" style={{ marginTop: 12 }}>
        <table className="data">
          <thead>
            <tr>
              <th>Your regular plan</th>
              <th>Same fund, direct plan</th>
              <th className="r">Return a year, regular vs direct</th>
              <th className="r">Gap</th>
              <th className="r">Cost a year</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.x.fund.isin}>
                <td>{tidySchemeName(r.x.fund.name)}</td>
                <td>
                  {r.twin ? (
                    <Link to={`/fund/${r.twin.schemeCode}`}>{tidySchemeName(r.twin.schemeName)}</Link>
                  ) : schemes ? (
                    <span className="muted">No direct plan found</span>
                  ) : (
                    <Skeleton h={14} w={160} />
                  )}
                </td>
                <td className="r mono">
                  {r.loading ? (
                    <Skeleton h={14} w={90} style={{ marginLeft: 'auto' }} />
                  ) : r.reg && r.dir ? (
                    `${formatNumber(r.reg.pct, 2)}% vs ${formatNumber(r.dir.pct, 2)}%`
                  ) : (
                    '-'
                  )}
                </td>
                <td className="r mono loss">{r.gap !== null ? `${formatNumber(r.gap, 2)}%` : '-'}</td>
                <td className="r mono loss">{r.gap !== null && r.gap > 0 ? formatINRCompact((r.x.value * r.gap) / 100) : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Explain text="Moving from regular to direct is a sale and a new purchase, so exit load and capital-gains tax can apply. Units held over a year in equity funds may fall inside your tax-free ₹1.25 lakh (see the tax section below)." />
    </section>
  );
}
