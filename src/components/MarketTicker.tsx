/**
 * The desk's live strip: market status (open / pre-open / closed / holiday,
 * with a ticking countdown in India time) and a slow ticker of every index
 * the desk tracks, each value flashing when a fresh print moves it.
 *
 * Shares the ['market-indices'] query with Market pulse (no extra request).
 * The ticker pauses under the pointer or keyboard focus; with reduced
 * motion it is a plain scrollable row.
 */
import { useQuery } from '@tanstack/react-query';
import { getMarketIndices, SECTOR_MARKET_INDICES, type MarketIndex } from '../lib/market';
import { formatCountdown, marketStatus, parseNseTime } from '../lib/marketClock';
import { formatNumber } from '../lib/format';
import { useNow } from '../hooks/useNow';
import { LiveNumber } from './LiveNumber';

export const INDEX_LABELS: Record<string, string> = {
  'NIFTY 50': 'Nifty 50',
  'NIFTY NEXT 50': 'Nifty Next 50',
  'NIFTY MIDCAP 150': 'Nifty Midcap 150',
  'NIFTY 500': 'Nifty 500',
  ...Object.fromEntries(SECTOR_MARKET_INDICES.map((s) => [s.index, `Nifty ${s.label}`])),
};

const timeFmt = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

function MarketState({ timestamp }: { timestamp: string | null }) {
  const now = useNow(1000);
  const lastPrint = parseNseTime(timestamp);
  const s = marketStatus(now, lastPrint);
  const left = formatCountdown(s.next - now);
  const label = {
    open: 'Market open',
    'pre-open': 'Pre-open',
    closed: 'Market closed',
    holiday: 'Market holiday',
  }[s.phase];
  const detail =
    s.nextIs === 'close'
      ? `closes in ${left}`
      : s.phase === 'pre-open'
        ? `opens in ${left}`
        : s.next - now < 18 * 3_600_000
          ? `opens in ${left}`
          : `opens ${s.nextDay === 'tomorrow' ? 'tomorrow' : s.nextDay} 9:15 am`;

  return (
    <div
      className={`tk-state is-${s.phase}`}
      title={lastPrint ? `Latest NSE print: ${timeFmt.format(lastPrint)} IST` : undefined}
      role="status"
      aria-live="off"
    >
      <span className="tk-dot" aria-hidden />
      <span className="tk-state-label">{label}</span>
      <span className="tk-state-detail num">{detail}</span>
    </div>
  );
}

function Item({ r, copy }: { r: MarketIndex; copy?: boolean }) {
  return (
    <li className="tk-item" aria-hidden={copy || undefined}>
      <span className="tk-name">{INDEX_LABELS[r.index] ?? r.index}</span>
      <LiveNumber value={r.last} className="num">
        {formatNumber(r.last!, 2)}
      </LiveNumber>
      {r.changePct !== null && (
        <span className={`num ${r.changePct >= 0 ? 'gain' : 'loss'}`}>
          {r.changePct >= 0 ? '+' : ''}
          {formatNumber(r.changePct, 2)}%
        </span>
      )}
    </li>
  );
}

export function MarketTicker() {
  const { data } = useQuery({
    queryKey: ['market-indices'],
    queryFn: getMarketIndices,
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
  });
  const rows = (data?.indices ?? []).filter((r) => r.last !== null);

  return (
    <div className="tk-wrap">
      <MarketState timestamp={data?.timestamp ?? null} />
      {rows.length >= 3 && (
        <div className="tk" aria-label="Index moves today">
          <ul className="tk-track" style={{ animationDuration: `${rows.length * 5}s` }}>
            {rows.map((r) => (
              <Item key={r.index} r={r} />
            ))}
            {/* second copy for a seamless loop; hidden from screen readers */}
            {rows.map((r) => (
              <Item key={`${r.index}-2`} r={r} copy />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
