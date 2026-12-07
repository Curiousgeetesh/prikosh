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
import { Term } from '../Term';

export type Mark = 'good' | 'watch' | 'poor' | 'info';

/** within 2 points of the category average counts as "in line" */
function versus(fund: number | null, avg: number | null | undefined): Mark {
  if (fund === null || avg === null || avg === undefined) return 'info';
  if (fund >= avg) return 'good';
  return avg - fund <= 2 ? 'watch' : 'poor';
}

function Cell({ mark, children }: { mark: Mark; children: React.ReactNode }) {
  return <td className={`r mono rc-${mark}`}>{children}</td>;
}

export interface FundGrade {
  x: PortfolioLive['positions'][number];
  ready: boolean;
  y3: number | null;
  y5: number | null;
  avg3: number | null;
  avg5: number | null;
  mark3: Mark;
  mark5: Mark;
  worstFall: number | null;
  expenseRatio: number | null;
  rating: number | null;
}

/** Each fund's facts and marks, shared by this section and the page's summary. */
export function useReportCard(live: PortfolioLive): FundGrade[] {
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
  return funds.map((x, i) => {
    const h = histories[i]?.data;
    const avg = sheets[i]?.data?.categoryAvg ?? null;
    const meta = metas[i]?.data ?? null;
    const t = h ? trailingReturns(h.series) : [];
    const y3 = t.find((r) => r.label === '3Y')?.value ?? null;
    const y5 = t.find((r) => r.label === '5Y')?.value ?? null;
    const risk = h ? riskMetrics(h.series, 3) : null;
    return {
      x,
      ready: !!h,
      y3,
      y5,
      avg3: avg?.y3 ?? null,
      avg5: avg?.y5 ?? null,
      mark3: versus(y3, avg?.y3),
      mark5: versus(y5, avg?.y5),
      worstFall: risk?.maxDrawdown ?? null,
      expenseRatio: meta?.expenseRatio ?? null,
      rating: meta?.fundRating ?? null,
    };
  });
}

export function ReportCard({ live }: { live: PortfolioLive }) {
  const grades = useReportCard(live);

  return (
    <section id="pf-report" className="card card-pad" style={{ marginBottom: 20 }}>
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
              <th className="r">
                <Term k="maxDrawdown">Biggest fall (3y)</Term>
              </th>
              <th className="r">
                <Term k="expenseRatio">Cost a year</Term>
              </th>
              <th className="r">
                <Term k="fundRating">Rating</Term>
              </th>
            </tr>
          </thead>
          <tbody>
            {grades.map((g) => {
              const x = g.x;
              if (!g.ready) {
                return (
                  <tr key={x.fund.isin}>
                    <td>{tidySchemeName(x.fund.name)}</td>
                    <td colSpan={5}>
                      <Skeleton h={14} />
                    </td>
                  </tr>
                );
              }
              return (
                <tr key={x.fund.isin}>
                  <td style={{ minWidth: 200 }}>
                    <Link to={`/fund/${x.fund.code}`}>{tidySchemeName(x.fund.name)}</Link>
                  </td>
                  <Cell mark={g.mark3}>
                    {g.y3 !== null ? `${formatNumber(g.y3, 1)}%` : '-'}
                    {g.avg3 !== null && <div className="pf-sub">category {formatNumber(g.avg3, 1)}%</div>}
                  </Cell>
                  <Cell mark={g.mark5}>
                    {g.y5 !== null ? `${formatNumber(g.y5, 1)}%` : '-'}
                    {g.avg5 !== null && <div className="pf-sub">category {formatNumber(g.avg5, 1)}%</div>}
                  </Cell>
                  <Cell mark="info">{g.worstFall !== null ? `${formatNumber(g.worstFall, 1)}%` : '-'}</Cell>
                  <Cell mark={x.fund.plan === 'regular' ? 'watch' : 'info'}>
                    {g.expenseRatio !== null ? `${formatNumber(g.expenseRatio, 2)}%` : x.fund.plan === 'regular' ? 'includes commission' : '-'}
                  </Cell>
                  <Cell mark="info">{g.rating ? '★'.repeat(g.rating) : '-'}</Cell>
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
