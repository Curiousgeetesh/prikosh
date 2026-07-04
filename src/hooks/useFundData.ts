/** TanStack Query hooks around the data sources. NAV data is cached for an hour. */
import { useQuery } from '@tanstack/react-query';
import { getFactsheet, getFund, getHoldings, getKuveraMeta, searchFunds } from '../lib/api';

const HOUR = 60 * 60 * 1000;

export function useFund(schemeCode: number | null) {
  return useQuery({
    queryKey: ['fund', schemeCode],
    queryFn: () => getFund(schemeCode!),
    enabled: schemeCode !== null,
    gcTime: 4 * HOUR, // staleTime comes from the client default (30 min)
  });
}

export function useKuveraMeta(schemeName: string | null | undefined) {
  return useQuery({
    queryKey: ['kuvera', schemeName],
    queryFn: () => getKuveraMeta(schemeName!),
    enabled: !!schemeName,
    staleTime: 12 * HOUR,
    retry: 1,
  });
}

export function useFundSearch(query: string) {
  return useQuery({
    queryKey: ['search', query],
    queryFn: () => searchFunds(query),
    enabled: query.trim().length >= 2,
    staleTime: HOUR,
    placeholderData: (prev) => prev,
  });
}

export function useFactsheet(schemeCode: number | null) {
  return useQuery({
    queryKey: ['factsheet', schemeCode],
    queryFn: () => getFactsheet(schemeCode!),
    enabled: schemeCode !== null,
    staleTime: Infinity, // bundled data — changes only with a redeploy
  });
}

export function useHoldings(schemeCode: number | null) {
  return useQuery({
    queryKey: ['holdings', schemeCode],
    queryFn: () => getHoldings(schemeCode!),
    enabled: schemeCode !== null,
    staleTime: 24 * HOUR,
    retry: 1,
  });
}
