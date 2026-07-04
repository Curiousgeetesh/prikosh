/**
 * Topbar freshness chip — the honest version of "live".
 *
 * Mutual fund NAVs are a daily feed (AMFI publishes each evening), so
 * world-class here means: keep checking automatically, show exactly how
 * fresh the data is, and let one click force a re-check of everything.
 */
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useFund } from '../hooks/useFundData';
import { BENCHMARKS } from '../lib/benchmarks';
import { formatDate } from '../lib/format';

export function LiveStatus() {
  const queryClient = useQueryClient();
  const { data, dataUpdatedAt, isFetching } = useFund(BENCHMARKS[0].schemeCode);
  const [spinning, setSpinning] = useState(false);

  if (!data) return null;

  const navDate = formatDate(data.latest.date);
  const checked = new Date(dataUpdatedAt).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const refreshAll = async () => {
    setSpinning(true);
    await queryClient.invalidateQueries({ queryKey: ['fund'] });
    setSpinning(false);
  };

  return (
    <button
      className="live-chip"
      onClick={refreshAll}
      title={`NAVs as published by AMFI for ${navDate}. Auto-checks every 15 minutes and when you return to this tab — click to re-check now.`}
      aria-label="Data freshness — click to refresh"
    >
      <span className="live-chip-dot" />
      <span className="live-chip-text">
        NAV {navDate} · {checked}
      </span>
      <RefreshCw size={12} className={spinning || isFetching ? 'live-chip-spin' : undefined} />
    </button>
  );
}
