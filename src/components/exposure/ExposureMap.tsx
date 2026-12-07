/**
 * "My exposure map": mutual funds + direct stocks → one look-through view of
 * companies and sectors, compared with the market.
 *
 * Inputs persist in localStorage (same key as the first version, so anything
 * a visitor already entered carries over).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { getHoldings } from '../../lib/api';
import { computeExposure, matchStock, type StockIndex } from '../../lib/exposure';
import { nameKey } from '../../lib/analytics';
import { formatINRCompact, tidySchemeName } from '../../lib/format';
import { useStockIndex } from '../../hooks/useStockIndex';
import { FundSearchBox } from '../FundSearchBox';
import { Explain, Section, Skeleton } from '../ui';
import { StockPicker } from './StockPicker';
import { ImportHoldings, type ImportedFund, type ImportedStock } from './ImportHoldings';
import { ExposureReport } from './ExposureReport';
import { SwitchSimulator, type SimFund, type SwitchTarget } from './SwitchSimulator';
import { FundCosts } from './FundCosts';
import '../../styles/exposure.css';

const STORAGE_KEY = 'prikosh.overlap.portfolio.v1';

interface PortfolioFund {
  id: string;
  code: number | null;
  name?: string;
  amount: number;
}

interface DirectStock {
  id: string;
  name: string;
  symbol?: string | null;
  sector: string;
  amount: number;
}

function makeId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function loadSaved(): { funds: PortfolioFund[]; stocks: DirectStock[] } {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as {
      funds?: PortfolioFund[];
      stocks?: DirectStock[];
    };
    return {
      funds: Array.isArray(raw.funds) ? raw.funds : [],
      stocks: Array.isArray(raw.stocks) ? raw.stocks : [],
    };
  } catch {
    return { funds: [], stocks: [] };
  }
}

/**
 * Version 1 stored a free-text sector ("Banking"). Re-place those stocks via
 * the stock master so they land in the same buckets as fund holdings.
 */
function normaliseStocks(stocks: DirectStock[], index: StockIndex): DirectStock[] {
  return stocks.map((s) => {
    if (index.sectors.includes(s.sector)) return s;
    const m = s.name ? matchStock(index, s.symbol ?? s.name) : null;
    if (m && m.confidence >= 0.85) {
      return { ...s, name: m.stock.name, symbol: m.stock.symbol, sector: m.stock.sector ?? '' };
    }
    return { ...s, sector: '' };
  });
}

export function ExposureMap({ portfoliosCovered }: { portfoliosCovered: number | null }) {
  const { data: index, isLoading: indexLoading } = useStockIndex();
  const saved = useMemo(loadSaved, []);
  const [funds, setFunds] = useState<PortfolioFund[]>(
    saved.funds.length ? saved.funds : [{ id: makeId('fund'), code: null, amount: 100000 }],
  );
  const [stocks, setStocks] = useState<DirectStock[]>(saved.stocks);
  const [migrated, setMigrated] = useState(false);

  useEffect(() => {
    if (!index || migrated) return;
    setStocks((rows) => normaliseStocks(rows, index));
    setMigrated(true);
  }, [index, migrated]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ funds, stocks }));
      } catch {
        // private mode / storage full: the map still works for this visit
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [funds, stocks]);

  const holdings = useQueries({
    queries: funds.map((f) => ({
      queryKey: ['holdings', f.code],
      queryFn: () => getHoldings(f.code!),
      enabled: f.code !== null,
      staleTime: 24 * 60 * 60 * 1000,
      retry: 1,
    })),
  });
  const pendingFunds = funds.filter((f, i) => f.code !== null && holdings[i]?.isLoading).length;
  const fundsLoading = pendingFunds > 0;

  const fundInputs: SimFund[] = useMemo(
    () =>
      funds
        .filter((f) => f.code !== null && f.amount > 0)
        .map((f) => ({
          id: f.id,
          code: f.code!,
          label: f.name ? tidySchemeName(f.name) : `Fund ${f.code}`,
          amount: f.amount,
          holdings: holdings[funds.indexOf(f)]?.data?.holdings ?? null,
        })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [funds, ...holdings.map((h) => h.data)],
  );
  const result = useMemo(
    () =>
      computeExposure(
        fundInputs,
        stocks,
        index ? (name) => index.byKey.get(nameKey(name))?.cap ?? null : undefined,
      ),
    [fundInputs, stocks, index],
  );

  const [switchTarget, setSwitchTarget] = useState<SwitchTarget | null>(null);
  const simRef = useRef<HTMLDivElement>(null);
  const tryFund = (code: number, name: string) => {
    setSwitchTarget({ code, name });
    window.requestAnimationFrame(() => simRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  };
  const applySwitch = (fromId: string, to: SwitchTarget, amount: number) => {
    setFunds((rows) => {
      const next = rows
        .map((r) => (r.id === fromId ? { ...r, amount: r.amount - amount } : r))
        .filter((r) => r.id !== fromId || r.amount > 0);
      const existing = next.findIndex((r) => r.code === to.code);
      if (existing >= 0) next[existing] = { ...next[existing], amount: next[existing].amount + amount };
      else next.push({ id: makeId('fund'), code: to.code, name: to.name, amount });
      return next;
    });
    setSwitchTarget(null);
  };

  const updateFund = (id: string, patch: Partial<PortfolioFund>) =>
    setFunds((rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const updateStock = (id: string, patch: Partial<DirectStock>) =>
    setStocks((rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const addImported = (rows: ImportedStock[]) =>
    setStocks((prev) => {
      const next = [...prev];
      for (const r of rows) {
        // importing the same stock again replaces its amount instead of double-counting
        const existing = next.findIndex((s) => (r.symbol && s.symbol === r.symbol) || s.name === r.name);
        if (existing >= 0) next[existing] = { ...next[existing], amount: r.amount, sector: r.sector || next[existing].sector };
        else next.push({ id: makeId('stock'), ...r });
      }
      return next.filter((s) => s.name.trim() || s.amount > 0);
    });

  const addImportedFunds = (rows: ImportedFund[]) =>
    setFunds((prev) => {
      // drop empty "search a fund" rows, and let a re-import replace amounts
      const next = prev.filter((f) => f.code !== null);
      for (const r of rows) {
        const existing = next.findIndex((f) => f.code === r.code);
        if (existing >= 0) next[existing] = { ...next[existing], amount: r.amount };
        else next.push({ id: makeId('fund'), code: r.code, name: r.name, amount: r.amount });
      }
      return next;
    });

  const sectors = index?.sectors ?? [];
  const heldFundCodes = useMemo(() => new Set(funds.map((f) => f.code).filter((c): c is number => c !== null)), [funds]);
  const stockTotal = stocks.reduce((a, s) => a + (s.amount > 0 ? s.amount : 0), 0);

  return (
    <Section
      title="My exposure map"
      sub="Add the mutual funds you hold and your own stocks. PriKosh opens every fund up into the companies it owns, adds your stocks on top, and shows where your money really sits, sector by sector, against the whole market."
      right={
        portfoliosCovered ? (
          <span className="muted" style={{ fontSize: 12 }}>
            {portfoliosCovered} fund portfolios bundled
          </span>
        ) : null
      }
    >
      <Explain k="lookThrough" />
      <div style={{ marginTop: 12 }}>
        <ImportHoldings sectors={sectors} onAdd={addImported} onAddFunds={addImportedFunds} />
      </div>
      <div className="grid-2" style={{ alignItems: 'start', marginTop: 18 }}>
        <div>
          <h3 className="xray-h3">Mutual funds you hold</h3>
          <div style={{ display: 'grid', gap: 10 }}>
            {funds.map((f) => (
              <div key={f.id} className="card" style={{ padding: 12 }}>
                <div className="xray-input-row">
                  {f.code ? (
                    <button
                      className="btn btn-ghost xray-picked"
                      onClick={() => updateFund(f.id, { code: null, name: undefined })}
                      title="Change fund"
                    >
                      <span>{f.name ? tidySchemeName(f.name) : `Fund ${f.code}`}</span>
                    </button>
                  ) : (
                    <div className="xray-grow">
                      <FundSearchBox compact onSelect={(code, name) => updateFund(f.id, { code, name })} placeholder="Search fund…" />
                    </div>
                  )}
                  <input
                    className="input xray-amount"
                    type="number"
                    min="0"
                    value={f.amount || ''}
                    placeholder="₹ value"
                    onChange={(e) => updateFund(f.id, { amount: Number(e.target.value) })}
                    aria-label="Current value in this fund"
                  />
                  <button
                    className="icon-btn"
                    onClick={() => setFunds((rows) => rows.filter((r) => r.id !== f.id))}
                    aria-label="Remove fund"
                    title="Remove fund"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button
            className="btn btn-ghost"
            style={{ marginTop: 10 }}
            onClick={() => setFunds((rows) => [...rows, { id: makeId('fund'), code: null, amount: 100000 }])}
          >
            <Plus size={15} /> Add fund
          </button>
        </div>

        <div>
          <h3 className="xray-h3">
            Stocks you hold
            {stockTotal > 0 && <span className="muted xray-h3-sub">{formatINRCompact(stockTotal)}</span>}
          </h3>
          <div style={{ display: 'grid', gap: 8 }}>
            {stocks.map((s) => (
              <div key={s.id} className="card" style={{ padding: 10 }}>
                <div className="xray-input-row">
                  {s.name ? (
                    <button
                      className="btn btn-ghost xray-picked"
                      onClick={() => updateStock(s.id, { name: '', symbol: null })}
                      title="Change stock"
                    >
                      <span>{s.name}</span>
                      {s.symbol && <span className="mono muted" style={{ fontSize: 11 }}>{s.symbol}</span>}
                    </button>
                  ) : (
                    <div className="xray-grow">
                      <StockPicker
                        autoFocus
                        onPick={(st) =>
                          updateStock(s.id, { name: st.name, symbol: st.symbol, sector: st.sector ?? s.sector })
                        }
                      />
                    </div>
                  )}
                  <select
                    className={`select xray-select${s.name && !s.sector ? ' is-missing' : ''}`}
                    value={s.sector}
                    onChange={(e) => updateStock(s.id, { sector: e.target.value })}
                    aria-label="Sector"
                  >
                    <option value="">Sector?</option>
                    {sectors.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                  <input
                    className="input xray-amount"
                    type="number"
                    min="0"
                    value={s.amount || ''}
                    placeholder="₹ value"
                    onChange={(e) => updateStock(s.id, { amount: Number(e.target.value) })}
                    aria-label="Current value of this stock"
                  />
                  <button
                    className="icon-btn"
                    onClick={() => setStocks((rows) => rows.filter((r) => r.id !== s.id))}
                    aria-label="Remove stock"
                    title="Remove stock"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <button
              className="btn btn-ghost"
              onClick={() => setStocks((rows) => [...rows, { id: makeId('stock'), name: '', sector: '', amount: 50000 }])}
            >
              <Plus size={15} /> Add a stock by hand
            </button>
            {stocks.length > 1 && (
              <button className="btn btn-ghost" onClick={() => setStocks([])}>
                <Trash2 size={15} /> Clear stocks
              </button>
            )}
          </div>
        </div>
      </div>

      {result.total > 0 && (
        <div style={{ marginTop: 24 }}>
          {fundsLoading && result.mapped > 0 && (
            <p className="muted" style={{ fontSize: 13, marginBottom: 10 }}>
              Still opening {pendingFunds} fund{pendingFunds === 1 ? '' : 's'}; the picture below updates when{' '}
              {pendingFunds === 1 ? 'it arrives' : 'they arrive'}.
            </p>
          )}
          {indexLoading || !index || (fundsLoading && result.mapped === 0) ? (
            <div style={{ display: 'grid', gap: 10 }}>
              <Skeleton h={84} />
              <Skeleton h={220} />
            </div>
          ) : (
            <>
              <ExposureReport result={result} index={index} heldFundCodes={heldFundCodes} onTry={tryFund} />
              <FundCosts funds={fundInputs} />
              <SwitchSimulator
                ref={simRef}
                funds={fundInputs}
                stocks={stocks}
                current={result}
                index={index}
                target={switchTarget}
                onTarget={setSwitchTarget}
                onApply={applySwitch}
              />
            </>
          )}
        </div>
      )}
    </Section>
  );
}
