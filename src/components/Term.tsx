/**
 * A term you can tap to understand. Dotted underline; tapping (or focusing
 * and pressing Enter) opens its one-line meaning from the Explain layer, in
 * the visitor's language. Closes on a second tap, Escape or a tap elsewhere.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { EXPLAIN } from '../lib/explain';
import { EXPLAIN_HI } from '../lib/explain.hi';
import { useAppState } from '../hooks/useAppState';

export function Term({ k, children }: { k: string; children: ReactNode }) {
  const { lang } = useAppState();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();
  const line = (lang === 'hi' ? EXPLAIN_HI[k] : undefined) ?? EXPLAIN[k];

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  if (!line) return <>{children}</>;
  return (
    <span ref={ref} className="term">
      <button type="button" className="term-btn" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
        {children}
      </button>
      {open && (
        <span id={id} role="note" className="term-pop" lang={lang === 'hi' && EXPLAIN_HI[k] ? 'hi' : undefined}>
          {line}
        </span>
      )}
    </span>
  );
}
