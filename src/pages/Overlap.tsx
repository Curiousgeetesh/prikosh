import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { portfolioOverlap, type Holding } from '../lib/analytics';
import { getBundledHoldings } from '../lib/api';
import { formatDate, formatNumber, tidySchemeName } from '../lib/format';
import { useFund, useHoldings } from '../hooks/useFundData';
import { FundSearchBox } from '../components/FundSearchBox';
import { WeightBars } from '../components/charts';
import { EmptyState, Explain, PageHeader, Section, Skeleton } from '../components/ui';

const TIER_COPY: Record<string, { label: string; tone: string; body: string }> = {
  none: {
    label: 'No overlap',
    tone: 'var(--gain)',
    body: 'These two portfolios share practically nothing — holding both genuinely spreads your bets.',
  },
  low: {
    label: 'Low overlap',
    tone: 'var(--gain)',
    body: 'A small shared core, mostly different bets — holding both adds real diversification.',
  },
  moderate: {
    label: 'Moderate overlap',
    tone: 'var(--marigold-ink)',
    body: 'A meaningful chunk of your money would ride the same stocks twice. Worth knowing before you add both.',
  },
  significant: {
    label: 'Significant overlap',
    tone: 'var(--loss)',
    body: 'These funds largely own the same portfolio — the second fund adds fees, not much diversification.',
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
  const a = usePickedFund('a');
  const b = usePickedFund('b');
  const [bundleInfo, setBundleInfo] = useState<{ generatedAt: string; count: number } | null>(null);
  useEffect(() => {
    getBundledHoldings().then((bundle) => {
      if (bundle) setBundleInfo({ generatedAt: bundle.generatedAt, count: Object.keys(bundle.funds).length });
    });
  }, []);
  return (
    <div className="page">
      <PageHeader
        eyebrow="Portfolio overlap"
        title="Are you buying the same stocks twice?"
        sub="Two funds can look different on the label and still own the same companies underneath. Pick two — PriKosh compares their disclosed portfolios stock by stock and sector by sector."
      />
      <div className="grid-2" style={{ marginBottom: 8 }}>
        <FundSlot title="Fund A" picked={a.code} onPick={a.set} accent="var(--series-1)" />
        <FundSlot title="Fund B" picked={b.code} onPick={b.set} accent="var(--series-3)" />
      </div>
      <p className="muted" style={{ fontSize: 12.5, marginBottom: 20 }}>
        Stock-level portfolios come from AMC monthly disclosures
        {bundleInfo
          ? ` (snapshot ${formatDate(bundleInfo.generatedAt)}, ${bundleInfo.count} popular funds bundled — category leaders load instantly; other funds are fetched live when possible).`
          : '.'}
      </p>
      {a.code && b.code ? (
        <OverlapResult codeA={a.code} codeB={b.code} />
      ) : (
        <EmptyState
          title="Pick two funds to compare"
          body="Tip: start from the Category leaders page — every fund there has its portfolio bundled, so the comparison is instant."
        />
      )}
    </div>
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
            Couldn’t load this fund’s data — pick another.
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
          )}. Debt and very new funds often can’t be compared this way — try one of the covered equity or hybrid funds (everything on the Category leaders page works).`}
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
            <Explain text="Overlap adds up the smaller of the two weights for every shared stock — the share of your money that moves identically in both funds. Equity portions only." />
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
                    <td className="muted">{c.sector ?? '—'}</td>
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
        {formatNumber(pct, 1)}%
      </text>
    </svg>
  );
}
