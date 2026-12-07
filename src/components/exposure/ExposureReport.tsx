/**
 * Results of the exposure map: where the money really sits, how that compares
 * with the whole market, which bets are concentrated, and which sectors the
 * portfolio is light in, with funds that lean into them.
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Compass, Repeat, ShieldCheck } from 'lucide-react';
import {
  assessConcentration,
  fundsLeaningInto,
  UNSPECIFIED,
  type ConcentrationLevel,
  type ExposureResult,
  type StockIndex,
} from '../../lib/exposure';
import { getBundledHoldings } from '../../lib/api';
import { formatDate, formatINRCompact, formatNumber, formatPercent, tidySchemeName } from '../../lib/format';
import { Explain } from '../ui';

/** Bar colour: neutral unless the sector sits above the market. */
const BAR: Record<ConcentrationLevel, string> = {
  'very-high': 'var(--loss)',
  high: 'var(--loss)',
  watch: 'var(--marigold)',
  balanced: 'var(--indigo)',
};

const LEVEL: Record<ConcentrationLevel, { label: string; color: string; wash: string }> = {
  'very-high': { label: 'Very high', color: 'var(--loss)', wash: 'var(--loss-wash)' },
  high: { label: 'High', color: 'var(--loss)', wash: 'var(--loss-wash)' },
  watch: { label: 'Watch', color: 'var(--marigold-ink)', wash: 'var(--marigold-wash)' },
  balanced: { label: 'In line', color: 'var(--gain)', wash: 'var(--gain-wash)' },
};

function LevelChip({ level }: { level: ConcentrationLevel }) {
  const l = LEVEL[level];
  return (
    <span className="xray-level" style={{ color: l.color, background: l.wash }}>
      {l.label}
    </span>
  );
}

export function ExposureReport({
  result,
  index,
  heldFundCodes,
  onTry,
}: {
  result: ExposureResult;
  index: StockIndex;
  heldFundCodes: Set<number>;
  /** preview moving money into this fund in the switch simulator */
  onTry?: (code: number, name: string) => void;
}) {
  const report = useMemo(() => assessConcentration(result, index.market.weights), [result, index]);
  const { data: bundle } = useQuery({
    queryKey: ['bundled-holdings'],
    queryFn: getBundledHoldings,
    enabled: report.explore.length > 0,
    staleTime: Infinity,
  });

  const top = report.flagged[0] ?? report.sectors[0];
  const topStock = result.stockRows[0];
  const topStockLevel = report.stockFlags[0]?.name === topStock?.name ? report.stockFlags[0].level : 'balanced';
  const unplaced = result.sectorRows.find((r) => r.sector === UNSPECIFIED);
  const shown = report.sectors.filter((s) => s.pct > 0.05 || s.marketPct >= 1);
  const maxPct = Math.max(...shown.map((s) => Math.max(s.pct, s.marketPct)), 10);

  return (
    <div className="xray-report">
      <div className="grid-3" style={{ marginBottom: 16 }}>
        <div className="metric-tile">
          <div className="metric-label">Portfolio entered</div>
          <div className="metric-value num">{formatINRCompact(result.total)}</div>
          <div className="metric-sub">
            {formatNumber((result.mapped / result.total) * 100, 0)}% looked through to companies
          </div>
        </div>
        <div className="metric-tile">
          <div className="metric-label">Biggest sector bet</div>
          <div className="metric-value num" style={{ color: top ? LEVEL[top.level].color : undefined }}>
            {top ? formatPercent(top.pct, 1) : '-'}
          </div>
          <div className="metric-sub">
            {top ? `${top.sector} · market ${formatPercent(top.marketPct, 1)}` : 'Add holdings to analyse'}
          </div>
        </div>
        <div className="metric-tile">
          <div className="metric-label">Biggest single company</div>
          <div className="metric-value num" style={{ color: LEVEL[topStockLevel].color }}>
            {topStock ? formatPercent(topStock.pct, 1) : '-'}
          </div>
          <div className="metric-sub">{topStock?.name ?? 'No stock exposure yet'}</div>
        </div>
      </div>

      <Verdict report={report} />

      <div className="grid-2" style={{ alignItems: 'start', marginTop: 18 }}>
        <div>
          <h3 className="xray-h3">Your sector mix vs the market</h3>
          <div className="xray-legend">
            <span>
              <i className="xray-swatch" /> You
            </span>
            <span>
              <i className="xray-swatch is-market" /> {index.market.index}
            </span>
            <span>
              <i className="xray-swatch is-watch" />
              <i className="xray-swatch is-risk" /> above the market
            </span>
          </div>
          <div className="xray-bars">
            {shown.map((s) => (
              <div key={s.sector} className="xray-bar-row">
                <div className="xray-bar-label">{s.sector}</div>
                <div className="xray-bar-track" aria-hidden>
                  <div
                    className="xray-bar-fill"
                    style={{ width: `${(s.pct / maxPct) * 100}%`, background: BAR[s.level] }}
                  />
                  <div className="xray-bar-market" style={{ left: `${(s.marketPct / maxPct) * 100}%` }} />
                </div>
                <div className="xray-bar-val mono">
                  {formatNumber(s.pct, 1)}%<span className="muted"> / {formatNumber(s.marketPct, 1)}%</span>
                </div>
              </div>
            ))}
          </div>
          <p className="muted" style={{ fontSize: 11.5, marginTop: 8 }}>
            Shares of the equity we could place in a sector. Market mix from {index.market.proxy}
            {index.market.asOf ? `, ${formatDate(index.market.asOf)}` : ''}.
            {unplaced && unplaced.value > 0 && ` ${formatINRCompact(unplaced.value)} has no sector yet and is left out.`}
          </p>
          <Explain k="sectorVsMarket" />
          {result.capRows.length > 0 && <SizeMix result={result} market={index.market.caps} />}
        </div>

        <div>
          <h3 className="xray-h3">Company weightage</h3>
          <div className="table-wrap" style={{ maxHeight: 340, overflowY: 'auto' }}>
            <table className="data">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Sector</th>
                  <th className="r">Share</th>
                </tr>
              </thead>
              <tbody>
                {result.stockRows.slice(0, 40).map((r) => {
                  const flag = report.stockFlags.find((f) => f.name === r.name);
                  return (
                    <tr key={r.name}>
                      <td style={{ fontWeight: 600 }} title={`Held via: ${r.sources.join(', ')}`}>
                        {r.name}
                        {r.sources.length > 1 && <span className="xray-via">{r.sources.length} sources</span>}
                      </td>
                      <td className="muted">{r.sector}</td>
                      <td className="r mono">
                        {formatPercent(r.pct, 2)} {flag && <LevelChip level={flag.level} />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Explain k="stockConcentration" />
        </div>
      </div>

      {report.explore.length > 0 && (
        <div style={{ marginTop: 22 }}>
          <h3 className="xray-h3">
            <Compass size={16} /> Sectors you could explore
          </h3>
          <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
            You hold much less of these than the market does. Funds below already lean into each one
            {report.flagged[0] && report.flagged[0].level !== 'watch'
              ? `, without adding more ${report.flagged[0].sector.toLowerCase()} than the market holds.`
              : '.'}
          </p>
          <div className="grid-3">
            {report.explore.map((e) => {
              const heavy = report.flagged[0];
              const avoid = heavy && heavy.level !== 'watch' ? { sector: heavy.sector, marketPct: heavy.marketPct } : undefined;
              const funds = bundle ? fundsLeaningInto(e.sector, bundle, heldFundCodes, 3, avoid) : [];
              return (
                <div key={e.sector} className="card xray-explore">
                  <div className="xray-explore-head">
                    <strong>{e.sector}</strong>
                    <span className="mono muted">
                      you {formatNumber(e.pct, 1)}% · market {formatNumber(e.marketPct, 1)}%
                    </span>
                  </div>
                  <ul>
                    {funds.map((f) => (
                      <li key={f.code}>
                        <Link to={`/fund/${f.code}`}>{tidySchemeName(f.name)}</Link>
                        <span className="muted">
                          {f.category} · {formatNumber(f.weight, 1)}% in {e.sector.toLowerCase()}
                          {avoid && f.heavyWeight !== undefined &&
                            `, ${formatNumber(f.heavyWeight, 0)}% in ${avoid.sector.toLowerCase()}`}
                        </span>
                        {onTry && heldFundCodes.size > 0 && (
                          <button className="xray-try" onClick={() => onTry(f.code, f.name)}>
                            <Repeat size={11} /> Try switching into this
                          </button>
                        )}
                      </li>
                    ))}
                    {bundle && funds.length === 0 && <li className="muted">No bundled fund leans into this sector.</li>}
                  </ul>
                </div>
              );
            })}
          </div>
          <Explain k="exploreSector" />
        </div>
      )}

      {result.unmappedFunds > 0 && (
        <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>
          {result.unmappedFunds} fund{result.unmappedFunds === 1 ? '' : 's'} couldn’t be opened up into companies, so{' '}
          {result.unmappedFunds === 1 ? 'it stays' : 'they stay'} outside the company and sector rows.
        </p>
      )}
    </div>
  );
}

const CAP_ORDER = ['Large', 'Mid', 'Small', 'Other', 'Abroad'];
const CAP_LABEL: Record<string, string> = {
  Large: 'Large companies (top 100)',
  Mid: 'Mid-sized (next 150)',
  Small: 'Small (next 250)',
  Other: 'Smaller listed',
  Abroad: 'Shares abroad',
};

/** Company size (SEBI's buckets) and overseas share, against the market. */
function SizeMix({ result, market }: { result: ExposureResult; market?: Record<string, number> }) {
  const rows = CAP_ORDER.map((cap) => ({
    cap,
    pct: result.capRows.find((r) => r.cap === cap)?.eqPct ?? 0,
    mkt: market?.[cap] ?? 0,
  })).filter((r) => r.pct > 0.05 || r.mkt > 0.05);
  const unknown = result.capRows.find((r) => r.cap === UNSPECIFIED)?.eqPct ?? 0;
  const max = Math.max(...rows.map((r) => Math.max(r.pct, r.mkt)), 10);
  return (
    <div style={{ marginTop: 20 }}>
      <h3 className="xray-h3">By company size</h3>
      <div className="xray-bars">
        {rows.map((r) => (
          <div key={r.cap} className="xray-bar-row">
            <div className="xray-bar-label">{CAP_LABEL[r.cap] ?? r.cap}</div>
            <div className="xray-bar-track" aria-hidden>
              <div className="xray-bar-fill" style={{ width: `${(r.pct / max) * 100}%`, background: 'var(--indigo)' }} />
              {r.mkt > 0 && <div className="xray-bar-market" style={{ left: `${(r.mkt / max) * 100}%` }} />}
            </div>
            <div className="xray-bar-val mono">
              {formatNumber(r.pct, 1)}%{market ? <span className="muted"> / {formatNumber(r.mkt, 1)}%</span> : null}
            </div>
          </div>
        ))}
      </div>
      {unknown > 1 && (
        <p className="muted" style={{ fontSize: 11.5, marginTop: 8 }}>
          {formatNumber(unknown, 0)}% couldn’t be matched to a listed company and is left out of the sizes.
        </p>
      )}
    </div>
  );
}

function Verdict({ report }: { report: ReturnType<typeof assessConcentration> }) {
  const worst = report.flagged[0];
  const stock = report.stockFlags[0];
  if (!worst && !stock) {
    return (
      <div className="xray-verdict is-ok">
        <ShieldCheck size={18} />
        <div>
          <strong>Your sector mix is close to the market’s.</strong> No single sector or company dominates.
        </div>
      </div>
    );
  }
  const severe = worst?.level === 'very-high' || worst?.level === 'high' || stock?.level === 'very-high';
  return (
    <div className={`xray-verdict ${severe ? 'is-risk' : 'is-watch'}`}>
      <AlertTriangle size={18} />
      <div>
        {worst && (
          <p>
            <strong>
              {formatNumber(worst.pct, 0)}% of your equity is in {worst.sector}
            </strong>
            , against {formatNumber(worst.marketPct, 0)}% in the market
            {Number.isFinite(worst.ratio) && worst.ratio >= 1.15 ? ` (${formatNumber(worst.ratio, 1)}×)` : ''}. A bad year
            for that one industry would hit you {worst.level === 'watch' ? 'somewhat' : 'much'} harder than the market.
          </p>
        )}
        {report.flagged.length > 1 && (
          <p className="muted">
            Also above the market: {report.flagged.slice(1).map((f) => `${f.sector} ${formatNumber(f.pct, 0)}%`).join(', ')}.
          </p>
        )}
        {stock && (
          <p>
            <strong>{stock.name}</strong> alone is {formatNumber(stock.pct, 1)}% of everything you entered
            {stock.sources.length > 1 ? `, held through ${stock.sources.length} places` : ''}.
          </p>
        )}
      </div>
    </div>
  );
}
