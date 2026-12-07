/**
 * Report card: plain facts about each fund held, each with a mark.
 * Returns are compared with the category average from the fund's own
 * factsheet (bundled funds); where there's no average, the fact is shown
 * without a mark rather than guessed.
 */
import { useQueries } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { getFactsheet, getFund, getKuveraMeta } from '../../lib/api';
import { riskMetrics, trailingReturns } from '../../lib/analytics';
import { formatNumber, tidySchemeName } from '../../lib/format';
import type { PortfolioLive } from '../../hooks/usePortfolioLive';
import { Explain, Skeleton } from '../ui';

type Mark = 'good' | 'watch' | 'poor' | 'info';

/** within 2 points of the category average counts as "in line" */
function versus(fund: number | null, avg: number | null | undefined): Mark {
  if (fund === null || avg === null || avg === undefined) return 'info';
  if (fund >= avg) return 'good';
  return avg - fund <= 2 ? 'watch' : 'poor';
}

function Cell({ mark, children }: { mark: Mark; children: React.ReactNode }) {
  return <td className={`r mono rc-${mark}`}>{children}</td>;
}

export function ReportCard({ live }: { live: PortfolioLive }) {
  const funds = live.positions;
  const histories = useQueries({
    queries: funds.map((x) => ({ queryKey: ['fund', x.fund.code], queryFn: () => getFund(x.fund.code), staleTime: 30 * 60 * 1000 })),
  });
  const sheets = useQueries({
    queries: funds.map((x) => ({ queryKey: ['factsheet', x.fund.code], queryFn: () => getFactsheet(x.fund.code), staleTime: Infinity })),
  });
  const metas = useQueries({
    queries: funds.map((_, i) => ({
      queryKey: ['kuvera', histories[i]?.data?.meta.schemeName],
      queryFn: () => getKuveraMeta(histories[i].data!.meta.schemeName),
      enabled: !!histories[i]?.data,
      staleTime: 24 * 60 * 60 * 1000,
    })),
  });

  return (
    <section className="card card-pad" style={{ marginBottom: 20 }}>
      <h2 style={{ fontSize: 19 }}>Report card</h2>
      <p style={{ marginTop: 6, color: 'var(--ink-secondary)', maxWidth: '72ch', fontSize: 14 }}>
        How each fund has done against the average fund in its category, how far it has fallen at its worst, and what it
        costs. Green is at or above the category, amber within 2 points, red further behind.
      </p>
      <div className="table-wrap" style={{ marginTop: 12 }}>
        <table className="data">
          <thead>
            <tr>
              <th>Fund</th>
              <th className="r">3 years, a year</th>
              <th className="r">5 years, a year</th>
              <th className="r">Biggest fall (3y)</th>
              <th className="r">Cost a year</th>
              <th className="r">Rating</th>
            </tr>
          </thead>
          <tbody>
            {funds.map((x, i) => {
              const h = histories[i]?.data;
              const avg = sheets[i]?.data?.categoryAvg;
              const meta = metas[i]?.data;
              if (!h) {
                return (
                  <tr key={x.fund.isin}>
                    <td>{tidySchemeName(x.fund.name)}</td>
                    <td colSpan={5}>
                      <Skeleton h={14} />
                    </td>
                  </tr>
                );
              }
              const t = trailingReturns(h.series);
              const y3 = t.find((r) => r.label === '3Y')?.value ?? null;
              const y5 = t.find((r) => r.label === '5Y')?.value ?? null;
              const risk = riskMetrics(h.series, 3);
              return (
                <tr key={x.fund.isin}>
                  <td style={{ minWidth: 200 }}>
                    <Link to={`/fund/${x.fund.code}`}>{tidySchemeName(x.fund.name)}</Link>
                  </td>
                  <Cell mark={versus(y3, avg?.y3)}>
                    {y3 !== null ? `${formatNumber(y3, 1)}%` : '-'}
                    {avg?.y3 != null && <div className="pf-sub">category {formatNumber(avg.y3, 1)}%</div>}
                  </Cell>
                  <Cell mark={versus(y5, avg?.y5)}>
                    {y5 !== null ? `${formatNumber(y5, 1)}%` : '-'}
                    {avg?.y5 != null && <div className="pf-sub">category {formatNumber(avg.y5, 1)}%</div>}
                  </Cell>
                  <Cell mark="info">{risk ? `${formatNumber(risk.maxDrawdown, 1)}%` : '-'}</Cell>
                  <Cell mark={x.fund.plan === 'regular' ? 'watch' : 'info'}>
                    {meta?.expenseRatio != null ? `${formatNumber(meta.expenseRatio, 2)}%` : x.fund.plan === 'regular' ? 'includes commission' : '-'}
                  </Cell>
                  <Cell mark="info">{meta?.fundRating ? '★'.repeat(meta.fundRating) : '-'}</Cell>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Explain text="Past returns don’t promise future ones. A fund behind its category for both 3 and 5 years is worth a closer look; one bad stretch on its own often isn’t." />
    </section>
  );
}
