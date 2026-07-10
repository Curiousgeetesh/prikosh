/**
 * Typeahead over all 37k+ AMFI schemes. Uses the local instant index
 * (lib/searchIndex) the moment it's warm — millisecond, prefix-aware,
 * typo-tolerant about word breaks — and falls back to MFAPI's remote
 * search only during the very first cold load.
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import { getFund } from '../lib/api';
import { useFundSearch } from '../hooks/useFundData';
import { isIndexReady, loadSchemeIndex, searchIndex, type SchemeEntry } from '../lib/searchIndex';
import { tidySchemeName } from '../lib/format';

export function FundSearchBox({
  onSelect,
  placeholder = 'Search any fund — try “Parag Parikh” or “HDFC Mid Cap”',
  autoFocus = false,
  compact = false,
  warmOnMount = autoFocus,
}: {
  onSelect: (schemeCode: number, schemeName: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  compact?: boolean;
  warmOnMount?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [indexReady, setIndexReady] = useState(isIndexReady);
  const [remoteQuery, setRemoteQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const aliveRef = useRef(true);
  const queryClient = useQueryClient();

  // hovering a suggestion warms its NAV history, so the fund page opens instantly
  const prefetch = (code: number) =>
    queryClient.prefetchQuery({
      queryKey: ['fund', code],
      queryFn: () => getFund(code),
      staleTime: 30 * 60 * 1000,
    });

  const warmIndex = () => {
    loadSchemeIndex().then(() => aliveRef.current && setIndexReady(true)).catch(() => {});
  };

  useEffect(() => {
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // Hero search stays instant; secondary search boxes warm when the user engages.
  useEffect(() => {
    if (!warmOnMount) return;
    warmIndex();
  }, [warmOnMount]);

  useEffect(() => {
    if (indexReady || query.trim().length === 0) return;
    warmIndex();
  }, [query, indexReady]);

  useEffect(() => {
    if (!autoFocus || indexReady) return;
    warmIndex();
  }, [autoFocus, indexReady]);

  const handleFocus = () => {
    setOpen(true);
    if (!indexReady) {
      warmIndex();
    }
  };

  // remote fallback only while the index is cold
  useEffect(() => {
    if (indexReady) return;
    const t = setTimeout(() => setRemoteQuery(query), 250);
    return () => clearTimeout(t);
  }, [query, indexReady]);
  const { data: remote = [], isFetching } = useFundSearch(indexReady ? '' : remoteQuery);

  // deferred so the input never stutters even while ranking 37k schemes
  const deferredQuery = useDeferredValue(query);
  const local = useMemo<SchemeEntry[]>(
    () => (indexReady ? searchIndex(deferredQuery) : []),
    [deferredQuery, indexReady],
  );
  const shown = indexReady ? local : remote.slice(0, 12);
  // local index answers from the first letter; remote fallback needs two
  const active = query.trim().length >= (indexReady ? 1 : 2);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  useEffect(() => setHighlight(0), [query]);

  const pick = (code: number, name: string) => {
    onSelect(code, name);
    setQuery('');
    setOpen(false);
  };

  return (
    <div ref={wrapRef} style={{ position: 'relative', width: '100%' }}>
      <input
        className="input"
        style={compact ? { padding: '8px 12px', fontSize: 14 } : { padding: '12px 14px' }}
        value={query}
        autoFocus={autoFocus}
        placeholder={placeholder}
        role="combobox"
        aria-expanded={open && shown.length > 0}
        aria-label="Search mutual funds"
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={handleFocus}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlight((h) => Math.min(h + 1, shown.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlight((h) => Math.max(h - 1, 0));
          } else if (e.key === 'Enter' && shown[highlight]) {
            pick(shown[highlight].schemeCode, shown[highlight].schemeName);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      <AnimatePresence>
        {open && active && (
          <motion.ul
            initial={{ opacity: 0, y: -6, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.99 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            style={{
              position: 'absolute',
              zIndex: 40,
              top: 'calc(100% + 6px)',
              left: 0,
              right: 0,
              maxHeight: 340,
              overflowY: 'auto',
              background: 'var(--surface)',
              border: '1px solid var(--hairline-strong)',
              borderRadius: 12,
              boxShadow: 'var(--shadow-pop)',
              listStyle: 'none',
              margin: 0,
              padding: 6,
            }}
          >
            {shown.length === 0 && (
              <li style={{ padding: '12px 14px', color: 'var(--ink-muted)', fontSize: 13.5 }}>
                {!indexReady && isFetching
                  ? 'Searching…'
                  : !indexReady
                    ? 'Warming up instant search — one moment…'
                    : 'No scheme matches that. Try fewer or shorter words.'}
              </li>
            )}
            {shown.map((r, i) => (
              <li key={r.schemeCode}>
                <button
                  onMouseEnter={() => {
                    setHighlight(i);
                    prefetch(r.schemeCode);
                  }}
                  onClick={() => pick(r.schemeCode, r.schemeName)}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    padding: '9px 12px',
                    borderRadius: 8,
                    fontSize: 13.5,
                    background: i === highlight ? 'var(--indigo-wash)' : 'transparent',
                    color: i === highlight ? 'var(--indigo)' : 'var(--ink)',
                  }}
                >
                  {tidySchemeName(r.schemeName)}
                  <span className="mono" style={{ color: 'var(--ink-muted)', fontSize: 11, marginLeft: 8 }}>
                    #{r.schemeCode}
                  </span>
                </button>
              </li>
            ))}
            {indexReady && shown.length > 0 && (
              <li
                style={{
                  padding: '6px 12px 3px',
                  fontSize: 10.5,
                  color: 'var(--ink-muted)',
                  borderTop: '1px solid var(--hairline)',
                  marginTop: 4,
                }}
              >
                Instant search across 37,000+ schemes, on your device
              </li>
            )}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
