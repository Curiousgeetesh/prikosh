import { Link } from 'react-router-dom';
import type { PortfolioLive } from '../../hooks/usePortfolioLive';
import { formatINRCompact, formatNumber, formatPercent, tidySchemeName } from '../../lib/format';
import { LiveNumber } from '../LiveNumber';

/** Every fund held, largest first, valued at the latest NAV. */
export function Holdings({ live }: { live: PortfolioLive }) {
  const rows = [...live.positions].sort((a, b) => b.value - a.value);
  return (
    <section className="card card-pad" style={{ marginBottom: 20 }}>
      <h2 style={{ fontSize: 19 }}>Holdings</h2>
      <div className="table-wrap" style={{ marginTop: 12 }}>
        <table className="data">
          <thead>
            <tr>
              <th>Fund</th>
              <th className="r">Units</th>
              <th className="r">Value</th>
              <th className="r">Share</th>
              <th className="r">Gain</th>
              <th className="r">Latest day</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.fund.isin}>
                <td style={{ minWidth: 220 }}>
                  <Link to={`/fund/${x.fund.code}`} style={{ fontWeight: 560 }}>
                    {tidySchemeName(x.fund.name)}
                  </Link>
                  <div className="pf-tags">
                    {x.fund.plan === 'regular' && <span className="pf-tag is-regular">Regular plan</span>}
                    {x.fund.plan === 'direct' && <span className="pf-tag">Direct</span>}
                    {x.category && <span className="pf-tag">{x.category.replace(/^.*? - /, '')}</span>}
                  </div>
                </td>
                <td className="r mono">{formatNumber(x.fund.units, 3)}</td>
                <td className="r mono">
                  <LiveNumber value={x.value}>{formatINRCompact(x.value)}</LiveNumber>
                </td>
                <td className="r mono">{live.total ? formatPercent((x.value / live.total) * 100, 1) : '-'}</td>
                <td className={`r mono ${x.gain === null ? '' : x.gain >= 0 ? 'gain' : 'loss'}`}>
                  {x.gain === null ? '-' : formatINRCompact(x.gain)}
                  {x.gain !== null && x.invested ? (
                    <div className="pf-sub">{formatPercent((x.gain / x.invested) * 100, 1, true)}</div>
                  ) : null}
                </td>
                <td className={`r mono ${x.dayChange === null ? '' : x.dayChange >= 0 ? 'gain' : 'loss'}`}>
                  {x.dayChange === null ? '-' : formatINRCompact(x.dayChange)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
