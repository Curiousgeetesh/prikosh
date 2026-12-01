import { useQuery } from '@tanstack/react-query';
import { loadStockIndex } from '../lib/exposure';

/** The stock master (~55 KB gz), loaded once on first use. */
export function useStockIndex(enabled = true) {
  return useQuery({
    queryKey: ['stock-index'],
    queryFn: loadStockIndex,
    enabled,
    staleTime: Infinity,
    gcTime: Infinity,
  });
}
