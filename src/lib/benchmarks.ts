/**
 * Benchmark proxies — broad-market index funds whose NAV series stand in for
 * the index (free, full history via MFAPI; the small tracking error is noted
 * in the UI). Codes verified against api.mfapi.in in July 2026.
 */

export interface Benchmark {
  label: string;
  schemeCode: number;
  note: string;
}

export const BENCHMARKS: Benchmark[] = [
  {
    label: 'Nifty 50',
    schemeCode: 120716, // UTI Nifty 50 Index Fund — Direct Growth
    note: 'via UTI Nifty 50 Index Fund',
  },
  {
    label: 'Nifty Next 50',
    schemeCode: 143341, // UTI Nifty Next 50 Index Fund — Direct Growth
    note: 'via UTI Nifty Next 50 Index Fund',
  },
  {
    label: 'Nifty Midcap 150',
    schemeCode: 148726, // Nippon India Nifty Midcap 150 Index Fund — Direct Growth
    note: 'via Nippon India Nifty Midcap 150 Index Fund',
  },
  {
    label: 'Nifty 500',
    schemeCode: 153161, // ICICI Prudential Nifty 500 Index Fund — Direct Growth
    note: 'via ICICI Prudential Nifty 500 Index Fund',
  },
];

/** Rough default benchmark for a scheme, from its AMFI category string. */
export function defaultBenchmark(schemeCategory: string): Benchmark {
  const c = schemeCategory.toLowerCase();
  if (/mid cap|small cap/.test(c)) return BENCHMARKS[2];
  if (/flexi|multi cap|large & mid|elss|value|contra|focused/.test(c)) return BENCHMARKS[3];
  return BENCHMARKS[0];
}

/**
 * Best proxy for the fund's OWN declared benchmark (from its factsheet),
 * falling back to the category guess when we track no similar index.
 */
export function benchmarkForFund(
  declaredBenchmark: string | null | undefined,
  schemeCategory: string,
): Benchmark {
  const b = declaredBenchmark?.toLowerCase() ?? '';
  if (/midcap|mid cap|smallcap|small cap|250|150/.test(b)) return BENCHMARKS[2];
  if (/next 50/.test(b)) return BENCHMARKS[1];
  if (/500|total market/.test(b)) return BENCHMARKS[3];
  if (/nifty 50|sensex|100/.test(b)) return BENCHMARKS[0];
  return defaultBenchmark(schemeCategory);
}
