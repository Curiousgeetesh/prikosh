/**
 * Typeahead over every NSE-listed company (src/data/stocks.json). Accepts a
 * symbol, name or ISIN; shows the sector so the user sees where it lands.
 * Anything not found can still be used as typed (sector picked by hand).
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { searchStocks, type StockRef } from '../../lib/exposure';
import { useStockIndex } from '../../hooks/useStockIndex';

export function StockPicker({
  onPick,
  placeholder = 'Stock: name or symbol',
  autoFocus = false,
  initial = '',
}: {
  onPick: (stock: StockRef) => void;
  placeholder?: string;
  autoFocus?: boolean;
  initial?: string;
}) {
  const { data: index } = useStockIndex();
  const [query, setQuery] = useState(initial);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const deferred = useDeferredValue(query);

  const results = useMemo(() => (index ? searchStocks(index, deferred, 8) : []), [index, deferred]);
  const typed = query.trim();
  const options: (StockRef & { custom?: boolean })[] = [
    ...results,
    ...(typed.length >= 2 && !results.some((r) => r.name.toLowerCase() === typed.toLowerCase())
      ? [{ symbol: null, name: typed, isin: null, sector: null, custom: true }]
      : []),
  ];

  useEffect(() => setHighlight(0), [deferred]);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const pick = (s: StockRef) => {
    onPick(s);
    setQuery('');
    setOpen(false);
  };

  return (
    <div ref={wrapRef} style={{ position: 'relative', width: '100%' }}>
      <input
        className="input"
        style={{ padding: '8px 12px', fontSize: 14 }}
        value={query}
        autoFocus={autoFocus}
        placeholder={index ? placeholder : 'Loading stock list…'}
        role="combobox"
        aria-expanded={open && options.length > 0}
        aria-label="Search stocks"
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlight((h) => Math.min(h + 1, options.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlight((h) => Math.max(h - 1, 0));
          } else if (e.key === 'Enter' && options[highlight]) {
            e.preventDefault();
            pick(options[highlight]);
          } else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && typed.length > 0 && options.length > 0 && (
        <ul className="xray-pop" role="listbox">
          {options.map((s, i) => (
            <li key={`${s.symbol ?? ''}|${s.name}|${i}`}>
              <button
                type="button"
                onMouseEnter={() => setHighlight(i)}
                onClick={() => pick(s)}
                className={i === highlight ? 'xray-opt is-active' : 'xray-opt'}
              >
                <span className="xray-opt-name">
                  {'custom' in s && s.custom ? (
                    <>
                      Use “{s.name}” as typed
                      <span className="muted"> · pick its sector next</span>
                    </>
                  ) : (
                    s.name
                  )}
                </span>
                {s.symbol && <span className="mono muted xray-opt-sym">{s.symbol}</span>}
                {s.sector && <span className="xray-chip">{s.sector}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
