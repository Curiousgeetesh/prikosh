/** Small shared UI pieces: explain captions, metric tiles, states, page headers. */
import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { EXPLAIN } from '../lib/explain';
import { EXPLAIN_HI } from '../lib/explain.hi';
import { useAppState } from '../hooks/useAppState';
import { Term } from './Term';

/** One-line plain-language caption, shown when Explain mode is on. */
export function Explain({ k, text }: { k?: string; text?: string }) {
  const { explainMode, lang } = useAppState();
  if (!explainMode) return null;
  const hindi = lang === 'hi' && k ? EXPLAIN_HI[k] : undefined;
  const line = text ?? hindi ?? (k ? EXPLAIN[k] : undefined);
  if (!line) return null;
  return (
    <span className="explain" lang={hindi ? 'hi' : undefined}>
      {line}
    </span>
  );
}

export function MetricTile({
  label,
  value,
  tone,
  sub,
  explainKey,
  big = false,
}: {
  label: string;
  value: ReactNode;
  tone?: 'gain' | 'loss' | null;
  sub?: ReactNode;
  explainKey?: string;
  big?: boolean;
}) {
  const { explainMode } = useAppState();
  return (
    <div className="metric-tile">
      <div className="metric-label">{explainKey && !explainMode ? <Term k={explainKey}>{label}</Term> : label}</div>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={typeof value === 'string' || typeof value === 'number' ? String(value) : 'node'}
          className={`metric-value num ${tone ?? ''}`}
          style={{ fontSize: big ? 30 : 22 }}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        >
          {value}
        </motion.div>
      </AnimatePresence>
      {sub && <div className="metric-sub">{sub}</div>}
      {explainKey && <Explain k={explainKey} />}
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  sub,
  children,
}: {
  /** optional context line, only when it adds something the title doesn't (e.g. the tax year) */
  eyebrow?: string;
  title: string;
  sub?: string;
  children?: ReactNode;
}) {
  return (
    <header style={{ marginBottom: 28 }}>
      {eyebrow && <div className="page-eyebrow">{eyebrow}</div>}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 380px' }}>
          <h1 className="page-title">{title}</h1>
          {sub && <p className="page-sub">{sub}</p>}
        </div>
        {children}
      </div>
    </header>
  );
}

export function Section({
  title,
  sub,
  right,
  children,
  explainKey,
}: {
  title: string;
  sub?: string;
  right?: ReactNode;
  children: ReactNode;
  explainKey?: string;
}) {
  const { explainMode } = useAppState();
  return (
    <section className="card card-pad" style={{ marginBottom: 20 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          gap: 12,
          marginBottom: 4,
          flexWrap: 'wrap',
        }}
      >
        <h2 style={{ fontSize: 19, fontWeight: 600, letterSpacing: '-0.015em' }}>
          {explainKey && !explainMode ? <Term k={explainKey}>{title}</Term> : title}
        </h2>
        <div style={{ marginLeft: 'auto' }}>{right}</div>
      </div>
      {sub && (
        <p style={{ fontSize: 14, color: 'var(--ink-secondary)', marginBottom: 4, maxWidth: '72ch' }}>
          {sub}
        </p>
      )}
      {explainKey && (
        <div style={{ marginBottom: 10 }}>
          <Explain k={explainKey} />
        </div>
      )}
      <div style={{ marginTop: 14 }}>{children}</div>
    </section>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div style={{ textAlign: 'center', padding: '56px 20px', color: 'var(--ink-secondary)' }}>
      <h3 style={{ fontSize: 17, marginBottom: 8, color: 'var(--ink)' }}>{title}</h3>
      <p style={{ maxWidth: 420, margin: '0 auto 16px' }}>{body}</p>
      {action}
    </div>
  );
}

export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="card card-pad" style={{ textAlign: 'center', padding: '40px 20px' }}>
      <h3 style={{ fontSize: 16, marginBottom: 6 }}>Couldn’t load this data</h3>
      <p className="muted" style={{ fontSize: 13.5, marginBottom: 14 }}>
        {message}
      </p>
      {retry && (
        <button className="btn btn-ghost" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Skeleton({ h = 16, w = '100%', style }: { h?: number; w?: number | string; style?: React.CSSProperties }) {
  return <div className="skeleton" style={{ height: h, width: w, ...style }} />;
}

/** Return value colored by sign, formatted by caller. */
export function Signed({ value, children }: { value: number; children: ReactNode }) {
  return <span className={value >= 0 ? 'gain' : 'loss'}>{children}</span>;
}
