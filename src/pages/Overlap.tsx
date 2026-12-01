import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useQuery } from '@tanstack/react-query';
import { portfolioOverlap, type Holding } from '../lib/analytics';
import { getBundledHoldingsMeta } from '../lib/api';
import { formatDate, formatNumber, formatPercent, tidySchemeName } from '../lib/format';
import { getMarketIndices, rangeChange, rangeLabel, SECTOR_MARKET_INDICES, type MarketRange } from '../lib/market';
import { useFund, useHoldings } from '../hooks/useFundData';
import { FundSearchBox } from '../components/FundSearchBox';
import { WeightBars } from '../components/charts';
import { EmptyState, Explain, PageHeader, Section, Signed, Skeleton } from '../components/ui';
import { useTitle } from '../hooks/useTitle';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { MarketRangeStrip } from '../components/MarketRangeStrip';
import { ExposureMap } from '../components/exposure/ExposureMap';

const TIER_COPY: Record<string, { label: string; tone: string; body: string }> = {
  none: {
    label: 'No overlap',
    tone: 'var(--gain)',
    body: 'These two portfolios share practically nothing. Holding both genuinely spreads your bets.',
  },
  low: {
    label: 'Low overlap',
    tone: 'var(--gain)',
    body: 'A small shared core, mostly different bets. Holding both adds real diversification.',
  },
  moderate: {
    label: 'Moderate overlap',
    tone: 'var(--marigold-ink)',
    body: 'A meaningful chunk of your money would ride the same stocks twice. Worth knowing before you add both.',
  },
  significant: {
    label: 'Significant overlap',
    tone: 'var(--loss)',
    body: 'These funds largely own the same portfolio. The second fund adds fees, not much diversification.',
  },
  extreme: {
    label: 'Near-identical',
    tone: 'var(--loss)',
    body: 'Practically the same portfolio in two wrappers. Pick the cheaper, better-run one and keep just that.',
  },
};

function usePickedFund(param: string) {
  const [params, setParams] = useSearchParams();
  const code = params.get(param) ? Number(params.get(param)) : null;
  const set = (c: number | null) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (c === null) next.delete(param);
      else next.set(param, String(c));
      return next;
    });
  };
  return { code, set };
}

export default function Overlap() {
  useTitle('Portfolio overlap');
  const a = usePickedFund('a');
  const b = usePickedFund('b');
  const [bundleInfo, setBundleInfo] = useState<{ generatedAt: string; count: number } | null>(null);
  useEffect(() => {
    let alive = true;
    getBundledHoldingsMeta().then((bundle) => {
      if (alive && bundle) setBundleInfo({ generatedAt: bundle.generatedAt, count: bundle.count });
    });
    return () => {
      alive = false;
    };
  }, []);
  return (
    <div className="page">
      <PageHeader
        eyebrow="Portfolio overlap"
        title="Are you buying the same stocks twice?"
        sub="Two funds can look different on the label and still own the same companies underneath. Pick two and PriKosh compares their disclosed portfolios stock by stock and sector by sector."
      />
      <div className="grid-2" style={{ marginBottom: 8 }}>
        <FundSlot title="Fund A" picked={a.code} onPick={a.set} accent="var(--series-1)" />
        <FundSlot title="Fund B" picked={b.code} onPick={b.set} accent="var(--series-3)" />
      </div>
      {bundleInfo && (
        <p className="muted" style={{ fontSize: 12, marginBottom: 20 }}>
          Portfolios as of {formatDate(bundleInfo.generatedAt)}
        </p>
      )}
      <ExposureMap portfoliosCovered={bundleInfo?.count ?? null} />
      <SectorPulse />
      {a.code && b.code ? (
        <OverlapResult codeA={a.code} codeB={b.code} />
      ) : (
        <EmptyState
          title="Pick two funds to compare"
          body="Tip: start from the Category leaders page. Every fund there has its portfolio bundled, so the comparison is instant."
        />
      )}
    </div>
  );
}

function SectorPulse() {
  const [enabled, setEnabled] = useState(false);
  const [range, setRange] = useState<MarketRange>('1D');
  useEffect(() => {
    const idleWindow = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (idleWindow.requestIdleCallback) {
      const idle = idleWindow.requestIdleCallback(() => setEnabled(true), { timeout: 1200 });
      return () => idleWindow.cancelIdleCallback?.(idle);
    }
    const timer = window.setTimeout(() => setEnabled(true), 300);
    return () => window.clearTimeout(timer);
  }, []);

  const { data, isError, isLoading, refetch } = useQuery({
    queryKey: ['market-indices'],
    queryFn: getMarketIndices,
    enabled,
    staleTime: 60 * 1000,
    refetchInterval: 60 * 1000,
    retry: 1,
  });
  const byName = new Map(data?.indices.map((idx) => [idx.index, idx]) ?? []);
  const rows = SECTOR_MARKET_INDICES.map((s) => {
    const idx = byName.get(s.index);
    const change = idx ? rangeChange(idx, range) : { points: null, pct: null };
    return { ...s, idx, change };
  }).sort((a, b) => (b.change.pct ?? -Infinity) - (a.change.pct ?? -Infinity));

  return (
    <Section
      title="Sector pulse"
      sub="Live NSE sector index levels. Use this beside your sector weightage: a sector can be hot today and still already too heavy in your portfolio."
    >
      <MarketRangeStrip
        range={range}
        onRangeChange={setRange}
        ariaLabel="Sector change range"
      />
      {isError && (
        <div className="card" style={{ padding: 14, marginBottom: 14 }}>
          <h3 style={{ fontSize: 14, marginBottom: 4 }}>NSE sector feed is temporarily unavailable</h3>
          <p className="muted" style={{ fontSize: 12.5, marginBottom: 10 }}>
            Sector cards only show verified NSE index data. No fallback estimate is shown.
          </p>
          <button className="btn btn-ghost" onClick={() => refetch()}>
            Refresh sector data
          </button>
        </div>
      )}
      <div className="grid-3">
        {rows.map((r) => (
          <div key={r.label} className="card" style={{ padding: '12px 14px' }} title={r.index}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}>
              <strong style={{ fontSize: 13.5 }}>{r.label}</strong>
              {isLoading || r.change.pct === null ? (
                <span className="muted mono">-</span>
              ) : (
                <span className="num" style={{ fontWeight: 700 }}>
                  <Signed value={r.change.pct}>{formatPercent(r.change.pct, 2, true)}</Signed>
                </span>
              )}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, marginTop: 5 }}>
              <span className="num" style={{ fontSize: 16, fontWeight: 800 }}>
                {r.idx?.last !== null && r.idx?.last !== undefined ? formatNumber(r.idx.last, 2) : '-'}
              </span>
              <span className="num" style={{ fontSize: 12.5, fontWeight: 700 }}>
                {r.change.points !== null ? (
                  <Signed value={r.change.points}>{formatNumber(r.change.points, 2)}</Signed>
                ) : (
                  '-'
                )}
              </span>
            </div>
            <div className="muted" style={{ fontSize: 11.5, marginTop: 4, display: 'flex', justifyContent: 'space-between' }}>
              <span>{r.idx ? rangeLabel(r.idx, range) : r.index}</span>
              <span>{r.sector}</span>
            </div>
          </div>
        ))}
      </div>
    </Section>
  );
}

function FundSlot({
  title,
  picked,
  onPick,
  accent,
}: {
  title: string;
  picked: number | null;
  onPick: (c: number | null) => void;
  accent: string;
}) {
  const { data: fund, isError } = useFund(picked);
  return (
    <div className="card card-pad" style={{ borderTop: `3px solid ${accent}` }}>
      <label className="field-label">{title}</label>
      {picked && isError ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="muted" style={{ fontSize: 13.5 }}>
            Couldn’t load this fund’s data. Pick another.
          </span>
          <button
            className="btn btn-ghost"
            style={{ padding: '4px 10px', fontSize: 12.5, marginLeft: 'auto' }}
            onClick={() => onPick(null)}
          >
            Change
          </button>
        </div>
      ) : picked && fund ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 14.5 }}>{tidySchemeName(fund.meta.schemeName)}</strong>
          <button
            className="btn btn-ghost"
            style={{ padding: '4px 10px', fontSize: 12.5, marginLeft: 'auto' }}
            onClick={() => onPick(null)}
          >
            Change
          </button>
        </div>
      ) : picked ? (
        <Skeleton h={38} />
      ) : (
        <FundSearchBox compact onSelect={(code) => onPick(code)} placeholder="Search a fund…" />
      )}
    </div>
  );
}

function OverlapResult({ codeA, codeB }: { codeA: number; codeB: number }) {
  const { data: fundA } = useFund(codeA);
  const { data: fundB } = useFund(codeB);
  const holdA = useHoldings(codeA);
  const holdB = useHoldings(codeB);

  const equity = (rows: Holding[] | undefined) =>
    (rows ?? []).filter((h) => !h.nature || h.nature === 'EQUITY');

  const result = useMemo(() => {
    const ea = equity(holdA.data?.holdings);
    const eb = equity(holdB.data?.holdings);
    if (ea.length < 3 || eb.length < 3) return null;
    return portfolioOverlap(ea, eb);
  }, [holdA.data, holdB.data]);

  if (holdA.isLoading || holdB.isLoading) {
    return (
      <div className="card card-pad">
        <Skeleton h={22} w={300} style={{ marginBottom: 12 }} />
        <Skeleton h={200} />
      </div>
    );
  }

  const missing = [
    !holdA.data || equity(holdA.data.holdings).length < 3 ? fundA?.meta.schemeName : null,
    !holdB.data || equity(holdB.data.holdings).length < 3 ? fundB?.meta.schemeName : null,
  ].filter(Boolean) as string[];

  if (missing.length > 0 || !result) {
    return (
      <EmptyState
        title="Portfolio data isn’t available for this pick"
        body={`We couldn’t find a disclosed stock-level portfolio for: ${missing
          .map((m) => tidySchemeName(m))
          .join(
            ' and ',
          )}. Debt and very new funds often can’t be compared this way. Try one of the covered equity or hybrid funds (everything on the Category leaders page works).`}
      />
    );
  }

  const tier = TIER_COPY[result.tier];
  const nameA = fundA ? tidySchemeName(fundA.meta.schemeName) : 'Fund A';
  const nameB = fundB ? tidySchemeName(fundB.meta.schemeName) : 'Fund B';

  return (
    <>
      {/* headline */}
      <motion.div
        className="card card-pad"
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        style={{ marginBottom: 20 }}
      >
        <div style={{ display: 'flex', gap: 28, alignItems: 'center', flexWrap: 'wrap' }}>
          <VennBadge pct={result.overlapPct} />
          <div style={{ flex: '1 1 300px' }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: tier.tone, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              {tier.label}
            </div>
            <h2 style={{ fontSize: 22, margin: '4px 0 8px' }}>
              {result.commonCount} shared {result.commonCount === 1 ? 'stock' : 'stocks'} ·{' '}
              {formatNumber(result.overlapPct, 1)}% of money in common
            </h2>
            <p style={{ fontSize: 14, color: 'var(--ink-secondary)', maxWidth: 56 * 10 }}>{tier.body}</p>
            <Explain text="Overlap adds up the smaller of the two weights for every shared stock. It shows the share of your money that moves identically in both funds. Equity portions only." />
          </div>
        </div>
      </motion.div>

      {/* common holdings */}
      <Section
        title="The stocks they both own"
        sub={`Sorted by how much of your money overlaps in each. ${nameA} vs ${nameB}.`}
      >
        {result.common.length === 0 ? (
          <p className="muted">No shared stocks at all.</p>
        ) : (
          <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
            <table className="data">
              <thead>
                <tr>
                  <th>Stock</th>
                  <th>Sector</th>
                  <th className="r">In A</th>
                  <th className="r">In B</th>
                  <th className="r">Overlapping</th>
                </tr>
              </thead>
              <tbody>
                {result.common.map((c) => (
                  <tr key={c.name}>
                    <td style={{ fontWeight: 600 }}>{c.name}</td>
                    <td className="muted">{c.sector ?? '-'}</td>
                    <td className="r">{formatNumber(c.weightA, 2)}%</td>
                    <td className="r">{formatNumber(c.weightB, 2)}%</td>
                    <td className="r mono" style={{ fontWeight: 700 }}>
                      {formatNumber(c.min, 2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* sector comparison */}
      <Section
        title="Sector by sector"
        sub="Where each fund concentrates its equity money."
        explainKey="sectorAllocation"
      >
        <div className="grid-2" style={{ alignItems: 'start' }}>
          <div>
            <h3 style={{ fontSize: 13.5, marginBottom: 10, color: 'var(--series-1)' }}>{nameA}</h3>
            <WeightBars
              rows={result.sectorA.slice(0, 9).map((s) => ({ label: s.sector, value: s.weight }))}
              color="var(--series-1)"
            />
          </div>
          <div>
            <h3 style={{ fontSize: 13.5, marginBottom: 10, color: 'var(--series-3)' }}>{nameB}</h3>
            <WeightBars
              rows={result.sectorB.slice(0, 9).map((s) => ({ label: s.sector, value: s.weight }))}
              color="var(--series-3)"
            />
          </div>
        </div>
      </Section>

      {/* unique holdings */}
      <Section title="What each fund brings that the other doesn’t" sub="Top distinct bets on each side.">
        <div className="grid-2" style={{ alignItems: 'start' }}>
          <div>
            <h3 style={{ fontSize: 13.5, marginBottom: 10, color: 'var(--series-1)' }}>
              Only in {nameA} ({result.onlyA.length})
            </h3>
            <WeightBars
              rows={result.onlyA.slice(0, 8).map((h) => ({ label: h.name, value: h.weight }))}
              color="var(--series-1)"
            />
          </div>
          <div>
            <h3 style={{ fontSize: 13.5, marginBottom: 10, color: 'var(--series-3)' }}>
              Only in {nameB} ({result.onlyB.length})
            </h3>
            <WeightBars
              rows={result.onlyB.slice(0, 8).map((h) => ({ label: h.name, value: h.weight }))}
              color="var(--series-3)"
            />
          </div>
        </div>
      </Section>
    </>
  );
}

/** Two-circle badge with the overlap % in the intersection. */
function VennBadge({ pct }: { pct: number }) {
  // shift circles together as overlap grows
  const shift = 34 - (Math.min(pct, 100) / 100) * 22;
  return (
    <svg width="190" height="130" viewBox="0 0 190 130" role="img" aria-label={`${formatNumber(pct, 1)}% portfolio overlap`}>
      <motion.circle
        initial={{ cx: 40 }}
        animate={{ cx: 95 - shift }}
        transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        cy="65"
        r="48"
        fill="var(--series-1)"
        opacity="0.55"
      />
      <motion.circle
        initial={{ cx: 150 }}
        animate={{ cx: 95 + shift }}
        transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        cy="65"
        r="48"
        fill="var(--series-3)"
        opacity="0.55"
      />
      <text
        x="95"
        y="71"
        textAnchor="middle"
        style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 22, fill: 'var(--ink)' }}
      >
        <AnimatedNumber value={pct} format={(n) => `${formatNumber(n, 1)}%`} />
      </text>
    </svg>
  );
}
