/**
 * My portfolio: the visitor's mutual funds from their CAS, valued live, with
 * the checks an investor most wants answered: hidden commissions, how each
 * fund is doing against its category, this year's tax room, what the same
 * money would have done elsewhere, and whether it reaches their goals.
 *
 * Everything stays in this browser (lib/portfolio.ts).
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileDown, Layers, Trash2 } from 'lucide-react';
import { PageHeader, Explain, MetricTile, Signed } from '../components/ui';
import { CasDrop } from '../components/portfolio/CasDrop';
import { Holdings } from '../components/portfolio/Holdings';
import { CommissionCheck } from '../components/portfolio/CommissionCheck';
import { ReportCard } from '../components/portfolio/ReportCard';
import { TaxPlanner } from '../components/portfolio/TaxPlanner';
import { WhatIf } from '../components/portfolio/WhatIf';
import { Goals } from '../components/portfolio/Goals';
import { LiveNumber } from '../components/LiveNumber';
import { usePortfolioLive } from '../hooks/usePortfolioLive';
import { useTitle } from '../hooks/useTitle';
import { loadPortfolio, savePortfolio, type Portfolio } from '../lib/portfolio';
import { formatDate, formatINR, formatINRCompact, formatPercent } from '../lib/format';
import '../styles/exposure.css';
import '../styles/portfolio.css';

const EXPOSURE_KEY = 'prikosh.overlap.portfolio.v1';

export default function MyPortfolio() {
  useTitle('My portfolio');
  const [portfolio, setPortfolio] = useState<Portfolio | null>(() => loadPortfolio());
  const live = usePortfolioLive(portfolio);

  const replace = (p: Portfolio | null) => {
    savePortfolio(p);
    setPortfolio(p);
  };

  // hand the funds to the exposure map (keeps any stocks already there)
  const sendToExposure = () => {
    try {
      const prev = JSON.parse(window.localStorage.getItem(EXPOSURE_KEY) ?? '{}') as { stocks?: unknown[] };
      const funds = live.positions.map((x, i) => ({
        id: `fund-pf-${i}`,
        code: x.fund.code,
        name: x.fund.name,
        amount: Math.round(x.value),
      }));
      window.localStorage.setItem(EXPOSURE_KEY, JSON.stringify({ funds, stocks: prev.stocks ?? [] }));
    } catch {
      // storage unavailable: the link still opens the map
    }
  };

  if (!portfolio) {
    return (
      <div className="page" style={{ maxWidth: 900 }}>
        <PageHeader
          title="My portfolio"
          sub="Import your CAS statement once and see your mutual funds valued with today’s NAVs: what you’ve gained, what commissions are costing you, how each fund compares with its category, and how much long-term gain you can book tax-free this year."
        />
        <CasDrop onLoaded={replace} />
        <p className="muted" style={{ fontSize: 13, marginTop: 14 }}>
          A detailed statement (with transactions) unlocks your personal return and the tax planner. A summary statement
          still gives value, commissions and the report card.
        </p>
      </div>
    );
  }

  const hasHistory = portfolio.funds.some((f) => f.transactions.length > 0);

  return (
    <div className="page">
      <div className="print-only pf-print-head">
        <strong>PriKosh portfolio report</strong>
        <span>
          Prepared {formatDate(new Date())}
          {live.navDate ? `, NAVs of ${formatDate(live.navDate)}` : ''}. Figures from the investor’s own CAS statement and
          public NAV data.
        </span>
      </div>
      <PageHeader
        eyebrow={`Statement ${portfolio.asOf ? `as on ${portfolio.asOf}` : `imported ${formatDate(portfolio.importedAt)}`}`}
        title="My portfolio"
        sub={`${portfolio.funds.length} mutual funds, valued with the latest NAV${live.navDate ? ` (${formatDate(live.navDate)})` : ''}. Saved only in this browser.`}
      >
        <div className="pf-actions no-print">
          <button className="btn btn-primary" onClick={() => window.print()} title="Opens your browser’s print window; choose Save as PDF">
            <FileDown size={15} /> Download PDF report
          </button>
          <Link to="/overlap" className="btn btn-ghost" onClick={sendToExposure}>
            <Layers size={15} /> See my sector exposure
          </Link>
          <button
            className="btn btn-ghost"
            onClick={() => {
              if (window.confirm('Remove your imported portfolio from this browser?')) replace(null);
            }}
          >
            <Trash2 size={15} /> Remove
          </button>
        </div>
      </PageHeader>

      <div className="grid-4" style={{ marginBottom: 20 }}>
        <MetricTile
          label="Current value"
          big
          value={<LiveNumber value={live.total}>{formatINRCompact(live.total)}</LiveNumber>}
          sub={live.loading ? 'Fetching latest NAVs…' : formatINR(live.total)}
        />
        <MetricTile
          label="Gain"
          tone={live.gain === null ? null : live.gain >= 0 ? 'gain' : 'loss'}
          value={live.gain === null ? '-' : formatINRCompact(live.gain)}
          sub={
            live.gain !== null && live.invested
              ? `${formatPercent((live.gain / live.invested) * 100, 1, true)} on ${formatINRCompact(live.invested)} invested`
              : 'Cost not on this statement'
          }
        />
        <MetricTile
          label="Your return a year"
          value={Number.isFinite(live.xirr) ? formatPercent(live.xirr, 1) : '-'}
          sub={Number.isFinite(live.xirr) ? 'XIRR, counting when each rupee went in' : 'Needs a detailed statement'}
          explainKey="xirr"
        />
        <MetricTile
          label="Latest day"
          tone={live.dayChange === null ? null : live.dayChange >= 0 ? 'gain' : 'loss'}
          value={
            live.dayChange === null ? '-' : <Signed value={live.dayChange}>{formatINRCompact(live.dayChange)}</Signed>
          }
          sub={live.navDate ? `NAV of ${formatDate(live.navDate)}` : ''}
        />
      </div>

      <Holdings live={live} />
      <CommissionCheck live={live} />
      <ReportCard live={live} />
      {hasHistory ? (
        <TaxPlanner live={live} />
      ) : (
        <section className="card card-pad" style={{ marginBottom: 20 }}>
          <h2 style={{ fontSize: 19 }}>Tax this year</h2>
          <p className="muted" style={{ marginTop: 6 }}>
            Your statement has no transaction history, so purchase dates aren’t known. Import a detailed CAS (choose
            “Detailed” when requesting it from CAMS or KFintech) to see your tax-free room and lock-ins.
          </p>
        </section>
      )}
      {hasHistory && <WhatIf live={live} />}
      <Goals live={live} />

      <section style={{ marginTop: 8 }}>
        <CasDrop compact onLoaded={replace} />
        <Explain text="Import a newer statement any time; it replaces the one saved here." />
      </section>
    </div>
  );
}
