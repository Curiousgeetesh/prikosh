/**
 * PDF → plain text lines, on the device. Used for CAS statements, which are
 * password-protected (CAMS/KFintech: PAN in capitals; NSDL/CDSL: PAN +
 * date of birth). pdf.js is loaded only when someone drops a PDF.
 */

export class PdfPasswordError extends Error {
  readonly wrong: boolean;
  constructor(wrong: boolean) {
    super(wrong ? 'That password didn’t open the statement.' : 'This statement is password-protected.');
    this.wrong = wrong;
  }
}

interface PositionedText {
  str: string;
  transform: number[];
  width: number;
}

/**
 * Rebuild reading-order lines from positioned text runs: group by baseline
 * (within 2pt), sort left to right, and keep a visible gap between columns.
 */
export function itemsToLines(items: PositionedText[]): string[] {
  const rows: { y: number; parts: { x: number; end: number; s: string }[] }[] = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    const x = it.transform[4];
    const y = it.transform[5];
    let row = rows.find((r) => Math.abs(r.y - y) <= 2);
    if (!row) rows.push((row = { y, parts: [] }));
    row.parts.push({ x, end: x + it.width, s: it.str });
  }
  rows.sort((a, b) => b.y - a.y); // PDF y grows upwards
  return rows.map((r) => {
    r.parts.sort((a, b) => a.x - b.x);
    let line = '';
    let lastEnd = -Infinity;
    for (const p of r.parts) {
      if (line) line += p.x - lastEnd > 12 ? '   ' : p.x - lastEnd > 1 ? ' ' : '';
      line += p.s;
      lastEnd = p.end;
    }
    return line.trim();
  });
}

export async function readPdfText(file: File, password?: string): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

  const data = new Uint8Array(await file.arrayBuffer());
  let doc;
  try {
    doc = await pdfjs.getDocument({ data, password }).promise;
  } catch (e) {
    if (e && typeof e === 'object' && 'name' in e && e.name === 'PasswordException') {
      throw new PdfPasswordError(Boolean(password));
    }
    throw new Error('Couldn’t open that PDF. Is it a statement downloaded from CAMS, KFintech, NSDL or CDSL?');
  }
  const lines: string[] = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      lines.push(...itemsToLines(content.items.filter((i) => 'str' in i) as PositionedText[]));
    }
  } finally {
    void doc.destroy();
  }
  return lines;
}
