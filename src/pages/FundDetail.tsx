import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { CalendarRange, Layers, Scale, Star } from 'lucide-react';
import {
  DEFAULT_RISK_FREE,
  addMonthsClamped,
  calendarYearReturns,
  drawdownSeries,
  monthlyReturns,
  relativeMetrics,
  riskMetrics,
  rollingReturns,
  simulateSIP,
  trailingReturns,
  type NavPoint,
} from '../lib/analytics';
import {
  formatDate,
  formatINRCompact,
  formatNumber,
  formatPercent,
  tidySchemeName,
} from '../lib/format';
import { storage } from '../lib/storage';
import { BENCHMARKS, benchmarkForFund } from '../lib/benchmarks';
import { useFactsheet, useFund, useHoldings, useKuveraMeta } from '../hooks/useFundData';
import { FundVerdict } from '../components/FundVerdict';
import { useTitle } from '../hooks/useTitle';
import { useAppState } from '../hooks/useAppState';
import {
  DrawdownChart,
  MonthHeatmap,
  TimeLineChart,
  ValueBarChart,
  WeightBars,
} from '../components/charts';
import { ErrorState, Explain, MetricTile, Section, Signed, Skeleton } from '../components/ui';

const RANGES = [
  { label: '6M', months: 6 },
  { label: '1Y', months: 12 },
  { label: '3Y', months: 36 },
  { label: '5Y', months: 60 },
  { label: 'Max', months: 0 },
] as const;

export default function FundDetail() {
  const { schemeCode } = useParams();
  const code = Number(schemeCode);
  const { data: fund, isLoading, error, refetch } = useFund(Number.isFinite(code) ? code : null);
  const { data: kuvera } = useKuveraMeta(fund?.meta.schemeName);
  const { data: factsheet } = useFactsheet(Number.isFinite(code) ? code : null);
  const { data: holdingsData } = useHoldings(Number.isFinite(code) ? code : null);
  const { isWatched, toggleWatch } = useAppState();
  useTitle(fund ? tidySchemeName(fund.meta.schemeName) : null);

  const [range, setRange] = useState<(typeof RANGES)[number]['label']>('Max');
  const [logScale, setLogScale] = useState(false);
  const [rollWindow, setRollWindow] = useState(3);
  const [riskFree, setRiskFree] = useState(DEFAULT_RISK_FREE);
  const [benchmark, setBenchmark] = useState(BENCHMARKS[0]);
  const { data: benchFund } = useFund(benchmark.schemeCode);

  useEffect(() => {
    if (fund) {
      storage.pushRecent({ schemeCode: fund.meta.schemeCode, schemeName: fund.meta.schemeName });
      window.scrollTo({ top: 0 });
    }
  }, [fund?.meta.schemeCode]); // eslint-disable-line react-hooks/exhaustive-deps

  // pick the beta/alpha proxy from the fund's own declared benchmark
  useEffect(() => {
    if (fund) setBenchmark(benchmarkForFund(factsheet?.benchmark, fund.meta.schemeCategory));
  }, [fund?.meta.schemeCode, factsheet?.benchmark]); // eslint-disable-line react-hooks/exhaustive-deps

  const series = useMemo(() => fund?.series ?? [], [fund]);

  const visibleSeries = useMemo(() => {
    const months = RANGES.find((r) => r.label === range)?.months ?? 0;
    if (!months || series.length === 0) return series;
    const from = addMonthsClamped(series[series.length - 1].date, -months);
    return series.filter((p) => p.date >= from);
  }, [series, range]);

  const trailing = useMemo(() => trailingReturns(series), [series]);
  const years = useMemo(() => calendarYearReturns(series), [series]);
  const months = useMemo(() => monthlyReturns(series), [series]);
  const rolling = useMemo(() => rollingReturns(series, rollWindow), [series, rollWindow]);
  const risk = useMemo(() => riskMetrics(series, 3, riskFree), [series, riskFree]);
  const rel = useMemo(
    () => (benchFund ? relativeMetrics(series, benchFund.series, 3, riskFree) : null),
    [series, benchFund, riskFree],
  );
  const drawdown = useMemo(
    () => drawdownSeries(series).map((p) => ({ t: p.date.getTime(), v: p.value })),
    [series],
  );

  // the hook every visitor understands: what a ₹10k monthly SIP actually did
  const sipTeaser = useMemo(() => {
    if (series.length < 300) return null;
    const end = series[series.length - 1].date;
    const tenYearsAgo = addMonthsClamped(end, -120);
    const start = tenYearsAgo < series[0].date ? series[0].date : tenYearsAgo;
    const r = simulateSIP(series, 10_000, start, end);
    if (!r || r.instalments < 24) return null;
    return { ...r, start };
  }, [series]);

  // best & worst holding periods across window lengths, from every start date
  const bestWorst = useMemo(
    () =>
      [1, 3, 5]
        .map((w) => {
          const r = rollingReturns(series, w, 10);
          if (!r) return null;
          const best = r.points.reduce((m, p) => (p.value > m.value ? p : m), r.points[0]);
          const worst = r.points.reduce((m, p) => (p.value < m.value ? p : m), r.points[0]);
          return { window: w, best, worst };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null),
    [series],
  );

  if (error) {
    return (
      <div className="page">
        <ErrorState
          message={error instanceof Error ? error.message : 'The NAV service did not respond.'}
          retry={() => refetch()}
        />
      </div>
    );
  }

  if (isLoading || !fund) {
    return (
      <div className="page">
        <Skeleton h={34} w={420} style={{ marginBottom: 10 }} />
        <Skeleton h={16} w={280} style={{ marginBottom: 26 }} />
        <div className="grid-4" style={{ marginBottom: 20 }}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} h={92} />
          ))}
        </div>
        <Skeleton h={320} />
      </div>
    );
  }

  const dayChange =
    fund.previous !== null
      ? ((fund.latest.nav - fund.previous.nav) / fund.previous.nav) * 100
      : null;
  const watched = isWatched(fund.meta.schemeCode);
  const oneY = trailing.find((t) => t.label === '1Y');
  const threeY = trailing.find((t) => t.label === '3Y');
  const equityHoldings = (holdingsData?.holdings ?? []).filter(
    (h) => !h.nature || h.nature === 'EQUITY',
  );

  return (
    <div className="page">
      {/* ---------- header ---------- */}
      <motion.header
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        style={{ marginBottom: 22 }}
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <span className="badge badge-indigo">{fund.meta.fundHouse}</span>
          <span className="badge">{fund.meta.schemeCategory}</span>
          {kuvera?.riskLevel && <span className="badge">{kuvera.riskLevel}</span>}
          {kuvera?.fundRating != null && <span className="badge">★ {kuvera.fundRating}/5</span>}
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
          <h1 className="page-title" style={{ flex: '1 1 420px' }}>
            {tidySchemeName(fund.meta.schemeName)}
          </h1>
          <button
            className="btn btn-ghost"
            onClick={() => toggleWatch(fund.meta.schemeCode, fund.meta.schemeName)}
          >
            <Star
              size={15}
              fill={watched ? 'var(--marigold)' : 'none'}
              style={{ color: watched ? 'var(--marigold)' : 'currentColor' }}
            />
            {watched ? 'On watchlist' : 'Watch'}
          </button>
        </div>
        <p className="muted" style={{ fontSize: 13, marginTop: 6 }}>
          Tracking since {formatDate(fund.launched)} · {series.length.toLocaleString('en-IN')} NAV
          points
          {kuvera?.fundManagers.length ? ` · Managed by ${kuvera.fundManagers.join(', ')}` : ''}
        </p>
      </motion.header>

      <FundVerdict
        category={fund.meta.schemeCategory}
        schemeName={fund.meta.schemeName}
        trailing={trailing}
        categoryAvg={factsheet?.categoryAvg ?? null}
        worstFall={risk?.maxDrawdown ?? null}
        expenseRatio={kuvera?.expenseRatio ?? null}
      />

      {/* ---------- KPI tiles ---------- */}
      <div className="grid-4" style={{ marginBottom: 20 }}>
        <MetricTile
          label={`NAV · ${formatDate(fund.latest.date)}`}
          value={`₹${formatNumber(fund.latest.nav)}`}
          sub={
            dayChange !== null ? (
              <Signed value={dayChange}>{formatPercent(dayChange, 2, true)} today</Signed>
            ) : undefined
          }
          explainKey="nav"
          big
        />
        <MetricTile
          label="3y returns"
          value={threeY ? formatPercent(threeY.value, 1) : '-'}
          tone={threeY && threeY.value >= 0 ? 'gain' : 'loss'}
          sub={oneY ? <>1y: {formatPercent(oneY.value, 1)}</> : undefined}
          explainKey="cagr"
          big
        />
        <MetricTile
          label="Expense ratio"
          value={kuvera?.expenseRatio != null ? `${formatNumber(kuvera.expenseRatio)}%` : '-'}
          sub={kuvera?.aumCr != null ? `AUM ${formatINRCompact(kuvera.aumCr * 1e7)}` : undefined}
          explainKey="expenseRatio"
          big
        />
        <MetricTile
          label="Worst fall (3y)"
          value={risk ? formatPercent(risk.maxDrawdown, 1) : '-'}
          tone={risk && risk.maxDrawdown < -1 ? 'loss' : null}
          sub={
            risk
              ? `${formatDate(risk.maxDrawdownPeak)} → ${formatDate(risk.maxDrawdownTrough)}`
              : undefined
          }
          explainKey="maxDrawdown"
          big
        />
      </div>

      {/* ---------- the ₹10k story ---------- */}
      {sipTeaser && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="card"
          style={{
            marginBottom: 20,
            padding: '14px 18px',
            borderLeft: '3px solid var(--marigold)',
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            flexWrap: 'wrap',
          }}
        >
          <p style={{ fontSize: 14.5, flex: '1 1 380px' }}>
            ₹10,000 invested every month since <strong>{formatDate(sipTeaser.start)}</strong>{' '}
            (₹{formatINRCompact(sipTeaser.invested).slice(1)} in) would be{' '}
            <strong className={sipTeaser.finalValue >= sipTeaser.invested ? 'gain' : 'loss'}>
              {formatINRCompact(sipTeaser.finalValue)}
            </strong>{' '}
            today, with an XIRR of{' '}
            <strong className="num">{formatPercent(sipTeaser.xirr, 1)}</strong>.
          </p>
          <Link
            to={`/calculators?fund=${fund.meta.schemeCode}`}
            className="btn btn-ghost"
            style={{ whiteSpace: 'nowrap' }}
          >
            Try your own dates
          </Link>
        </motion.div>
      )}

      {/* ---------- NAV chart ---------- */}
      <Section
        title="NAV journey"
        right={
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <label style={{ fontSize: 12.5, color: 'var(--ink-secondary)', display: 'flex', gap: 5, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={logScale}
                onChange={(e) => setLogScale(e.target.checked)}
              />
              Log scale
            </label>
            <div className="tabs">
              {RANGES.map((r) => (
                <button
                  key={r.label}
                  className={`tab${range === r.label ? ' active' : ''}`}
                  onClick={() => setRange(r.label)}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        }
      >
        <TimeLineChart
          series={[
            {
              name: 'NAV',
              color: 'var(--series-1)',
              points: visibleSeries.map((p: NavPoint) => ({ t: p.date.getTime(), v: p.nav })),
            },
          ]}
          valueKind="number"
          logScale={logScale}
          height={320}
        />
      </Section>

      {/* ---------- trailing returns ---------- */}
      <Section
        title="Returns so far"
        sub="Up to 1 year these are absolute; beyond 1 year they are annualised (CAGR)."
        explainKey="trailingReturn"
      >
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                {trailing.map((t) => (
                  <th key={t.label} className="r" style={{ textAlign: 'center' }}>
                    {t.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {trailing.map((t) => (
                  <td key={t.label} style={{ textAlign: 'center' }}>
                    <Signed value={t.value}>
                      <strong>{formatPercent(t.value, 1)}</strong>
                    </Signed>
                    {t.annualised && (
                      <span className="muted" style={{ fontSize: 10, display: 'block' }}>
                        p.a.
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </Section>

      {/* ---------- calendar years ---------- */}
      <Section
        title="Year by year"
        sub={years.some((y) => y.partial) ? 'The current year is till date, not complete.' : undefined}
        explainKey="calendarReturn"
      >
        <ValueBarChart
          data={years.map((y) => ({ label: y.partial ? `${y.year}*` : String(y.year), value: y.value }))}
        />
      </Section>

      {/* ---------- rolling returns ---------- */}
      <Section
        title="Rolling returns: the consistency test"
        explainKey="rollingReturn"
        right={
          <div className="tabs">
            {[1, 3, 5].map((w) => (
              <button
                key={w}
                className={`tab${rollWindow === w ? ' active' : ''}`}
                onClick={() => setRollWindow(w)}
              >
                {w}y window
              </button>
            ))}
          </div>
        }
      >
        {rolling ? (
          <>
            <div className="grid-4" style={{ marginBottom: 16 }}>
              <MetricTile label="Average" value={formatPercent(rolling.mean, 1)} />
              <MetricTile
                label="Best window"
                value={formatPercent(rolling.max, 1)}
                tone="gain"
              />
              <MetricTile
                label="Worst window"
                value={formatPercent(rolling.min, 1)}
                tone={rolling.min < 0 ? 'loss' : null}
              />
              <MetricTile
                label="Ended in profit"
                value={formatPercent(rolling.positivePct, 0)}
                sub={`${rolling.count.toLocaleString('en-IN')} windows tested`}
                explainKey="rollingPositive"
              />
            </div>
            <TimeLineChart
              series={[
                {
                  name: `${rollWindow}y rolling CAGR`,
                  color: 'var(--series-5)',
                  points: rolling.points.map((p) => ({ t: p.date.getTime(), v: p.value })),
                },
              ]}
              valueKind="percent"
              height={240}
            />
            <div style={{ marginTop: 18 }}>
              <h3 style={{ fontSize: 13.5, color: 'var(--ink-secondary)', marginBottom: 10 }}>
                Where the {rollWindow}-year windows landed
              </h3>
              <WeightBars
                rows={rolling.bands.map((b) => ({ label: b.label, value: b.share }))}
                color="var(--series-5)"
                max={100}
                labelWidth={90}
              />
            </div>
          </>
        ) : (
          <p className="muted" style={{ fontSize: 13.5 }}>
            This fund doesn’t have enough history for {rollWindow}-year rolling windows yet. Try a
            shorter window.
          </p>
        )}
      </Section>

      {/* ---------- best & worst ---------- */}
      {(bestWorst.length > 0 || years.length > 1) && (
        <Section
          title="The best and worst of it"
          sub="What actually happened to investors who entered at the luckiest and unluckiest moments."
        >
          {years.length > 1 && (
            <div className="grid-2" style={{ marginBottom: bestWorst.length ? 16 : 0 }}>
              {(() => {
                const complete = years.filter((y) => !y.partial);
                if (complete.length === 0) return null;
                const best = complete.reduce((m, y) => (y.value > m.value ? y : m));
                const worst = complete.reduce((m, y) => (y.value < m.value ? y : m));
                return (
                  <>
                    <MetricTile
                      label={`Best year · ${best.year}`}
                      value={formatPercent(best.value, 1, true)}
                      tone="gain"
                    />
                    <MetricTile
                      label={`Worst year · ${worst.year}`}
                      value={formatPercent(worst.value, 1, true)}
                      tone={worst.value < 0 ? 'loss' : null}
                    />
                  </>
                );
              })()}
            </div>
          )}
          {bestWorst.length > 0 && (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Holding period</th>
                    <th className="r">Best run</th>
                    <th>Started</th>
                    <th className="r">Worst run</th>
                    <th>Started</th>
                  </tr>
                </thead>
                <tbody>
                  {bestWorst.map(({ window, best, worst }) => (
                    <tr key={window}>
                      <td style={{ fontWeight: 600 }}>{window} year{window > 1 ? 's' : ''}</td>
                      <td className="r">
                        <span className="gain" style={{ fontWeight: 600 }}>
                          {formatPercent(best.value, 1, true)} p.a.
                        </span>
                      </td>
                      <td className="muted">{formatDate(best.date)}</td>
                      <td className="r">
                        <span className={worst.value < 0 ? 'loss' : undefined} style={{ fontWeight: 600 }}>
                          {formatPercent(worst.value, 1, true)} p.a.
                        </span>
                      </td>
                      <td className="muted">{formatDate(worst.date)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div style={{ marginTop: 8 }}>
            <Explain text="Longer holding periods squeeze the gap between best and worst. That narrowing is what “time in the market” actually means." />
          </div>
        </Section>
      )}

      {/* ---------- risk ---------- */}
      <Section
        title="Risk, measured"
        sub="Computed on the last 3 years of daily NAVs."
        right={
          <label style={{ fontSize: 12.5, color: 'var(--ink-secondary)', display: 'flex', gap: 6, alignItems: 'center' }}>
            Risk-free rate
            <input
              className="input"
              style={{ width: 72, padding: '5px 8px', fontSize: 13 }}
              type="number"
              step={0.25}
              min={0}
              max={15}
              value={riskFree}
              onChange={(e) => setRiskFree(Number(e.target.value) || 0)}
            />
            %
          </label>
        }
      >
        {risk ? (
          <>
            <div className="grid-4" style={{ marginBottom: 6 }}>
              <MetricTile
                label="Volatility"
                value={formatPercent(risk.volatility, 1)}
                explainKey="volatility"
              />
              <MetricTile
                label="Sharpe ratio"
                value={formatNumber(risk.sharpe)}
                tone={risk.sharpe >= 1 ? 'gain' : null}
                explainKey="sharpe"
              />
              <MetricTile
                label="Sortino ratio"
                value={formatNumber(risk.sortino)}
                explainKey="sortino"
              />
              <MetricTile
                label="Below peak now"
                value={formatPercent(risk.currentDrawdown, 1)}
                tone={risk.currentDrawdown < -5 ? 'loss' : null}
                explainKey="currentDrawdown"
              />
            </div>
            {rel && (
              <div className="grid-4" style={{ marginBottom: 16 }}>
                <MetricTile label={`Beta vs ${benchmark.label}`} value={formatNumber(rel.beta)} explainKey="beta" />
                <MetricTile
                  label="Alpha (p.a.)"
                  value={formatPercent(rel.alpha, 1, true)}
                  tone={rel.alpha >= 0 ? 'gain' : 'loss'}
                  explainKey="alpha"
                />
                <MetricTile
                  label="Upside caught"
                  value={formatPercent(rel.upCapture, 0)}
                  explainKey="upCapture"
                />
                <MetricTile
                  label="Downside taken"
                  value={formatPercent(rel.downCapture, 0)}
                  explainKey="downCapture"
                />
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 14, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>Benchmark:</span>
              <div className="tabs">
                {BENCHMARKS.map((b) => (
                  <button
                    key={b.schemeCode}
                    className={`tab${benchmark.schemeCode === b.schemeCode ? ' active' : ''}`}
                    onClick={() => setBenchmark(b)}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
              <span className="muted" style={{ fontSize: 11.5 }}>
                {benchmark.note}
              </span>
            </div>
            <h3 style={{ fontSize: 13.5, color: 'var(--ink-secondary)', marginBottom: 8 }}>
              Every dip below the peak, since launch
            </h3>
            <DrawdownChart points={drawdown} />
          </>
        ) : (
          <p className="muted" style={{ fontSize: 13.5 }}>
            Not enough history yet to measure risk meaningfully (we want at least a few months of
            daily NAVs).
          </p>
        )}
      </Section>

      {/* ---------- monthly heatmap ---------- */}
      <Section title="Month by month" sub="Each cell is that month’s return. The last column compounds the whole year.">
        <MonthHeatmap cells={months} />
      </Section>

      {/* ---------- holdings ---------- */}
      {equityHoldings.length > 0 && (
        <Section
          title="What this fund actually owns"
          sub={
            holdingsData?.asOf
              ? `From the AMC’s monthly disclosure, ${formatDate(holdingsData.asOf)}.`
              : 'From the AMC’s latest monthly disclosure.'
          }
          explainKey="sectorAllocation"
        >
          <div className="grid-2" style={{ alignItems: 'start' }}>
            <div>
              <h3 style={{ fontSize: 13.5, color: 'var(--ink-secondary)', marginBottom: 10 }}>
                Top 10 stocks
              </h3>
              <WeightBars
                rows={equityHoldings.slice(0, 10).map((h) => ({ label: h.name, value: h.weight }))}
              />
            </div>
            <div>
              <h3 style={{ fontSize: 13.5, color: 'var(--ink-secondary)', marginBottom: 10 }}>
                Sector spread
              </h3>
              <WeightBars
                color="var(--series-2)"
                rows={Object.entries(
                  equityHoldings.reduce<Record<string, number>>((acc, h) => {
                    const s = h.sector ?? 'Other';
                    acc[s] = (acc[s] ?? 0) + h.weight;
                    return acc;
                  }, {}),
                )
                  .map(([label, value]) => ({ label, value }))
                  .sort((a, b) => b.value - a.value)
                  .slice(0, 10)}
              />
            </div>
          </div>
        </Section>
      )}

      {/* ---------- fund facts ---------- */}
      {(factsheet || kuvera) && (
        <Section
          title="Fund facts"
          sub="From the AMC’s own disclosures. This is the fine print that changes outcomes."
        >
          <div className="facts-grid">
            <Fact label="Declared benchmark" value={factsheet?.benchmark} explainKey="benchmark" />
            <Fact label="Exit load" value={factsheet?.exitLoad} explainKey="exitLoad" />
            <Fact
              label="Expense ratio"
              value={
                kuvera?.expenseRatio != null
                  ? `${formatNumber(kuvera.expenseRatio)}%${kuvera.expenseRatioDate ? ` (as of ${formatDate(kuvera.expenseRatioDate)})` : ''}`
                  : null
              }
              explainKey="expenseRatio"
            />
            <Fact
              label="Minimum SIP / lumpsum"
              value={
                factsheet?.minSip != null || kuvera?.sipMin != null
                  ? `₹${formatNumber(factsheet?.minSip ?? kuvera?.sipMin ?? 0, 0)} / ₹${formatNumber(factsheet?.minInvestment ?? kuvera?.lumpMin ?? 0, 0)}`
                  : null
              }
            />
            <Fact
              label="Launched"
              value={factsheet?.launchDate ?? formatDate(fund.launched)}
            />
            <Fact label="Structure" value={kuvera?.maturityType ? `${kuvera.maturityType}` : null} />
            <Fact
              label="Portfolio turnover"
              value={
                kuvera?.portfolioTurnover != null
                  ? `${formatNumber(kuvera.portfolioTurnover * 100, 0)}% a year`
                  : null
              }
            />
            <Fact label="Registrar" value={factsheet?.registrar} />
          </div>
          {factsheet?.categoryAvg?.y3 != null && threeY && (
            <p style={{ fontSize: 13.5, marginTop: 14, color: 'var(--ink-secondary)' }}>
              Category average over 3 years: <strong className="num">{formatPercent(factsheet.categoryAvg.y3, 1)}</strong>. This fund:{' '}
              <Signed value={threeY.value - factsheet.categoryAvg.y3}>
                <strong className="num">{formatPercent(threeY.value, 1)}</strong> (
                {formatPercent(threeY.value - factsheet.categoryAvg.y3, 1, true)} vs peers)
              </Signed>
            </p>
          )}
          {(kuvera?.schemeDocsUrl || factsheet?.schemeDocUrl) && (
            <p style={{ fontSize: 13, marginTop: 10 }}>
              <a
                href={kuvera?.schemeDocsUrl ?? factsheet?.schemeDocUrl ?? '#'}
                target="_blank"
                rel="noreferrer"
              >
                Official scheme documents (SID/KIM) at the AMC ↗
              </a>
            </p>
          )}
        </Section>
      )}

      {/* ---------- next steps ---------- */}
      <div className="grid-3">
        <Link to={`/calculators?fund=${fund.meta.schemeCode}`} className="btn btn-ghost" style={{ justifyContent: 'center' }}>
          <CalendarRange size={15} /> Backtest a SIP in this fund
        </Link>
        <Link to={`/compare?funds=${fund.meta.schemeCode}`} className="btn btn-ghost" style={{ justifyContent: 'center' }}>
          <Scale size={15} /> Compare with another fund
        </Link>
        <Link to={`/overlap?a=${fund.meta.schemeCode}`} className="btn btn-ghost" style={{ justifyContent: 'center' }}>
          <Layers size={15} /> Check portfolio overlap
        </Link>
      </div>
    </div>
  );
}

function Fact({
  label,
  value,
  explainKey,
}: {
  label: string;
  value: string | null | undefined;
  explainKey?: string;
}) {
  if (!value) return null;
  return (
    <div>
      <div
        style={{
          fontSize: 12.5,
          fontWeight: 500,
          color: 'var(--ink-muted)',
          marginBottom: 3,
        }}
      >
        {label}
      </div>
      <div style={{ fontSize: 13.5, lineHeight: 1.45 }}>{value}</div>
      {explainKey && <Explain k={explainKey} />}
    </div>
  );
}
