import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Scale } from 'lucide-react';
import leadersData from '../data/leaders.json';
import { formatDate, formatINRCompact, formatNumber, formatPercent } from '../lib/format';
import { Explain, PageHeader, Signed } from '../components/ui';

interface LeaderFund {
  name: string;
  schemeCode: number | null;
  fundHouse: string | null;
  launched: string | null;
  expenseRatio: number | null;
  aumCr: number | null;
  volatility: number | null;
  fundRating: number | null;
  riskLevel: string | null;
  managers: string[];
  returns: { y1: number | null; y3: number | null; y5: number | null; inception: number | null };
}

interface LeaderCategory {
  display: string;
  group: string;
  sub: string;
  universe: number;
  funds: LeaderFund[];
}

const DATA = leadersData as unknown as {
  generatedAt: string;
  categories: LeaderCategory[];
};

const GROUPS = ['Equity', 'Hybrid', 'Debt'];
const MEDALS = ['①', '②', '③', '④', '⑤'];

export default function Leaders() {
  const [selected, setSelected] = useState('Small Cap');
  const category = useMemo(
    () => DATA.categories.find((c) => c.display === selected) ?? DATA.categories[0],
    [selected],
  );
  const top5 = category.funds.slice(0, 5);
  const compareCodes = top5
    .filter((f) => f.schemeCode)
    .map((f) => f.schemeCode)
    .slice(0, 4)
    .join(',');

  return (
    <div className="page">
      <PageHeader
        eyebrow="Category leaders"
        title="Who leads each category, right now"
        sub={`Every direct-growth fund in a category, ranked by 3-year returns — with cost, size and risk beside the number so a high return can’t hide anything. Refreshed ${formatDate(DATA.generatedAt)}.`}
      />

      {GROUPS.map((group) => (
        <div key={group} style={{ marginBottom: 10 }}>
          <span
            style={{
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: 'var(--ink-muted)',
              marginRight: 10,
            }}
          >
            {group}
          </span>
          <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
            {DATA.categories
              .filter((c) => c.group === group)
              .map((c) => (
                <button
                  key={c.display}
                  className="badge"
                  onClick={() => setSelected(c.display)}
                  style={
                    selected === c.display
                      ? {
                          background: 'var(--indigo-wash)',
                          color: 'var(--indigo)',
                          borderColor: 'var(--indigo)',
                          cursor: 'pointer',
                        }
                      : { cursor: 'pointer' }
                  }
                >
                  {c.display}
                </button>
              ))}
          </div>
        </div>
      ))}

      <div style={{ margin: '18px 0 6px', display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: 20 }}>
          Top 5 of {category.universe} {category.display} funds
        </h2>
        {compareCodes && (
          <Link to={`/compare?funds=${compareCodes}`} className="btn btn-ghost" style={{ marginLeft: 'auto' }}>
            <Scale size={14} /> Compare the leaders
          </Link>
        )}
      </div>
      <Explain text="Ranked by 3-year annualised return. Past rank is a rear-view mirror — check cost, risk and overlap before acting on it." />

      <AnimatePresence mode="popLayout">
        <motion.div
          key={category.display}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          style={{ display: 'grid', gap: 12, marginTop: 16 }}
        >
          {top5.map((f, i) => (
            <motion.div
              key={f.name}
              className="card card-lift"
              layout
              initial={{ opacity: 0, x: -14 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 14 }}
              transition={{ delay: i * 0.06, duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
              style={{
                display: 'grid',
                gridTemplateColumns: '44px 1fr',
                gap: 4,
                padding: '16px 18px',
                borderLeft: i === 0 ? '3px solid var(--marigold)' : undefined,
              }}
            >
              <div
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 26,
                  fontWeight: 700,
                  color: i === 0 ? 'var(--marigold-ink)' : 'var(--ink-muted)',
                }}
              >
                {MEDALS[i]}
              </div>
              <div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
                  {f.schemeCode ? (
                    <Link to={`/fund/${f.schemeCode}`} style={{ fontSize: 15.5, fontWeight: 600 }}>
                      {f.name}
                    </Link>
                  ) : (
                    <span style={{ fontSize: 15.5, fontWeight: 600 }}>{f.name}</span>
                  )}
                  {f.fundRating != null && <span className="badge">★ {f.fundRating}/5</span>}
                </div>
                <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                  {f.fundHouse}
                  {f.launched ? ` · running since ${new Date(f.launched).getFullYear()}` : ''}
                  {f.managers.length ? ` · ${f.managers[0]}` : ''}
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(96px, 1fr))',
                    gap: 10,
                    marginTop: 12,
                  }}
                >
                  <LeaderStat label="1y return" value={f.returns.y1} pct signed />
                  <LeaderStat label="3y p.a." value={f.returns.y3} pct signed strong />
                  <LeaderStat label="5y p.a." value={f.returns.y5} pct signed />
                  <LeaderStat
                    label="Expense"
                    text={f.expenseRatio != null ? `${formatNumber(f.expenseRatio)}%` : '—'}
                  />
                  <LeaderStat
                    label="AUM"
                    text={f.aumCr != null ? formatINRCompact(f.aumCr * 1e7) : '—'}
                  />
                  <LeaderStat
                    label="Volatility"
                    text={f.volatility != null ? `${formatNumber(f.volatility, 1)}%` : '—'}
                  />
                </div>
              </div>
            </motion.div>
          ))}
        </motion.div>
      </AnimatePresence>

      {category.funds.length > 5 && (
        <details style={{ marginTop: 18 }}>
          <summary style={{ cursor: 'pointer', fontSize: 13.5, color: 'var(--indigo)', fontWeight: 600 }}>
            Show the chasing pack ({category.funds.length - 5} more)
          </summary>
          <div className="card table-wrap" style={{ marginTop: 10 }}>
            <table className="data">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Fund</th>
                  <th className="r">1y</th>
                  <th className="r">3y p.a.</th>
                  <th className="r">5y p.a.</th>
                  <th className="r">Expense</th>
                  <th className="r">AUM</th>
                </tr>
              </thead>
              <tbody>
                {category.funds.slice(5).map((f, i) => (
                  <tr key={f.name}>
                    <td className="muted">{i + 6}</td>
                    <td>
                      {f.schemeCode ? (
                        <Link to={`/fund/${f.schemeCode}`}>{f.name}</Link>
                      ) : (
                        f.name
                      )}
                    </td>
                    <td className="r">{f.returns.y1 != null ? <Signed value={f.returns.y1}>{formatPercent(f.returns.y1, 1)}</Signed> : '—'}</td>
                    <td className="r">{f.returns.y3 != null ? <Signed value={f.returns.y3}>{formatPercent(f.returns.y3, 1)}</Signed> : '—'}</td>
                    <td className="r">{f.returns.y5 != null ? <Signed value={f.returns.y5}>{formatPercent(f.returns.y5, 1)}</Signed> : '—'}</td>
                    <td className="r">{f.expenseRatio != null ? `${formatNumber(f.expenseRatio)}%` : '—'}</td>
                    <td className="r">{f.aumCr != null ? formatINRCompact(f.aumCr * 1e7) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      <p className="muted" style={{ fontSize: 12.5, marginTop: 22, display: 'flex', alignItems: 'center', gap: 6 }}>
        <ArrowRight size={13} />
        Rankings use Kuvera’s published returns for direct-growth plans and refresh when the data
        pipeline runs (npm run build:data).
      </p>
    </div>
  );
}

function LeaderStat({
  label,
  value,
  text,
  pct = false,
  signed = false,
  strong = false,
}: {
  label: string;
  value?: number | null;
  text?: string;
  pct?: boolean;
  signed?: boolean;
  strong?: boolean;
}) {
  let content: React.ReactNode = text ?? '—';
  // Kuvera reports 0 (not null) for windows older than the fund — hide those
  if (pct && value === 0) return <LeaderStat label={label} text="—" />;
  if (value != null && pct) {
    content = signed ? (
      <Signed value={value}>{formatPercent(value, 1)}</Signed>
    ) : (
      formatPercent(value, 1)
    );
  }
  return (
    <div>
      <div style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-muted)' }}>
        {label}
      </div>
      <div className="num" style={{ fontSize: strong ? 17 : 14.5, fontWeight: strong ? 700 : 600 }}>
        {content}
      </div>
    </div>
  );
}
