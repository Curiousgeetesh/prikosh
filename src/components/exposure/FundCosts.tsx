/**
 * What the funds on the exposure map cost each year, in rupees: each fund's
 * expense ratio (Kuvera, direct plans) times the money in it.
 */
import { useQueries } from '@tanstack/react-query';
import { getKuveraMeta } from '../../lib/api';
import { formatINRCompact, formatNumber } from '../../lib/format';
import type { SimFund } from './SwitchSimulator';

export function FundCosts({ funds }: { funds: SimFund[] }) {
  const metas = useQueries({
    queries: funds.map((f) => ({
      queryKey: ['kuvera', f.label],
      queryFn: () => getKuveraMeta(f.label),
      staleTime: 24 * 60 * 60 * 1000,
    })),
  });
  if (funds.length === 0) return null;
  const known = funds
    .map((f, i) => ({ f, er: metas[i]?.data?.expenseRatio ?? null }))
    .filter((x): x is { f: SimFund; er: number } => x.er !== null);
  if (known.length === 0) return null;
  const money = known.reduce((a, x) => a + x.f.amount, 0);
  const yearly = known.reduce((a, x) => a + (x.f.amount * x.er) / 100, 0);
  const missing = funds.length - known.length;
  return (
    <div className="card xray-cost">
      <div>
        <h3 className="xray-h3" style={{ marginBottom: 2 }}>
          What your funds cost
        </h3>
        <p className="muted" style={{ fontSize: 13 }}>
          Taken out of the NAV every day, whether the fund does well or not.
          {missing > 0 && ` ${missing} fund${missing === 1 ? '' : 's'} without a published cost left out.`}
        </p>
      </div>
      <div className="xray-cost-figs">
        <span>
          <strong className="num">{formatINRCompact(yearly)}</strong> a year
        </span>
        <span className="muted">{formatNumber((yearly / money) * 100, 2)}% of the money in these funds</span>
      </div>
    </div>
  );
}
