/**
 * Bring direct stocks in from a broker screenshot or export, then let the
 * user confirm every row before it touches the exposure map.
 *
 * Screenshot → lib/ocr (on device) → lib/holdingsImport.parseScreenshotText
 * CSV / XLSX → lib/holdingsImport.readHoldingsFile
 * Both → toReviewRows → review table → onAdd
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, FileSpreadsheet, ImageUp, Loader2, X } from 'lucide-react';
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

const reader: ScreenshotReader = tesseractReader;

const isImage = (f: File) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|heic)$/i.test(f.name);
const isSheet = (f: File) => /\.(csv|xlsx|xls|txt)$/i.test(f.name) || f.type === 'text/csv';

export function ImportHoldings({ sectors, onAdd }: { sectors: string[]; onAdd: (rows: ImportedStock[]) => void }) {
  const { data: index } = useStockIndex();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<{ pct: number; stage: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<ReviewRow[] | null>(null);
  const [sectorOf, setSectorOf] = useState<Record<string, string>>({});
  const [source, setSource] = useState<'screenshot' | 'file' | null>(null);
  const [dragging, setDragging] = useState(false);

  const handle = useCallback(
    async (file: File) => {
      if (!index) return;
      setError(null);
      setRows(null);
      try {
        let found: ImportedRow[];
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
          throw new Error('Use a screenshot (PNG/JPG) or your broker’s holdings export (CSV/XLSX).');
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
  const chosenTotal = chosen.reduce((a, r) => a + r.amount, 0);

  const commit = () => {
    onAdd(
      chosen.map((r) => ({
        name: r.match!.stock.name,
        symbol: r.match!.stock.symbol,
        sector: sectorOf[r.id] ?? '',
        amount: r.amount,
      })),
    );
    setRows(null);
    setSource(null);
  };

  if (rows) {
    return (
      <div className="card xray-review">
        <div className="xray-review-head">
          <strong>
            Found {rows.length} holding{rows.length === 1 ? '' : 's'} in your {source}
          </strong>
          <span className="muted">Check each row, fix anything that was misread, then add.</span>
        </div>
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
        {rows.some((r) => r.amountGuessed) && (
          <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
            Values outlined in marigold were the largest figure near the stock. Make sure each one is the current value.
          </p>
        )}
        <div className="xray-review-foot">
          <button className="btn btn-primary" disabled={chosen.length === 0} onClick={commit}>
            <Check size={15} /> Add {chosen.length} stock{chosen.length === 1 ? '' : 's'} · {formatINRCompact(chosenTotal)}
          </button>
          <button className="btn btn-ghost" onClick={() => setRows(null)}>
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
              <ImageUp size={20} />
              <FileSpreadsheet size={20} />
            </span>
            <span className="xray-drop-title">Import your stocks from a screenshot or broker export</span>
            <span className="muted xray-drop-sub">
              Zerodha, Groww, Upstox, Angel One and others. Drop the file here, click to choose, or paste a screenshot
              (Ctrl+V). It is read on your device and never uploaded.
            </span>
          </>
        )}
      </button>
      <input
        ref={inputRef}
        type="file"
        hidden
        accept="image/*,.csv,.xlsx,.txt"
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
