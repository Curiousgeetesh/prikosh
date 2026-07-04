/** Typeahead over the full AMFI scheme universe (via mfapi search). */
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useFundSearch } from '../hooks/useFundData';
import { tidySchemeName } from '../lib/format';

export function FundSearchBox({
  onSelect,
  placeholder = 'Search any fund — try “Parag Parikh” or “HDFC Mid Cap”',
  autoFocus = false,
  compact = false,
}: {
  onSelect: (schemeCode: number, schemeName: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  compact?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [debounced, setDebounced] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 220);
    return () => clearTimeout(t);
  }, [query]);

  const { data: results = [], isFetching } = useFundSearch(debounced);
  const shown = results.slice(0, 12);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  useEffect(() => setHighlight(0), [debounced]);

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
        onFocus={() => setOpen(true)}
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
        {open && debounced.trim().length >= 2 && (
          <motion.ul
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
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
                {isFetching ? 'Searching…' : 'No funds match that. Try fewer words.'}
              </li>
            )}
            {shown.map((r, i) => (
              <li key={r.schemeCode}>
                <button
                  onMouseEnter={() => setHighlight(i)}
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
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
