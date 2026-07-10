export type MarketRange = '1D' | '1W' | '1M' | '1Y';

export interface MarketIndex {
  index: string;
  symbol: string;
  last: number | null;
  change: number | null;
  changePct: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  previousClose: number | null;
  previousDay: string | null;
  oneWeekAgo: string | null;
  date30dAgo: string | null;
  date365dAgo: string | null;
  previousDayVal: number | null;
  oneWeekAgoVal: number | null;
  oneMonthAgoVal: number | null;
  oneYearAgoVal: number | null;
  advances: number | null;
  declines: number | null;
  unchanged: number | null;
  pe: number | null;
  pb: number | null;
  dy: number | null;
}

export interface MarketIndexResponse {
  source: string;
  timestamp: string | null;
  fetchedAt: string;
  indices: MarketIndex[];
}

export const BROAD_MARKET_INDICES = [
  'NIFTY 50',
  'NIFTY NEXT 50',
  'NIFTY MIDCAP 150',
  'NIFTY 500',
] as const;

export const SECTOR_MARKET_INDICES = [
  { label: 'Banking', index: 'NIFTY BANK', sector: 'Financial' },
  { label: 'Financial services', index: 'NIFTY FINANCIAL SERVICES', sector: 'Financial' },
  { label: 'Auto', index: 'NIFTY AUTO', sector: 'Consumer Discretionary' },
  { label: 'FMCG', index: 'NIFTY FMCG', sector: 'Consumer Staples' },
  { label: 'IT', index: 'NIFTY IT', sector: 'Technology' },
  { label: 'Metal', index: 'NIFTY METAL', sector: 'Materials' },
  { label: 'Pharma', index: 'NIFTY PHARMA', sector: 'Healthcare' },
  { label: 'Healthcare', index: 'NIFTY HEALTHCARE INDEX', sector: 'Healthcare' },
  { label: 'Realty', index: 'NIFTY REALTY', sector: 'Real Estate' },
  { label: 'Energy', index: 'NIFTY ENERGY', sector: 'Energy & Utilities' },
  { label: 'Infrastructure', index: 'NIFTY INFRASTRUCTURE', sector: 'Industrials' },
] as const;

export async function getMarketIndices(): Promise<MarketIndexResponse> {
  const localFallback =
    typeof window !== 'undefined' &&
    /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname);
  const read = async (url: string) => {
    const res = await fetch(url);
    const contentType = res.headers.get('content-type') ?? '';
    if (!res.ok || !contentType.includes('application/json')) {
      throw new Error(`market indices: HTTP ${res.status}`);
    }
    return (await res.json()) as MarketIndexResponse;
  };

  try {
    return await read('/.netlify/functions/market-indices');
  } catch (err) {
    if (!localFallback) throw err;
    return read('https://prikosh.netlify.app/.netlify/functions/market-indices');
  }
}

export function rangeChange(row: MarketIndex, range: MarketRange): { points: number | null; pct: number | null } {
  const base =
    range === '1D'
      ? row.previousDayVal ?? row.previousClose
      : range === '1W'
        ? row.oneWeekAgoVal
        : range === '1M'
          ? row.oneMonthAgoVal
          : row.oneYearAgoVal;
  if (row.last === null || base === null || base === 0) return { points: null, pct: null };
  const points = row.last - base;
  return { points, pct: (points / base) * 100 };
}

export function rangeLabel(row: MarketIndex, range: MarketRange): string {
  if (range === '1D') return row.previousDay ? `vs ${row.previousDay}` : 'vs previous close';
  if (range === '1W') return row.oneWeekAgo ? `since ${row.oneWeekAgo}` : '1 week';
  if (range === '1M') return row.date30dAgo ? `since ${row.date30dAgo}` : '1 month';
  return row.date365dAgo ? `since ${row.date365dAgo}` : '1 year';
}
