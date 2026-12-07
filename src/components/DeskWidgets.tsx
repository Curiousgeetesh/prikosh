/**
 * The exchange-style widgets on "My desk": a live market pulse from broad
 * index funds, and best/worst reads from the ranked category leaders.
 * Everything shown is real - live NAVs for the pulse, the dated pipeline
 * snapshot for rankings - and each block says where its numbers come from.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Star, TrendingDown, TrendingUp, X } from 'lucide-react';
import { getFund } from '../lib/api';
import { trailingReturns } from '../lib/analytics';
import { formatDate, formatNumber, formatPercent } from '../lib/format';
import {
  BROAD_MARKET_INDICES,
  SECTOR_MARKET_INDICES,
  getMarketIndices,
  rangeChange,
  rangeLabel,
  type MarketRange,
} from '../lib/market';
import { useAppState } from '../hooks/useAppState';
import { Signed, Skeleton } from './ui';
import { LiveNumber } from './LiveNumber';
import { INDEX_LABELS } from './MarketTicker';
import { useNow } from '../hooks/useNow';
import { formatAgo } from '../lib/marketClock';
import { Sparkline } from './Sparkline';
import { MarketRangeStrip } from './MarketRangeStrip';

/* ---------------- market pulse ---------------- */

/** "Updated 12s ago", ticking; a spinner-free hint while a refresh is in flight */
function UpdatedAgo({ at, fetching }: { at: number; fetching: boolean }) {
  const now = useNow(1000);
  return (
    <span className="updated-ago" aria-live="off">
      <span className={`updated-dot${fetching ? ' is-fetching' : ''}`} aria-hidden />
      {fetching ? 'Refreshing' : `Updated ${formatAgo(now - at)}`}
    </span>
  );
}

/** Where today's price sits between the day's low and high. */
function DayRange({ low, high, last }: { low: number | null; high: number | null; last: number | null }) {
  if (low === null || high === null || last === null || high <= low) return null;
  const at = Math.min(100, Math.max(0, ((last - low) / (high - low)) * 100));
  return (
    <div className="day-range" title={`Day range ${formatNumber(low, 2)} to ${formatNumber(high, 2)}`}>
      <span className="num">L {formatNumber(low, 0)}</span>
      <span className="day-range-track" aria-hidden>
        <motion.span className="day-range-mark" initial={false} animate={{ left: `${at}%` }} transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }} />
      </span>
      <span className="num">H {formatNumber(high, 0)}</span>
    </div>
  );
}

/** Sector indices as a heatmap of today's move, with Nifty 500 breadth beside. */
export function SectorHeatmap() {
  const { data, isLoading } = useQuery({
    queryKey: ['market-indices'],
    queryFn: getMarketIndices,
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
  });
  const byName = new Map(data?.indices.map((idx) => [idx.index, idx]) ?? []);
  const tiles = SECTOR_MARKET_INDICES.map((s) => ({ ...s, row: byName.get(s.index) }))
    .filter((t) => t.row && t.row.changePct !== null)
    .sort((a, b) => b.row!.changePct! - a.row!.changePct!);
  const broad = byName.get('NIFTY 500');

  if (isLoading) return <Skeleton h={150} style={{ marginBottom: 24 }} />;
  if (tiles.length === 0) return null;

  return (
    <section style={{ marginBottom: 24 }}>
      <div className="heat-head">
        <DeskHeading style={{ margin: 0 }}>Sectors today</DeskHeading>
        {broad && broad.advances !== null && broad.declines !== null && (
          <Breadth up={broad.advances} down={broad.declines} flat={broad.unchanged ?? 0} />
        )}
      </div>
      <div className="heat-grid">
        {tiles.map(({ index, label, row }) => {
          const pct = row!.changePct!;
          // colour depth follows the size of the move, capped at ±2.5%
          const depth = Math.round(10 + Math.min(Math.abs(pct) / 2.5, 1) * 48);
          return (
            <div
              key={index}
              className="heat-tile"
              style={{ background: `color-mix(in srgb, var(${pct >= 0 ? '--gain' : '--loss'}) ${depth}%, var(--surface))` }}
              title={INDEX_LABELS[index] ?? index}
            >
              <span className="heat-name">{label}</span>
              <LiveNumber value={pct} className="num heat-pct">
                {pct >= 0 ? '+' : ''}
                {formatNumber(pct, 2)}%
              </LiveNumber>
              <span className="num heat-val">{formatNumber(row!.last!, 0)}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** How many Nifty 500 stocks are up, flat and down today. */
function Breadth({ up, down, flat }: { up: number; down: number; flat: number }) {
  const total = up + down + flat || 1;
  return (
    <div className="breadth" aria-label={`Nifty 500 today: ${up} up, ${down} down, ${flat} unchanged`}>
      <span className="num gain">{up} up</span>
      <span className="breadth-bar" aria-hidden>
        <motion.span className="breadth-up" initial={{ width: 0 }} animate={{ width: `${(up / total) * 100}%` }} transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }} />
        <span className="breadth-flat" style={{ width: `${(flat / total) * 100}%` }} />
        <motion.span className="breadth-down" initial={{ width: 0 }} animate={{ width: `${(down / total) * 100}%` }} transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }} />
      </span>
      <span className="num loss">{down} down</span>
      <span className="muted breadth-of">in the Nifty 500</span>
    </div>
  );
}

function displayIndexName(name: string): string {
  return name
    .replace(/^NIFTY\b/, 'Nifty')
    .replace(/\bNEXT\b/g, 'Next')
    .replace(/\bMIDCAP\b/g, 'Midcap');
}

export function MarketPulse() {
  const [range, setRange] = useState<MarketRange>('1D');
  const { data, isError, isLoading, refetch, dataUpdatedAt, isFetching } = useQuery({
    queryKey: ['market-indices'],
    queryFn: getMarketIndices,
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
  });
  const byName = new Map(data?.indices.map((idx) => [idx.index, idx]) ?? []);

  return (
    <section style={{ marginBottom: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8, flexWrap: 'wrap' }}>
        <DeskHeading style={{ margin: 0 }}>Market pulse</DeskHeading>
        {dataUpdatedAt > 0 && <UpdatedAgo at={dataUpdatedAt} fetching={isFetching} />}
      </div>
      <MarketRangeStrip
        range={range}
        onRangeChange={setRange}
        ariaLabel="Market change range"
      />
      {isError && (
        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <h3 style={{ fontSize: 14, marginBottom: 4 }}>NSE market feed is temporarily unavailable</h3>
          <p className="muted" style={{ fontSize: 12.5, marginBottom: 10 }}>
            Index cards only show verified source data. Try again in a moment.
          </p>
          <button className="btn btn-ghost" onClick={() => refetch()}>
            Refresh market data
          </button>
        </div>
      )}
      <div className="grid-4">
        {BROAD_MARKET_INDICES.map((name, i) => {
          const idx = byName.get(name);
          if (isLoading || !idx) return <Skeleton key={name} h={146} />;
          const change = rangeChange(idx, range);
          const spark = [
            idx.oneYearAgoVal,
            idx.oneMonthAgoVal,
            idx.oneWeekAgoVal,
            idx.previousDayVal ?? idx.previousClose,
            idx.open,
            idx.low,
            idx.high,
            idx.last,
          ].filter((v): v is number => v !== null && Number.isFinite(v));
          return (
            <motion.div
              key={name}
              className="card"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: i * 0.05, duration: 0.3 }}
              style={{ padding: '14px 16px' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <strong style={{ fontWeight: 600, fontSize: 14 }}>{displayIndexName(name)}</strong>
                {change.pct !== null && (
                  <span className={`num ${change.pct >= 0 ? 'gain' : 'loss'}`} style={{ fontWeight: 600, fontSize: 14 }}>
                    {formatPercent(change.pct, 2, true)}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, marginTop: 4 }}>
                <LiveNumber value={idx.last} className="num">
                  <span style={{ fontSize: 20, fontWeight: 650 }}>{idx.last !== null ? formatNumber(idx.last, 2) : '-'}</span>
                </LiveNumber>
                <span className="num" style={{ fontSize: 12.5, fontWeight: 600 }}>
                  {change.points !== null ? (
                    <Signed value={change.points}>{formatNumber(change.points, 2)}</Signed>
                  ) : (
                    '-'
                  )}
                </span>
              </div>
              <div style={{ margin: '8px 0 6px' }}>
                <Sparkline
                  values={spark}
                  width={200}
                  height={36}
                  color={change.pct !== null && change.pct < 0 ? 'var(--loss)' : 'var(--series-1)'}
                />
              </div>
              <DayRange low={idx.low} high={idx.high} last={idx.last} />
              <div className="muted" style={{ fontSize: 11.5, display: 'grid', gap: 2 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{rangeLabel(idx, range)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Open {idx.open !== null ? formatNumber(idx.open, 0) : '-'}</span>
                  <span>A/D {idx.advances ?? '-'}/{idx.declines ?? '-'}</span>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>
    </section>
  );
}

/* ---------------- best & worst desk ---------------- */

interface LeaderRow {
  name: string;
  schemeCode: number | null;
  cat: string;
  y1: number | null;
  y3: number | null;
}

interface DeskData {
  generatedAt: string;
  frontRunners: LeaderRow[];
  roughYear: LeaderRow[];
  categories: { display: string; avg3y: number }[];
}

function shortName(name: string): string {
  return name.replace(/growth|direct|plan|fund/gi, '').replace(/\s+/g, ' ').trim();
}

export function DeskBestWorst() {
  const [data, setData] = useState<DeskData | null>(null);

  useEffect(() => {
    let alive = true;
    import('../data/leaders.json').then((mod) => {
      if (!alive) return;
      const raw = mod.default as unknown as {
        generatedAt: string;
        categories: { display: string; group: string; funds: Record<string, unknown>[] }[];
      };
      const growthCats = raw.categories.filter((c) => c.group !== 'Debt');
      const all: LeaderRow[] = growthCats.flatMap((c) =>
        c.funds.map((f) => {
          const returns = f.returns as { y1: number | null; y3: number | null };
          return {
            name: f.name as string,
            schemeCode: f.schemeCode as number | null,
            cat: c.display,
            y1: returns.y1 || null,
            y3: returns.y3 || null,
          };
        }),
      );
      const seen = new Set<number>();
      const dedup = all.filter((f) => {
        if (!f.schemeCode || seen.has(f.schemeCode)) return false;
        seen.add(f.schemeCode);
        return true;
      });
      const frontRunners = dedup
        .filter((f) => f.y3 !== null)
        .sort((a, b) => b.y3! - a.y3!)
        .slice(0, 6);
      const roughYear = dedup
        .filter((f) => f.y1 !== null)
        .sort((a, b) => a.y1! - b.y1!)
        .slice(0, 6);
      const categories = growthCats
        .map((c) => {
          const top5 = c.funds
            .slice(0, 5)
            .map((f) => (f.returns as { y3: number | null }).y3)
            .filter((v): v is number => v !== null && v !== 0);
          return {
            display: c.display,
            avg3y: top5.length ? top5.reduce((s, v) => s + v, 0) / top5.length : NaN,
          };
        })
        .filter((c) => Number.isFinite(c.avg3y))
        .sort((a, b) => b.avg3y - a.avg3y);

      setData({ generatedAt: raw.generatedAt, frontRunners, roughYear, categories });
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!data) {
    return (
      <div className="grid-3" style={{ marginBottom: 24 }}>
        <Skeleton h={280} />
        <Skeleton h={280} />
        <Skeleton h={280} />
      </div>
    );
  }

  return (
    <section style={{ marginBottom: 24 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <DeskHeading>Across the market</DeskHeading>
        <span className="muted" style={{ fontSize: 11.5 }}>as of {formatDate(data.generatedAt)}</span>
      </div>
      <div className="grid-3">
        <DeskCard
          icon={<TrendingUp size={15} style={{ color: 'var(--gain)' }} />}
          title="Front-runners, 3 years"
          rows={data.frontRunners.map((f) => ({
            key: f.schemeCode!,
            label: shortName(f.name),
            sub: f.cat,
            value: f.y3!,
            to: `/fund/${f.schemeCode}`,
          }))}
          suffix=" p.a."
          delay={0}
        />
        <DeskCard
          icon={<TrendingDown size={15} style={{ color: 'var(--loss)' }} />}
          title="Leaders in a rough year"
          rows={data.roughYear.map((f) => ({
            key: f.schemeCode!,
            label: shortName(f.name),
            sub: f.cat,
            value: f.y1!,
            to: `/fund/${f.schemeCode}`,
          }))}
          suffix=" · 1y"
          delay={0.08}
        />
        <motion.div
          className="card card-pad"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.16, duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
        >
          <h3 style={{ fontSize: 14.5, display: 'flex', alignItems: 'center', gap: 7, marginBottom: 12 }}>
            Categories, ranked
          </h3>
          <div style={{ display: 'grid', gap: 8 }}>
            {data.categories.slice(0, 6).map((c, i) => {
              const max = data.categories[0].avg3y;
              return (
                <Link key={c.display} to="/leaders" style={{ textDecoration: 'none', color: 'inherit' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 3 }}>
                    <span style={{ color: 'var(--ink-secondary)' }}>{c.display}</span>
                    <span className="num gain" style={{ fontWeight: 600 }}>
                      {formatPercent(c.avg3y, 1)}
                    </span>
                  </div>
                  <div style={{ background: 'var(--surface-sunken)', borderRadius: 3, height: 6 }}>
                    <div
                      className="grow-x"
                      style={{
                        width: `${Math.max((c.avg3y / max) * 100, 4)}%`,
                        background: 'var(--indigo)',
                        opacity: 0.75,
                        height: '100%',
                        borderRadius: 3,
                        animationDelay: `${i * 60}ms`,
                      }}
                    />
                  </div>
                </Link>
              );
            })}
          </div>
          <p className="muted" style={{ fontSize: 11, marginTop: 10 }}>
            Average 3-year return of each category’s top five.
          </p>
        </motion.div>
      </div>
    </section>
  );
}

function DeskHeading({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <h2
      style={{
        fontSize: 17,
        fontWeight: 600,
        letterSpacing: '-0.012em',
        color: 'var(--ink)',
        margin: '0 0 12px',
        ...style,
      }}
    >
      {children}
    </h2>
  );
}

function DeskCard({
  icon,
  title,
  rows,
  suffix,
  delay,
}: {
  icon: React.ReactNode;
  title: string;
  rows: { key: number; label: string; sub: string; value: number; to: string }[];
  suffix: string;
  delay: number;
}) {
  return (
    <motion.div
      className="card card-pad"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
    >
      <h3 style={{ fontSize: 14.5, display: 'flex', alignItems: 'center', gap: 7, marginBottom: 12 }}>
        {icon} {title}
      </h3>
      <div style={{ display: 'grid', gap: 2 }}>
        {rows.map((r, i) => (
          <Link
            key={r.key}
            to={r.to}
            style={{
              display: 'flex',
              alignItems: 'baseline',
              gap: 8,
              padding: '6px 8px',
              margin: '0 -8px',
              borderRadius: 8,
              textDecoration: 'none',
              color: 'inherit',
            }}
            className="desk-row"
          >
            <span className="mono muted" style={{ fontSize: 10.5, width: 14 }}>
              {i + 1}
            </span>
            <span style={{ flex: 1, fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {r.label}
              <span className="muted" style={{ fontSize: 11, display: 'block', fontWeight: 400 }}>
                {r.sub}
              </span>
            </span>
            <span className="num" style={{ fontWeight: 600, fontSize: 13.5, whiteSpace: 'nowrap' }}>
              <Signed value={r.value}>{formatPercent(r.value, 1, true)}</Signed>
              <span className="muted" style={{ fontWeight: 400, fontSize: 10.5 }}>{suffix}</span>
            </span>
          </Link>
        ))}
      </div>
    </motion.div>
  );
}

/* ---------------- watchlist pulse ---------------- */

const LIVE_REFETCH = 15 * 60 * 1000; // re-check for fresh NAVs every 15 min

export function WatchlistPulse() {
  const { watchlist, toggleWatch } = useAppState();
  const tracked = watchlist.slice(0, 8);
  const queries = useQueries({
    queries: tracked.map((w) => ({
      queryKey: ['fund', w.schemeCode],
      queryFn: () => getFund(w.schemeCode),
      staleTime: LIVE_REFETCH,
      refetchInterval: LIVE_REFETCH,
    })),
  });

  if (tracked.length === 0) return null;

  return (
    <section style={{ marginBottom: 24 }}>
      <DeskHeading>
        <Star size={12} style={{ color: 'var(--marigold)', marginRight: 6, verticalAlign: '-1px' }} />
        Your watchlist today
      </DeskHeading>
      <div className="card" style={{ padding: '6px 10px' }}>
        {tracked.map((w, i) => {
          const fund = queries[i].data;
          if (!fund) {
            return (
              <div key={w.schemeCode} style={{ padding: '10px 8px' }}>
                <Skeleton h={20} />
              </div>
            );
          }
          const dayChange =
            fund.previous !== null
              ? ((fund.latest.nav - fund.previous.nav) / fund.previous.nav) * 100
              : null;
          const oneY = trailingReturns(fund.series).find((t) => t.label === '1Y');
          return (
            <motion.div
              key={w.schemeCode}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.05, duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                padding: '9px 8px',
                borderBottom: i < tracked.length - 1 ? '1px solid var(--hairline)' : 'none',
              }}
            >
              <Link
                to={`/fund/${w.schemeCode}`}
                style={{ flex: '1 1 220px', fontSize: 13.5, fontWeight: 600, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                {shortName(fund.meta.schemeName)}
              </Link>
              <span className="wl-spark">
                <Sparkline values={fund.series.slice(-30).map((p) => p.nav)} width={90} height={24}
                  color={dayChange !== null && dayChange < 0 ? 'var(--loss)' : 'var(--series-1)'} />
              </span>
              <span className="num muted" style={{ fontSize: 12, width: 84, textAlign: 'right' }}>
                ₹{fund.latest.nav.toFixed(2)}
              </span>
              <span className="num" style={{ width: 74, textAlign: 'right', fontWeight: 600, fontSize: 13 }}>
                {dayChange !== null ? (
                  <Signed value={dayChange}>{formatPercent(dayChange, 2, true)}</Signed>
                ) : (
                  '-'
                )}
              </span>
              <span className="num muted" style={{ width: 86, textAlign: 'right', fontSize: 12 }}>
                {oneY ? <>1y <Signed value={oneY.value}>{formatPercent(oneY.value, 1, true)}</Signed></> : ''}
              </span>
              <button
                className="icon-btn"
                style={{ width: 26, height: 26, border: 'none' }}
                aria-label={`Remove ${w.schemeName} from watchlist`}
                onClick={() => toggleWatch(w.schemeCode, w.schemeName)}
              >
                <X size={12} />
              </button>
            </motion.div>
          );
        })}
      </div>
    </section>
  );
}
