/**
 * PriKosh chart kit - thin Recharts wrappers with one shared visual grammar:
 * hairline grid, quiet axes, crosshair tooltips, series colors from the
 * validated categorical palette (CSS vars --series-1…8).
 */
import type { ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatINRCompact, formatNumber, formatPercent } from '../lib/format';

export const SERIES_VARS = [
  'var(--series-1)',
  'var(--series-2)',
  'var(--series-3)',
  'var(--series-4)',
  'var(--series-5)',
  'var(--series-6)',
  'var(--series-7)',
  'var(--series-8)',
];

const AXIS = {
  stroke: 'var(--chart-axis)',
  fontSize: 11,
  fontFamily: 'var(--font-body)',
  tickLine: false as const,
};

function tsToShort(ts: number, span: number): string {
  const d = new Date(ts);
  if (span > 4 * 365 * 86_400_000) return String(d.getFullYear());
  return d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }).replace(' ', ' ’');
}

function tsToFull(ts: number): string {
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/* ---------- shared tooltip ---------- */

interface TipRow {
  name: string;
  color?: string;
  value: string;
}

function TipBox({ title, rows }: { title: string; rows: TipRow[] }) {
  return (
    <div
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--hairline-strong)',
        borderRadius: 10,
        boxShadow: 'var(--shadow-pop)',
        padding: '8px 12px',
        fontSize: 12.5,
      }}
    >
      <div style={{ color: 'var(--ink-muted)', marginBottom: 4 }}>{title}</div>
      {rows.map((r, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {r.color && (
            <span
              style={{ width: 8, height: 8, borderRadius: 2, background: r.color, flexShrink: 0 }}
            />
          )}
          <span style={{ color: 'var(--ink-secondary)' }}>{r.name}</span>
          <span className="mono" style={{ marginLeft: 'auto', fontWeight: 600, paddingLeft: 12 }}>
            {r.value}
          </span>
        </div>
      ))}
    </div>
  );
}

/* ---------- time-series line (NAV, rolling, rebased compare) ---------- */

export interface TimeSeries {
  name: string;
  color: string;
  points: { t: number; v: number }[];
}

export function TimeLineChart({
  series,
  height = 300,
  valueKind = 'currency',
  logScale = false,
  yLabel,
}: {
  series: TimeSeries[];
  height?: number;
  valueKind?: 'currency' | 'percent' | 'number';
  logScale?: boolean;
  yLabel?: string;
}) {
  if (series.length === 0 || series[0].points.length === 0) return null;

  // merge on timestamp for multi-series
  const byT = new Map<number, Record<string, number>>();
  for (const s of series) {
    for (const p of s.points) {
      const row = byT.get(p.t) ?? { t: p.t };
      row[s.name] = p.v;
      byT.set(p.t, row);
    }
  }
  const data = [...byT.values()].sort((a, b) => a.t - b.t);
  const span = data[data.length - 1].t - data[0].t;

  const fmt = (v: number) =>
    valueKind === 'currency'
      ? formatINRCompact(v)
      : valueKind === 'percent'
        ? formatPercent(v, 1)
        : formatNumber(v, v < 100 ? 2 : 0);

  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 4 }}>
        <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
        <XAxis
          {...AXIS}
          dataKey="t"
          type="number"
          domain={['dataMin', 'dataMax']}
          tickFormatter={(t: number) => tsToShort(t, span)}
          minTickGap={48}
          axisLine={{ stroke: 'var(--chart-axis)' }}
        />
        <YAxis
          {...AXIS}
          width={62}
          scale={logScale ? 'log' : 'auto'}
          domain={['auto', 'auto']}
          tickFormatter={(v: number) => fmt(v)}
          axisLine={false}
          label={
            yLabel
              ? { value: yLabel, angle: -90, position: 'insideLeft', fontSize: 11, fill: 'var(--ink-muted)' }
              : undefined
          }
        />
        {valueKind === 'percent' && <ReferenceLine y={0} stroke="var(--chart-axis)" />}
        <Tooltip
          cursor={{ stroke: 'var(--ink-muted)', strokeDasharray: '3 3' }}
          content={({ active, payload, label }) =>
            active && payload?.length ? (
              <TipBox
                title={tsToFull(label as number)}
                rows={payload
                  .filter((p) => p.value !== undefined)
                  .map((p) => ({
                    name: String(p.name),
                    color: p.stroke as string,
                    value: fmt(p.value as number),
                  }))}
              />
            ) : null
          }
        />
        {series.map((s) => (
          <Line
            key={s.name}
            dataKey={s.name}
            stroke={s.color}
            strokeWidth={2}
            dot={false}
            connectNulls
            isAnimationActive
            animationDuration={600}
            animationEasing="ease-out"
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

/* ---------- invested-vs-value area (SIP / SWP growth) ---------- */

export function GrowthChart({
  points,
  height = 300,
  primaryName = 'Value',
  secondaryName = 'Invested',
}: {
  points: { t: number; invested: number; value: number }[];
  height?: number;
  primaryName?: string;
  secondaryName?: string;
}) {
  if (points.length === 0) return null;
  const span = points[points.length - 1].t - points[0].t;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 4 }}>
        <defs>
          <linearGradient id="kosh-grow" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--series-1)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--series-1)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
        <XAxis
          {...AXIS}
          dataKey="t"
          type="number"
          domain={['dataMin', 'dataMax']}
          tickFormatter={(t: number) => tsToShort(t, span)}
          minTickGap={48}
          axisLine={{ stroke: 'var(--chart-axis)' }}
        />
        <YAxis
          {...AXIS}
          width={62}
          tickFormatter={(v: number) => formatINRCompact(v)}
          axisLine={false}
        />
        <Tooltip
          cursor={{ stroke: 'var(--ink-muted)', strokeDasharray: '3 3' }}
          content={({ active, payload, label }) =>
            active && payload?.length ? (
              <TipBox
                title={tsToFull(label as number)}
                rows={payload.map((p) => ({
                  name: String(p.name),
                  color: p.name === primaryName ? 'var(--series-1)' : 'var(--ink-muted)',
                  value: formatINRCompact(p.value as number),
                }))}
              />
            ) : null
          }
        />
        <Area
          dataKey="value"
          name={primaryName}
          stroke="var(--series-1)"
          strokeWidth={2}
          fill="url(#kosh-grow)"
          isAnimationActive
          animationDuration={700}
        />
        <Area
          dataKey="invested"
          name={secondaryName}
          stroke="var(--ink-muted)"
          strokeWidth={1.5}
          strokeDasharray="5 4"
          fill="none"
          isAnimationActive
          animationDuration={700}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/* ---------- calendar-year / generic bars ---------- */

export function ValueBarChart({
  data,
  height = 260,
  color = 'var(--series-1)',
  negativeColor = 'var(--series-6)',
  valueKind = 'percent',
}: {
  data: { label: string; value: number }[];
  height?: number;
  color?: string;
  negativeColor?: string;
  valueKind?: 'percent' | 'currency';
}) {
  const fmt = (v: number) => (valueKind === 'percent' ? formatPercent(v, 1) : formatINRCompact(v));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 4 }} barCategoryGap="28%">
        <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
        <XAxis {...AXIS} dataKey="label" axisLine={{ stroke: 'var(--chart-axis)' }} minTickGap={12} />
        <YAxis {...AXIS} width={52} tickFormatter={fmt} axisLine={false} />
        <ReferenceLine y={0} stroke="var(--chart-axis)" />
        <Tooltip
          cursor={{ fill: 'var(--surface-sunken)' }}
          content={({ active, payload, label }) =>
            active && payload?.length ? (
              <TipBox
                title={String(label)}
                rows={[{ name: 'Return', value: fmt(payload[0].value as number) }]}
              />
            ) : null
          }
        />
        <Bar dataKey="value" radius={[4, 4, 0, 0]} isAnimationActive animationDuration={500}>
          {data.map((d, i) => (
            <Cell key={i} fill={d.value < 0 ? negativeColor : color} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/* ---------- drawdown (underwater) ---------- */

export function DrawdownChart({
  points,
  height = 220,
}: {
  points: { t: number; v: number }[];
  height?: number;
}) {
  if (points.length === 0) return null;
  const span = points[points.length - 1].t - points[0].t;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={points} margin={{ top: 4, right: 12, bottom: 0, left: 4 }}>
        <defs>
          <linearGradient id="kosh-dd" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--series-6)" stopOpacity={0.03} />
            <stop offset="100%" stopColor="var(--series-6)" stopOpacity={0.3} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
        <XAxis
          {...AXIS}
          dataKey="t"
          type="number"
          domain={['dataMin', 'dataMax']}
          tickFormatter={(t: number) => tsToShort(t, span)}
          minTickGap={48}
          axisLine={{ stroke: 'var(--chart-axis)' }}
        />
        <YAxis {...AXIS} width={48} tickFormatter={(v: number) => `${v}%`} axisLine={false} />
        <Tooltip
          cursor={{ stroke: 'var(--ink-muted)', strokeDasharray: '3 3' }}
          content={({ active, payload, label }) =>
            active && payload?.length ? (
              <TipBox
                title={tsToFull(label as number)}
                rows={[
                  { name: 'Below peak', value: formatPercent(payload[0].value as number, 1) },
                ]}
              />
            ) : null
          }
        />
        <Area
          dataKey="v"
          name="Drawdown"
          stroke="var(--series-6)"
          strokeWidth={1.5}
          fill="url(#kosh-dd)"
          isAnimationActive
          animationDuration={600}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/* ---------- monthly heatmap (plain CSS grid - crisper than SVG) ---------- */

export function MonthHeatmap({
  cells,
}: {
  cells: { year: number; month: number; value: number }[];
}) {
  const years = [...new Set(cells.map((c) => c.year))].sort((a, b) => b - a);
  const byKey = new Map(cells.map((c) => [`${c.year}-${c.month}`, c.value]));
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // sequential-by-sign wash, clamped at ±8% monthly
  const bg = (v: number) => {
    const a = Math.min(Math.abs(v) / 8, 1) * 0.75 + 0.06;
    return v >= 0 ? `rgba(11, 122, 62, ${a})` : `rgba(194, 59, 59, ${a})`;
  };
  const yearTotal = (y: number) => {
    const vals = cells.filter((c) => c.year === y);
    return (vals.reduce((s, c) => s * (1 + c.value / 100), 1) - 1) * 100;
  };

  return (
    <div className="table-wrap">
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `52px repeat(12, minmax(34px, 1fr)) 62px`,
          gap: 3,
          fontSize: 11.5,
          minWidth: 620,
        }}
      >
        <div />
        {months.map((m) => (
          <div key={m} style={{ textAlign: 'center', color: 'var(--ink-muted)' }}>
            {m}
          </div>
        ))}
        <div style={{ textAlign: 'right', color: 'var(--ink-muted)', paddingRight: 4 }}>Year</div>
        {years.map((y) => (
          <YearRow key={y} y={y} byKey={byKey} bg={bg} total={yearTotal(y)} />
        ))}
      </div>
    </div>
  );
}

function YearRow({
  y,
  byKey,
  bg,
  total,
}: {
  y: number;
  byKey: Map<string, number>;
  bg: (v: number) => string;
  total: number;
}) {
  return (
    <>
      <div className="mono" style={{ color: 'var(--ink-secondary)', alignSelf: 'center' }}>
        {y}
      </div>
      {Array.from({ length: 12 }, (_, m) => {
        const v = byKey.get(`${y}-${m}`);
        return (
          <div
            key={m}
            title={v !== undefined ? `${y} ${m + 1}: ${formatPercent(v, 2)}` : undefined}
            className="num"
            style={{
              background: v !== undefined ? bg(v) : 'var(--surface-sunken)',
              color: v !== undefined && Math.abs(v) / 8 > 0.55 ? '#fff' : 'var(--ink-secondary)',
              borderRadius: 4,
              textAlign: 'center',
              padding: '5px 1px',
              fontSize: 10.5,
            }}
          >
            {v !== undefined ? formatNumber(v, 1) : ''}
          </div>
        );
      })}
      <div
        className={`mono ${total >= 0 ? 'gain' : 'loss'}`}
        style={{ textAlign: 'right', alignSelf: 'center', fontWeight: 600, paddingRight: 4 }}
      >
        {formatPercent(total, 1)}
      </div>
    </>
  );
}

/* ---------- horizontal weight bars (sectors, holdings) ---------- */

export function WeightBars({
  rows,
  color = 'var(--series-1)',
  max,
  labelWidth = 150,
}: {
  rows: { label: string; value: number; hint?: string }[];
  color?: string;
  max?: number;
  labelWidth?: number;
}) {
  const m = max ?? Math.max(...rows.map((r) => r.value), 1);
  return (
    <div style={{ display: 'grid', gap: 7 }}>
      {rows.map((r) => (
        <div
          key={r.label}
          style={{
            display: 'grid',
            gridTemplateColumns: `${labelWidth}px 1fr 56px`,
            gap: 10,
            alignItems: 'center',
            fontSize: 13,
          }}
          title={r.hint}
        >
          <div
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              color: 'var(--ink-secondary)',
            }}
          >
            {r.label}
          </div>
          <div style={{ background: 'var(--surface-sunken)', borderRadius: 4, height: 14 }}>
            <div
              style={{
                width: `${Math.max((r.value / m) * 100, 1.5)}%`,
                background: color,
                height: '100%',
                borderRadius: 4,
                transition: 'width 480ms var(--ease-out)',
              }}
            />
          </div>
          <div className="mono num" style={{ textAlign: 'right', fontWeight: 600, fontSize: 12.5 }}>
            {formatNumber(r.value, 1)}%
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- legend chip ---------- */

export function LegendChip({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--ink-secondary)' }}>
      <span style={{ width: 10, height: 10, borderRadius: 3, background: color }} />
      {children}
    </span>
  );
}
