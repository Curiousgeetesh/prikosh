/**
 * Live data for "My portfolio": the latest NAV (and its category) for every
 * fund, and positions valued with it. Shares query keys with the rest of
 * the app so a fund opened elsewhere is already cached.
 */
import { useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';
import { getFundSnapshot } from '../lib/api';
import { portfolioXirr, position, type FundPosition, type LiveNav, type Portfolio } from '../lib/portfolio';

export interface PortfolioLive {
  positions: (FundPosition & { category: string | null })[];
  total: number;
  invested: number | null;
  gain: number | null;
  dayChange: number | null;
  xirr: number;
  navDate: Date | null;
  loading: boolean;
  /** NAV refreshes land here: the newest time any of them updated */
  updatedAt: number;
}

export function usePortfolioLive(p: Portfolio | null): PortfolioLive {
  const funds = p?.funds ?? [];
  const snaps = useQueries({
    queries: funds.map((f) => ({
      queryKey: ['fund-snapshot', f.code],
      queryFn: () => getFundSnapshot(f.code),
      staleTime: 15 * 60 * 1000,
      refetchInterval: 15 * 60 * 1000, // NAVs post once a day, in the evening
      retry: 1,
    })),
  });

  return useMemo(() => {
    const positions = funds.map((f, i) => {
      const s = snaps[i]?.data;
      const live: LiveNav | undefined = s
        ? { nav: s.latest.nav, date: s.latest.date, previous: s.previous?.nav ?? null }
        : undefined;
      return { ...position(f, live), category: s?.meta.schemeCategory ?? null };
    });
    const total = positions.reduce((a, x) => a + x.value, 0);
    const known = positions.filter((x) => x.invested !== null);
    const invested = known.length === positions.length && positions.length ? known.reduce((a, x) => a + x.invested!, 0) : null;
    const moves = positions.filter((x) => x.dayChange !== null);
    const navDates = positions.map((x) => x.navDate).filter((d): d is Date => d !== null);
    return {
      positions,
      total,
      invested,
      gain: invested !== null ? total - invested : null,
      dayChange: moves.length ? moves.reduce((a, x) => a + x.dayChange!, 0) : null,
      xirr: portfolioXirr(positions, new Date()),
      navDate: navDates.length ? new Date(Math.max(...navDates.map((d) => d.getTime()))) : null,
      loading: snaps.some((q) => q.isLoading),
      updatedAt: Math.max(0, ...snaps.map((q) => q.dataUpdatedAt)),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p, ...snaps.map((q) => q.data)]);
}
