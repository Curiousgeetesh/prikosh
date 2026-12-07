/**
 * A slow strip of every index the desk tracks, today's move beside each.
 * Shares the ['market-indices'] query with Market pulse (no extra request).
 * Pauses under the pointer or keyboard focus; with reduced motion it is a
 * plain scrollable row.
 */
import { useQuery } from '@tanstack/react-query';
import { getMarketIndices, SECTOR_MARKET_INDICES } from '../lib/market';
import { formatNumber } from '../lib/format';

const LABELS: Record<string, string> = {
  'NIFTY 50': 'Nifty 50',
  'NIFTY NEXT 50': 'Nifty Next 50',
  'NIFTY MIDCAP 150': 'Nifty Midcap 150',
  'NIFTY 500': 'Nifty 500',
  ...Object.fromEntries(SECTOR_MARKET_INDICES.map((s) => [s.index, `Nifty ${s.label}`])),
};

export function MarketTicker() {
  const { data } = useQuery({
    queryKey: ['market-indices'],
    queryFn: getMarketIndices,
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
  });
  const rows = (data?.indices ?? []).filter((r) => r.last !== null);
  if (rows.length < 3) return null;

  const items = rows.map((r) => (
    <li key={r.index} className="tk-item">
      <span className="tk-name">{LABELS[r.index] ?? r.index}</span>
      <span className="num">{formatNumber(r.last!, 2)}</span>
      {r.changePct !== null && (
        <span className={`num ${r.changePct >= 0 ? 'gain' : 'loss'}`}>
          {r.changePct >= 0 ? '+' : ''}
          {formatNumber(r.changePct, 2)}%
        </span>
      )}
    </li>
  ));

  return (
    <div className="tk" aria-label="Index moves today">
      <ul className="tk-track" style={{ animationDuration: `${rows.length * 5}s` }}>
        {items}
        {/* second copy for a seamless loop; hidden from screen readers */}
        {rows.map((r) => (
          <li key={`${r.index}-2`} className="tk-item" aria-hidden>
            <span className="tk-name">{LABELS[r.index] ?? r.index}</span>
            <span className="num">{formatNumber(r.last!, 2)}</span>
            {r.changePct !== null && (
              <span className={`num ${r.changePct >= 0 ? 'gain' : 'loss'}`}>
                {r.changePct >= 0 ? '+' : ''}
                {formatNumber(r.changePct, 2)}%
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
