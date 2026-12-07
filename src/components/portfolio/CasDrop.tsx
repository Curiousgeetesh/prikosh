/**
 * Drop a CAS statement PDF to (re)build "My portfolio". Read on the device;
 * the password opens the PDF and is never stored.
 */
import { useRef, useState } from 'react';
import { AlertTriangle, Check, FileText, KeyRound, Loader2, X } from 'lucide-react';
import { loadIsinMap, parseCasText } from '../../lib/casImport';
import { PdfPasswordError, readPdfText } from '../../lib/pdfText';
import { portfolioFromCas, type Portfolio } from '../../lib/portfolio';

export function CasDrop({ onLoaded, compact = false }: { onLoaded: (p: Portfolio) => void; compact?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState<{ file: File; wrong: boolean } | null>(null);
  const [password, setPassword] = useState('');
  const [dragging, setDragging] = useState(false);

  const open = async (file: File, pw?: string) => {
    setError(null);
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      setError('Use the CAS statement PDF from CAMS, KFintech, NSDL or CDSL.');
      return;
    }
    setBusy(true);
    try {
      let lines: string[];
      try {
        lines = await readPdfText(file, pw);
      } catch (e) {
        if (e instanceof PdfPasswordError) {
          setLocked({ file, wrong: e.wrong });
          return;
        }
        throw e;
      }
      const cas = parseCasText(lines, await loadIsinMap());
      const p = portfolioFromCas(cas.funds, cas.asOf);
      if (p.funds.length === 0) {
        throw new Error('No mutual fund holdings with units were found in that statement.');
      }
      setLocked(null);
      setPassword('');
      onLoaded(p);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t read that statement.');
    } finally {
      setBusy(false);
    }
  };

  if (locked) {
    return (
      <form
        className="card xray-review"
        onSubmit={(e) => {
          e.preventDefault();
          if (password) open(locked.file, password);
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
          <button className="btn btn-primary" type="submit" disabled={!password || busy}>
            {busy ? <Loader2 size={15} className="xray-spin" /> : <Check size={15} />} Open
          </button>
          <button className="btn btn-ghost" type="button" onClick={() => setLocked(null)}>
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

  return (
    <div>
      <button
        type="button"
        className={`xray-drop${dragging ? ' is-drag' : ''}`}
        style={compact ? { minHeight: 72, padding: 12 } : undefined}
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files[0];
          if (f) open(f);
        }}
      >
        {busy ? (
          <>
            <Loader2 size={20} className="xray-spin" />
            <span>Reading your statement…</span>
          </>
        ) : (
          <>
            <span className="xray-drop-icons">
              <FileText size={20} />
            </span>
            <span className="xray-drop-title">{compact ? 'Import a newer statement' : 'Drop your CAS statement PDF'}</span>
            {!compact && (
              <span className="muted xray-drop-sub">
                Get it free from CAMS or KFintech (all your mutual funds) or NSDL/CDSL. It is read on this device and
                never uploaded; your portfolio is saved only in this browser.
              </span>
            )}
          </>
        )}
      </button>
      <input
        ref={input}
        type="file"
        hidden
        accept="application/pdf,.pdf"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) open(f);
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
