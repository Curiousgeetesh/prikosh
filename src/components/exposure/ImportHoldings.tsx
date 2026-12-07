/**
 * Bring holdings in from a broker screenshot, a broker export or a CAS
 * statement, then let the user confirm every row before it touches the
 * exposure map.
 *
 * Screenshot → lib/ocr (on device) → lib/holdingsImport.parseScreenshotText
 * CSV / XLSX → lib/holdingsImport.readHoldingsFile
 * CAS PDF    → lib/pdfText (on device, password) → lib/casImport.parseCasText
 * All → review table → onAdd (stocks) / onAddFunds (funds)
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, FileSpreadsheet, FileText, ImageUp, KeyRound, Loader2, X } from 'lucide-react';
import { loadIsinMap, parseCasText, type CasFund } from '../../lib/casImport';
import { PdfPasswordError, readPdfText } from '../../lib/pdfText';
import {
  bestReading,
  readHoldingsFile,
  toReviewRows,
  type ImportedRow,
  type ReviewRow,
} from '../../lib/holdingsImport';
import { tesseractReader, type ScreenshotReader } from '../../lib/ocr';
import type { StockRef } from '../../lib/exposure';
import { formatINRCompact } from '../../lib/format';
import { useStockIndex } from '../../hooks/useStockIndex';
import { StockPicker } from './StockPicker';

export interface ImportedStock {
  name: string;
  symbol: string | null;
  sector: string;
  amount: number;
}

export interface ImportedFund {
  code: number;
  name: string;
  amount: number;
}

interface FundReviewRow extends CasFund {
  id: string;
  include: boolean;
  amount: number;
}

const reader: ScreenshotReader = tesseractReader;

const isImage = (f: File) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|heic)$/i.test(f.name);
const isSheet = (f: File) => /\.(csv|xlsx|xls|txt)$/i.test(f.name) || f.type === 'text/csv';
const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

function addLabel(stocks: number, funds: number): string {
  const part = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (funds && stocks) return `${part(funds, 'fund', 'funds')} + ${part(stocks, 'stock', 'stocks')}`;
  if (funds) return part(funds, 'fund', 'funds');
  return part(stocks, 'stock', 'stocks');
}

export function ImportHoldings({
  sectors,
  onAdd,
  onAddFunds,
}: {
  sectors: string[];
  onAdd: (rows: ImportedStock[]) => void;
  onAddFunds: (rows: ImportedFund[]) => void;
}) {
  const { data: index } = useStockIndex();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<{ pct: number; stage: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<ReviewRow[] | null>(null);
  const [fundRows, setFundRows] = useState<FundReviewRow[]>([]);
  const [sectorOf, setSectorOf] = useState<Record<string, string>>({});
  const [source, setSource] = useState<'screenshot' | 'file' | 'statement' | null>(null);
  const [dragging, setDragging] = useState(false);
  const [locked, setLocked] = useState<{ file: File; wrong: boolean } | null>(null);
  const [password, setPassword] = useState('');

  const handle = useCallback(
    async (file: File, pdfPassword?: string) => {
      if (!index) return;
      setError(null);
      setRows(null);
      setFundRows([]);
      try {
        let found: ImportedRow[];
        if (isPdf(file)) {
          setSource('statement');
          setBusy({ pct: 30, stage: 'Opening statement' });
          let lines: string[];
          try {
            lines = await readPdfText(file, pdfPassword);
          } catch (e) {
            if (e instanceof PdfPasswordError) {
              setLocked({ file, wrong: e.wrong });
              return;
            }
            throw e;
          }
          setLocked(null);
          setPassword('');
          setBusy({ pct: 80, stage: 'Reading holdings' });
          const cas = parseCasText(lines, await loadIsinMap());
          if (cas.funds.length === 0 && cas.stocks.length === 0) {
            throw new Error(
              'No holdings found in that PDF. Use a CAS from CAMS, KFintech, NSDL or CDSL (the detailed or summary statement).',
            );
          }
          setFundRows(
            cas.funds.map((f, i) => ({
              ...f,
              id: `cas-${i}-${f.isin}`,
              amount: Math.round(f.value ?? 0),
              include: f.code !== null && (f.value ?? 0) > 0,
            })),
          );
          const review = toReviewRows(cas.stocks, index);
          setRows(review);
          setSectorOf(Object.fromEntries(review.map((r) => [r.id, r.match?.stock.sector ?? ''])));
          return;
        }
        if (isImage(file)) {
          setSource('screenshot');
          setBusy({ pct: 0, stage: 'Preparing image' });
          const texts = await reader.read(file, (pct, stage) => setBusy({ pct, stage }));
          // dev builds keep the raw transcription for debugging parser rules
          if (import.meta.env.DEV) (window as unknown as { __ocrTexts: string[] }).__ocrTexts = texts;
          found = bestReading(texts, index);
        } else if (isSheet(file)) {
          setSource('file');
          setBusy({ pct: 50, stage: 'Reading file' });
          found = await readHoldingsFile(file);
        } else {
          throw new Error('Use a screenshot (PNG/JPG), your broker’s holdings export (CSV/XLSX) or a CAS statement (PDF).');
        }
        if (found.length === 0) {
          throw new Error(
            isImage(file)
              ? 'Couldn’t spot any holdings in that image. Try a sharper, uncropped screenshot of the holdings list, or use your broker’s CSV export.'
              : 'Couldn’t find a holdings table in that file. It needs a stock/symbol column and a quantity or value column.',
          );
        }
        const review = toReviewRows(found, index);
        setRows(review);
        setSectorOf(Object.fromEntries(review.map((r) => [r.id, r.match?.stock.sector ?? ''])));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Something went wrong reading that file.');
      } finally {
        setBusy(null);
      }
    },
    [index],
  );

  // Ctrl/Cmd+V a screenshot anywhere on the page while this panel is open.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find(isImage);
      if (file && !busy) {
        e.preventDefault();
        handle(file);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handle, busy]);

  const update = (id: string, patch: Partial<ReviewRow>) =>
    setRows((rs) => rs?.map((r) => (r.id === id ? { ...r, ...patch } : r)) ?? null);

  const repick = (id: string, stock: StockRef) => {
    update(id, { match: { stock, how: 'name', confidence: 1 }, include: true });
    setSectorOf((s) => ({ ...s, [id]: stock.sector ?? s[id] ?? '' }));
  };

  const chosen = rows?.filter((r) => r.include && r.amount > 0 && r.match) ?? [];
  const chosenFunds = fundRows.filter((f) => f.include && f.amount > 0 && f.code !== null);
  const chosenTotal = chosen.reduce((a, r) => a + r.amount, 0) + chosenFunds.reduce((a, f) => a + f.amount, 0);
  const chosenCount = chosen.length + chosenFunds.length;

  const updateFund = (id: string, patch: Partial<FundReviewRow>) =>
    setFundRows((fs) => fs.map((f) => (f.id === id ? { ...f, ...patch } : f)));

  const discard = () => {
    setRows(null);
    setFundRows([]);
    setSource(null);
  };

  const commit = () => {
    if (chosen.length) {
      onAdd(
        chosen.map((r) => ({
          name: r.match!.stock.name,
          symbol: r.match!.stock.symbol,
          sector: sectorOf[r.id] ?? '',
          amount: r.amount,
        })),
      );
    }
    if (chosenFunds.length) {
      onAddFunds(chosenFunds.map((f) => ({ code: f.code!, name: f.label, amount: f.amount })));
    }
    discard();
  };

  if (locked) {
    return (
      <form
        className="card xray-review"
        onSubmit={(e) => {
          e.preventDefault();
          if (password) handle(locked.file, password);
        }}
      >
        <div className="xray-review-head">
          <strong>
            <KeyRound size={14} style={{ verticalAlign: -2 }} /> {locked.file.name} is password-protected
          </strong>
          <span className="muted">
            Requested from CAMS or KFintech: the password you made up on their form. Monthly CAS from NSDL or CDSL: your
            PAN in capitals followed by your date of birth (ABCDE1234F01011990). It is used only to open the file on this
            device and isn’t stored.
          </span>
        </div>
        <div className="xray-input-row">
          <input
            className="input xray-grow"
            type="password"
            autoFocus
            autoComplete="off"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Statement password"
            aria-label="Statement password"
          />
          <button className="btn btn-primary" type="submit" disabled={!password || !!busy}>
            {busy ? <Loader2 size={15} className="xray-spin" /> : <Check size={15} />} Open
          </button>
          <button
            className="btn btn-ghost"
            type="button"
            onClick={() => {
              setLocked(null);
              setPassword('');
            }}
          >
            <X size={15} /> Cancel
          </button>
        </div>
        {locked.wrong && (
          <p className="xray-error" role="alert">
            <AlertTriangle size={14} /> That password didn’t open it. Check capital letters, and for NSDL or CDSL the date format.
          </p>
        )}
      </form>
    );
  }

  if (rows) {
    const total = rows.length + fundRows.length;
    return (
      <div className="card xray-review">
        <div className="xray-review-head">
          <strong>
            Found {total} holding{total === 1 ? '' : 's'} in your {source}
          </strong>
          <span className="muted">Check each row, fix anything that was misread, then add.</span>
        </div>
        {fundRows.length > 0 && (
          <div className="table-wrap" style={{ marginBottom: rows.length ? 14 : 0 }}>
            <table className="data xray-review-table">
              <thead>
                <tr>
                  <th aria-label="Include" />
                  <th>Mutual fund</th>
                  <th className="r">Units</th>
                  <th className="r">Value (₹)</th>
                </tr>
              </thead>
              <tbody>
                {fundRows.map((f) => (
                  <tr key={f.id} className={f.include ? '' : 'is-off'}>
                    <td>
                      <input
                        type="checkbox"
                        checked={f.include}
                        disabled={f.code === null}
                        onChange={(e) => updateFund(f.id, { include: e.target.checked })}
                        aria-label={`Include ${f.label}`}
                      />
                    </td>
                    <td style={{ minWidth: 220 }}>
                      {f.label}
                      {f.code === null && (
                        <span className="xray-warn" style={{ display: 'flex' }}>
                          <AlertTriangle size={13} /> Not in PriKosh’s fund list ({f.isin})
                        </span>
                      )}
                    </td>
                    <td className="r mono">{f.units?.toLocaleString('en-IN', { maximumFractionDigits: 3 }) ?? '-'}</td>
                    <td className="r">
                      <input
                        className={`input xray-amount${f.value === undefined ? ' is-guessed' : ''}`}
                        type="number"
                        min="0"
                        value={f.amount || ''}
                        placeholder="₹ value"
                        onChange={(e) =>
                          updateFund(f.id, { amount: Number(e.target.value), include: f.code !== null && Number(e.target.value) > 0 })
                        }
                        aria-label={`Value of ${f.label}`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 0 && (
        <div className="table-wrap">
          <table className="data xray-review-table">
            <thead>
              <tr>
                <th aria-label="Include" />
                <th>Read as</th>
                <th>Company</th>
                <th>Sector</th>
                <th className="r">Qty</th>
                <th className="r">Value (₹)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const unsure = !r.match || r.match.confidence < 0.85;
                return (
                  <tr key={r.id} className={r.include ? '' : 'is-off'}>
                    <td>
                      <input
                        type="checkbox"
                        checked={r.include}
                        disabled={!r.match}
                        onChange={(e) => update(r.id, { include: e.target.checked })}
                        aria-label={`Include ${r.label}`}
                      />
                    </td>
                    <td className="mono muted">{r.label}</td>
                    <td style={{ minWidth: 200 }}>
                      {r.match && !unsure ? (
                        <span>
                          {r.match.stock.name}
                          {r.match.stock.symbol && <span className="mono muted"> · {r.match.stock.symbol}</span>}
                        </span>
                      ) : (
                        <div>
                          <span className="xray-warn">
                            <AlertTriangle size={13} /> {r.match ? `Is it ${r.match.stock.name}?` : 'Not recognised'}
                          </span>
                          <StockPicker
                            initial=""
                            placeholder="Search the right company"
                            onPick={(s) => repick(r.id, s)}
                          />
                        </div>
                      )}
                    </td>
                    <td>
                      <select
                        className="select xray-select"
                        value={sectorOf[r.id] ?? ''}
                        onChange={(e) => setSectorOf((s) => ({ ...s, [r.id]: e.target.value }))}
                        aria-label="Sector"
                      >
                        <option value="">Pick sector</option>
                        {sectors.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </td>
                    <td className="r mono">{r.qty ?? '-'}</td>
                    <td className="r">
                      <input
                        className={`input xray-amount${r.amountGuessed ? ' is-guessed' : ''}`}
                        type="number"
                        min="0"
                        value={r.amount || ''}
                        title={r.amountGuessed ? 'Best guess from the screenshot. Please check.' : undefined}
                        onChange={(e) => update(r.id, { amount: Number(e.target.value), amountGuessed: false })}
                        aria-label={`Value of ${r.label}`}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        )}
        {rows.some((r) => r.amountGuessed) && (
          <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
            Values outlined in marigold were the largest figure near the stock. Make sure each one is the current value.
          </p>
        )}
        <div className="xray-review-foot">
          <button className="btn btn-primary" disabled={chosenCount === 0} onClick={commit}>
            <Check size={15} /> Add {addLabel(chosen.length, chosenFunds.length)} · {formatINRCompact(chosenTotal)}
          </button>
          <button className="btn btn-ghost" onClick={discard}>
            <X size={15} /> Discard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <button
        type="button"
        className={`xray-drop${dragging ? ' is-drag' : ''}`}
        disabled={!index || !!busy}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files[0];
          if (f) handle(f);
        }}
      >
        {busy ? (
          <>
            <Loader2 size={20} className="xray-spin" />
            <span>
              {busy.stage}… {busy.pct > 0 && `${busy.pct}%`}
            </span>
            <span className="xray-progress">
              <span style={{ width: `${busy.pct}%` }} />
            </span>
          </>
        ) : (
          <>
            <span className="xray-drop-icons">
              <FileText size={20} />
              <ImageUp size={20} />
              <FileSpreadsheet size={20} />
            </span>
            <span className="xray-drop-title">Import your holdings</span>
            <span className="muted xray-drop-sub">
              A CAS statement PDF from CAMS, KFintech, NSDL or CDSL brings in all your mutual funds (and shares, from
              NSDL/CDSL). Or a holdings screenshot or export from Zerodha, Groww, Upstox, Angel One and others. Drop it
              here, click to choose, or paste a screenshot (Ctrl+V). Everything is read on your device and never uploaded.
            </span>
          </>
        )}
      </button>
      <input
        ref={inputRef}
        type="file"
        hidden
        accept="application/pdf,.pdf,image/*,.csv,.xlsx,.txt"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handle(f);
          e.target.value = '';
        }}
      />
      {error && (
        <p className="xray-error" role="alert">
          <AlertTriangle size={14} /> {error}
        </p>
      )}
    </div>
  );
}
