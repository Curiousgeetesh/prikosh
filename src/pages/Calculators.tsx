import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  requiredSIP,
  simulateLumpsum,
  simulateSIP,
  simulateSWP,
  trailingReturns,
} from '../lib/analytics';
import {
  formatDate,
  formatINR,
  formatINRCompact,
  formatPercent,
  tidySchemeName,
  toISODate,
} from '../lib/format';
import { useFund } from '../hooks/useFundData';
import { FundSearchBox } from '../components/FundSearchBox';
import { GrowthChart } from '../components/charts';
import { EmptyState, Explain, MetricTile, PageHeader, Section, Signed, Skeleton } from '../components/ui';
import { useTitle } from '../hooks/useTitle';
import { AnimatedNumber } from '../components/AnimatedNumber';

type Mode = 'sip' | 'stepup' | 'swp' | 'lumpsum' | 'goal';

const MODES: { key: Mode; label: string }[] = [
  { key: 'sip', label: 'SIP between dates' },
  { key: 'stepup', label: 'Step-up SIP' },
  { key: 'swp', label: 'SWP between dates' },
  { key: 'lumpsum', label: 'Lumpsum' },
  { key: 'goal', label: 'Goal planner' },
];

export default function Calculators() {
  useTitle('SIP & SWP lab');
  const [params, setParams] = useSearchParams();
  const fundCode = params.get('fund') ? Number(params.get('fund')) : null;
  const { data: fund, isLoading } = useFund(fundCode);
  const [mode, setMode] = useState<Mode>('sip');

  return (
    <div className="page">
      <PageHeader
        eyebrow="SIP & SWP lab"
        title="Backtest with real dates, real NAVs"
        sub="No assumed 12%. Pick a fund, pick your own start and end dates, and see what a SIP, SWP or lumpsum actually did through those exact markets."
      />

      <div className="card card-pad" style={{ marginBottom: 20 }}>
        <label className="field-label">Fund to test</label>
        {fund ? (
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="badge badge-indigo" style={{ fontSize: 13.5, padding: '6px 14px' }}>
              {tidySchemeName(fund.meta.schemeName)}
            </span>
            <span className="muted" style={{ fontSize: 12.5 }}>
              NAV history {formatDate(fund.launched)} → {formatDate(fund.latest.date)}
            </span>
            <button
              className="btn btn-ghost"
              style={{ padding: '5px 12px', fontSize: 13 }}
              onClick={() => setParams({})}
            >
              Change fund
            </button>
          </div>
        ) : isLoading ? (
          <Skeleton h={42} />
        ) : (
          <FundSearchBox onSelect={(code) => setParams({ fund: String(code) })} />
        )}
      </div>

      {fund ? (
        <>
          <div className="tabs" style={{ marginBottom: 20 }}>
            {MODES.map((m) => (
              <button
                key={m.key}
                className={`tab${mode === m.key ? ' active' : ''}`}
                onClick={() => setMode(m.key)}
              >
                {m.label}
              </button>
            ))}
          </div>
          <motion.div
            key={mode}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
          >
            {mode === 'sip' && <SipLab fund={fund} stepUp={false} />}
            {mode === 'stepup' && <SipLab fund={fund} stepUp />}
            {mode === 'swp' && <SwpLab fund={fund} />}
            {mode === 'lumpsum' && <LumpsumLab fund={fund} />}
            {mode === 'goal' && <GoalLab fund={fund} />}
          </motion.div>
        </>
      ) : (
        !isLoading && (
          <EmptyState
            title="Start by picking a fund"
            body="Search any scheme above — the calculators run on its complete NAV history, right here in your browser."
          />
        )
      )}
    </div>
  );
}

/* ---------------- shared field helpers ---------------- */

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="field-label">{label}</label>
      {children}
    </div>
  );
}

type FundData = NonNullable<ReturnType<typeof useFund>['data']>;

function useDateDefaults(fund: FundData, yearsBack: number) {
  return useMemo(() => {
    const end = fund.latest.date;
    const start = new Date(end);
    start.setFullYear(start.getFullYear() - yearsBack);
    const min = fund.launched;
    return {
      minISO: toISODate(min),
      maxISO: toISODate(end),
      startISO: toISODate(start < min ? min : start),
      endISO: toISODate(end),
    };
  }, [fund, yearsBack]);
}

/* ---------------- SIP / step-up SIP ---------------- */

function SipLab({ fund, stepUp }: { fund: FundData; stepUp: boolean }) {
  const d = useDateDefaults(fund, 10);
  const [amount, setAmount] = useState(10000);
  const [start, setStart] = useState(d.startISO);
  const [end, setEnd] = useState(d.endISO);
  const [stepPct, setStepPct] = useState(10);

  const result = useMemo(
    () =>
      simulateSIP(fund.series, amount, new Date(start), new Date(end), stepUp ? stepPct : 0),
    [fund, amount, start, end, stepUp, stepPct],
  );

  return (
    <>
      <Section title={stepUp ? 'Step-up SIP, on this fund’s actual history' : 'Monthly SIP, on this fund’s actual history'} explainKey={stepUp ? 'stepUpSip' : 'sip'}>
        <div className="grid-4" style={{ alignItems: 'end', marginBottom: 4 }}>
          <Field label={stepUp ? 'Starting monthly SIP (₹)' : 'Monthly SIP (₹)'}>
            <input className="input" type="number" min={100} step={500} value={amount} onChange={(e) => setAmount(Number(e.target.value) || 0)} />
          </Field>
          <Field label="From">
            <input className="input" type="date" min={d.minISO} max={d.maxISO} value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="To">
            <input className="input" type="date" min={d.minISO} max={d.maxISO} value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
          {stepUp ? (
            <Field label="Raise SIP yearly by (%)">
              <input className="input" type="number" min={0} max={50} value={stepPct} onChange={(e) => setStepPct(Number(e.target.value) || 0)} />
            </Field>
          ) : (
            <div />
          )}
        </div>
      </Section>

      {result ? (
        <>
          <div className="grid-4" style={{ marginBottom: 20 }}>
            <MetricTile label="You invested" value={<AnimatedNumber value={result.invested} format={(n) => formatINRCompact(n)} />} sub={`${result.instalments} instalments`} big />
            <MetricTile
              label="It became"
              value={<AnimatedNumber value={result.finalValue} format={(n) => formatINRCompact(n)} />}
              tone={result.finalValue >= result.invested ? 'gain' : 'loss'}
              sub={
                <Signed value={result.finalValue - result.invested}>
                  {formatINRCompact(result.finalValue - result.invested)} {result.finalValue >= result.invested ? 'gained' : 'lost'}
                </Signed>
              }
              big
            />
            <MetricTile
              label="XIRR"
              value={<AnimatedNumber value={result.xirr} format={(n) => formatPercent(n, 1)} />}
              tone={result.xirr >= 0 ? 'gain' : 'loss'}
              explainKey="xirr"
              big
            />
            <MetricTile label="Absolute growth" value={<AnimatedNumber value={result.absoluteReturn} format={(n) => formatPercent(n, 1)} />} explainKey="absoluteReturn" big />
          </div>
          <Section title="How the money grew">
            <GrowthChart
              points={result.timeline.map((p) => ({ t: p.date.getTime(), invested: p.invested, value: p.value }))}
            />
          </Section>
          <Section title="Year by year" sub={stepUp ? 'Watch the SIP amount climb each anniversary.' : undefined}>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Year</th>
                    {stepUp && <th className="r">Monthly SIP</th>}
                    <th className="r">Put in this year</th>
                    <th className="r">Total put in</th>
                    <th className="r">Worth at year end</th>
                    <th className="r">Gain</th>
                  </tr>
                </thead>
                <tbody>
                  {result.yearly.map((y) => (
                    <tr key={y.year}>
                      <td className="mono">{y.year}</td>
                      {stepUp && <td className="r">{formatINR(y.monthlySip)}</td>}
                      <td className="r">{formatINR(y.investedInYear)}</td>
                      <td className="r">{formatINR(y.cumulativeInvested)}</td>
                      <td className="r">{Number.isFinite(y.valueAtYearEnd) ? formatINR(y.valueAtYearEnd) : '—'}</td>
                      <td className="r">
                        {Number.isFinite(y.valueAtYearEnd) ? (
                          <Signed value={y.valueAtYearEnd - y.cumulativeInvested}>
                            {formatINRCompact(y.valueAtYearEnd - y.cumulativeInvested)}
                          </Signed>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        </>
      ) : (
        <EmptyState
          title="No result for these dates"
          body="The dates need to fall inside the fund’s NAV history, with the start before the end and room for at least one instalment."
        />
      )}
    </>
  );
}

/* ---------------- SWP ---------------- */

function SwpLab({ fund }: { fund: FundData }) {
  const d = useDateDefaults(fund, 10);
  const [corpus, setCorpus] = useState(2500000);
  const [withdrawal, setWithdrawal] = useState(20000);
  const [start, setStart] = useState(d.startISO);
  const [end, setEnd] = useState(d.endISO);

  const result = useMemo(
    () => simulateSWP(fund.series, corpus, withdrawal, new Date(start), new Date(end)),
    [fund, corpus, withdrawal, start, end],
  );

  return (
    <>
      <Section title="Systematic withdrawal, on this fund’s actual history" explainKey="swp">
        <div className="grid-4" style={{ alignItems: 'end' }}>
          <Field label="Invest at start (₹)">
            <input className="input" type="number" min={10000} step={50000} value={corpus} onChange={(e) => setCorpus(Number(e.target.value) || 0)} />
          </Field>
          <Field label="Withdraw monthly (₹)">
            <input className="input" type="number" min={500} step={1000} value={withdrawal} onChange={(e) => setWithdrawal(Number(e.target.value) || 0)} />
          </Field>
          <Field label="From">
            <input className="input" type="date" min={d.minISO} max={d.maxISO} value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="To">
            <input className="input" type="date" min={d.minISO} max={d.maxISO} value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
      </Section>

      {result ? (
        <>
          {result.exhausted && result.exhaustedOn && (
            <div
              className="card card-pad"
              style={{ borderLeft: '3px solid var(--loss)', marginBottom: 20, fontSize: 14 }}
            >
              <strong>The corpus ran out on {formatDate(result.exhaustedOn)}</strong> — after{' '}
              {result.monthsSustained} withdrawals. A smaller withdrawal or a steadier fund would
              have lasted longer.
            </div>
          )}
          <div className="grid-4" style={{ marginBottom: 20 }}>
            <MetricTile label="You withdrew in total" value={<AnimatedNumber value={result.totalWithdrawn} format={(n) => formatINRCompact(n)} />} sub={`${result.monthsSustained} monthly payouts`} big />
            <MetricTile
              label="Still invested at end"
              value={<AnimatedNumber value={result.finalValue} format={(n) => formatINRCompact(n)} />}
              tone={result.finalValue > 0 ? 'gain' : 'loss'}
              big
            />
            <MetricTile
              label="Withdrawn + remaining"
              value={<AnimatedNumber value={result.totalWithdrawn + result.finalValue} format={(n) => formatINRCompact(n)} />}
              sub={`vs ${formatINRCompact(result.initialInvestment)} put in`}
              big
            />
            <MetricTile label="XIRR" value={<AnimatedNumber value={result.xirr} format={(n) => formatPercent(n, 1)} />} tone={result.xirr >= 0 ? 'gain' : 'loss'} explainKey="xirr" big />
          </div>
          <Section title="Corpus over time, while paying you monthly">
            <GrowthChart
              points={result.timeline.map((p) => ({ t: p.date.getTime(), invested: p.withdrawn, value: p.value }))}
              primaryName="Corpus value"
              secondaryName="Withdrawn so far"
            />
          </Section>
        </>
      ) : (
        <EmptyState title="No result for these inputs" body="Check that the dates sit inside the fund’s history and the amounts are positive." />
      )}
    </>
  );
}

/* ---------------- lumpsum ---------------- */

function LumpsumLab({ fund }: { fund: FundData }) {
  const d = useDateDefaults(fund, 10);
  const [amount, setAmount] = useState(500000);
  const [start, setStart] = useState(d.startISO);
  const [end, setEnd] = useState(d.endISO);

  const result = useMemo(
    () => simulateLumpsum(fund.series, amount, new Date(start), new Date(end)),
    [fund, amount, start, end],
  );

  return (
    <>
      <Section title="One-time investment, between your dates" explainKey="lumpsum">
        <div className="grid-3" style={{ alignItems: 'end' }}>
          <Field label="Amount (₹)">
            <input className="input" type="number" min={1000} step={10000} value={amount} onChange={(e) => setAmount(Number(e.target.value) || 0)} />
          </Field>
          <Field label="Invested on">
            <input className="input" type="date" min={d.minISO} max={d.maxISO} value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="Valued on">
            <input className="input" type="date" min={d.minISO} max={d.maxISO} value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
      </Section>
      {result ? (
        <div className="grid-4">
          <MetricTile label="You invested" value={<AnimatedNumber value={result.invested} format={(n) => formatINRCompact(n)} />} big />
          <MetricTile
            label="It became"
            value={<AnimatedNumber value={result.finalValue} format={(n) => formatINRCompact(n)} />}
            tone={result.finalValue >= result.invested ? 'gain' : 'loss'}
            big
          />
          <MetricTile label="CAGR" value={<AnimatedNumber value={result.cagr} format={(n) => formatPercent(n, 1)} />} tone={result.cagr >= 0 ? 'gain' : 'loss'} explainKey="cagr" big />
          <MetricTile label="Held for" value={`${result.years.toFixed(1)} yrs`} sub={formatPercent(result.absoluteReturn, 1) + ' absolute'} big />
        </div>
      ) : (
        <EmptyState title="No result for these dates" body="The buy date must fall before the valuation date, inside the fund’s history." />
      )}
    </>
  );
}

/* ---------------- goal planner ---------------- */

function GoalLab({ fund }: { fund: FundData }) {
  const [target, setTarget] = useState(10000000);
  const [years, setYears] = useState(15);
  const [stepPct, setStepPct] = useState(0);
  const [useFundReturn, setUseFundReturn] = useState(true);
  const [manualReturn, setManualReturn] = useState(12);

  const fundReturn = useMemo(() => {
    const t = trailingReturns(fund.series);
    return (
      t.find((x) => x.label === '10Y')?.value ??
      t.find((x) => x.label === '5Y')?.value ??
      t.find((x) => x.label === 'Since launch')?.value ??
      12
    );
  }, [fund]);

  const assumed = useFundReturn ? fundReturn : manualReturn;
  const scenarios = [
    { label: 'If markets are kinder (+2%)', rate: assumed + 2 },
    { label: 'At the assumed rate', rate: assumed },
    { label: 'If markets disappoint (−2%)', rate: assumed - 2 },
  ];

  return (
    <>
      <Section
        title="Work backwards from the goal"
        explainKey="goalSip"
        sub={`Assumed return defaults to this fund’s own long-term record (${formatPercent(fundReturn, 1)} p.a.) — switch to a manual rate if you’d rather be conservative.`}
      >
        <div className="grid-4" style={{ alignItems: 'end' }}>
          <Field label="Target amount (₹)">
            <input className="input" type="number" min={100000} step={500000} value={target} onChange={(e) => setTarget(Number(e.target.value) || 0)} />
          </Field>
          <Field label="Years to get there">
            <input className="input" type="number" min={1} max={40} value={years} onChange={(e) => setYears(Number(e.target.value) || 1)} />
          </Field>
          <Field label="Raise SIP yearly by (%)">
            <input className="input" type="number" min={0} max={30} value={stepPct} onChange={(e) => setStepPct(Number(e.target.value) || 0)} />
          </Field>
          <Field label="Assumed return (% p.a.)">
            <div style={{ display: 'flex', gap: 8 }}>
              <select
                className="select"
                style={{ flex: 1 }}
                value={useFundReturn ? 'fund' : 'manual'}
                onChange={(e) => setUseFundReturn(e.target.value === 'fund')}
              >
                <option value="fund">This fund’s record</option>
                <option value="manual">I’ll set it</option>
              </select>
              {!useFundReturn && (
                <input
                  className="input"
                  style={{ width: 76 }}
                  type="number"
                  min={1}
                  max={30}
                  value={manualReturn}
                  onChange={(e) => setManualReturn(Number(e.target.value) || 1)}
                />
              )}
            </div>
          </Field>
        </div>
      </Section>

      <div className="grid-3">
        {scenarios.map((s, i) => {
          const sip = requiredSIP(target, years, s.rate, stepPct);
          return (
            <div
              key={s.label}
              className="metric-tile"
              style={i === 1 ? { borderColor: 'var(--indigo)', borderWidth: 2 } : undefined}
            >
              <div className="metric-label">{s.label}</div>
              <div className="metric-value num" style={{ fontSize: 26 }}>
                <AnimatedNumber value={sip} format={(n) => formatINR(Math.ceil(n / 100) * 100)} />
                <span style={{ fontSize: 13, color: 'var(--ink-muted)', fontWeight: 500 }}> /month</span>
              </div>
              <div className="metric-sub">
                at {formatPercent(s.rate, 1)} p.a. → {formatINRCompact(target)} in {years} years
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 10 }}>
        <Explain text="Three answers instead of one, because no fund repeats its past exactly — plan on the middle, hope for the left, survive the right." />
      </div>
    </>
  );
}
