/**
 * Screenshot → text, on the user's device.
 *
 * The reader is a swappable piece: today Tesseract.js (WebAssembly, runs in a
 * web worker; the image never leaves the browser). A server-side vision
 * reader can implement the same ScreenshotReader interface later without
 * touching the parser or the UI.
 *
 * Tesseract's engine and English model (~4 MB) are fetched from jsDelivr the
 * first time someone reads a screenshot, then cached by the browser.
 */

export interface ScreenshotReader {
  /** One or more independent transcriptions of the image; the caller keeps the best. */
  read(image: File, onProgress?: (pct: number, stage: string) => void): Promise<string[]>;
}

/**
 * Broker apps are often dark-mode, small-text, low-contrast. Tesseract reads
 * dark text on a light background best, at roughly 2× phone resolution.
 */
export async function prepareImage(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file);
  const scale = bitmap.width < 1400 ? Math.min(2.5, 1800 / bitmap.width) : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  let sum = 0;
  let lo = 255;
  let hi = 0;
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = g;
    sum += g;
    if (g < lo) lo = g;
    if (g > hi) hi = g;
  }
  const dark = sum / (d.length / 4) < 128;
  const range = Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    let g = ((d[i] - lo) / range) * 255; // stretch contrast
    if (dark) g = 255 - g; // dark mode → dark text on light
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export const tesseractReader: ScreenshotReader = {
  async read(image, onProgress) {
    onProgress?.(2, 'Preparing image');
    const canvas = await prepareImage(image);
    onProgress?.(8, 'Loading reader');
    const { createWorker, PSM } = await import('tesseract.js');
    const worker = await createWorker('eng', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text') onProgress?.(30 + Math.round(m.progress * 68), 'Reading holdings');
        else if (typeof m.progress === 'number') onProgress?.(8 + Math.round(m.progress * 20), 'Loading reader');
      },
    });
    try {
      // "sparse text" keeps columns of numbers next to their labels
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, preserve_interword_spaces: '1' });
      const sparse = await worker.recognize(canvas);
      await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
      const auto = await worker.recognize(canvas);
      onProgress?.(100, 'Done');
      // Two readings of the same image: table-like screens suit one, card-like the other.
      return [auto.data.text, sparse.data.text];
    } finally {
      await worker.terminate();
    }
  },
};
