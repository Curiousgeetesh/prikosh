/** Formatting helpers — Indian conventions throughout (₹, lakh/crore grouping). */

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const inrPrecise = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const num = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

export function formatINR(value: number, precise = false): string {
  if (!Number.isFinite(value)) return '—';
  return precise ? inrPrecise.format(value) : inr.format(value);
}

/** ₹1.24 Cr / ₹18.5 L / ₹52,300 — the way an Indian investor says it. */
export function formatINRCompact(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}₹${num.format(abs / 1e7)} Cr`;
  if (abs >= 1e5) return `${sign}₹${num.format(abs / 1e5)} L`;
  return inr.format(value);
}

export function formatNumber(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatPercent(value: number, digits = 2, signed = false): string {
  if (!Number.isFinite(value)) return '—';
  const sign = signed && value > 0 ? '+' : '';
  return `${sign}${formatNumber(value, digits)}%`;
}

export function formatDate(d: Date | string): string {
  const date = typeof d === 'string' ? new Date(d) : d;
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatMonthYear(d: Date): string {
  return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

/** "2y 4m" duration between two dates. */
export function formatDuration(from: Date, to: Date): string {
  let months =
    (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
  if (months < 1) return '<1m';
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y === 0) return `${m}m`;
  if (m === 0) return `${y}y`;
  return `${y}y ${m}m`;
}

/** ISO yyyy-mm-dd for <input type="date"> values. */
export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Sensible title-casing for SHOUTING scheme names from AMFI data. */
export function tidySchemeName(name: string): string {
  if (name !== name.toUpperCase()) return name; // already mixed case
  const keepUpper = new Set(['SIP', 'ELSS', 'ETF', 'FOF', 'IDCW', 'NFO', 'PSU', 'US', 'UTI', 'SBI', 'HDFC', 'ICICI', 'DSP', 'LIC', 'L&T', 'JM', 'ITI', 'HSBC', 'IDBI', 'PGIM', 'NJ']);
  return name
    .toLowerCase()
    .split(' ')
    .map((w) => {
      const bare = w.replace(/[^a-z&]/g, '').toUpperCase();
      if (keepUpper.has(bare)) return bare + w.slice(bare.length);
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}
