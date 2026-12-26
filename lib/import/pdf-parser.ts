import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';

export async function extractTextFromPdf(buffer: ArrayBuffer, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('pdfjs/build/pdf.worker.min.mjs');
  const task = getDocument({
    data: buffer,
    cMapUrl: chrome.runtime.getURL('pdfjs/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: chrome.runtime.getURL('pdfjs/standard_fonts/'),
    useWorkerFetch: true,
    useWasm: false,
    disableFontFace: true,
    isOffscreenCanvasSupported: false,
  });
  const cancel = () => { void task.destroy(); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 50) throw new Error('too-large');
    let text = '';
    for (let index = 1; index <= pdf.numPages; index++) {
      signal.throwIfAborted();
      const page = await pdf.getPage(index);
      const { items } = await page.getTextContent();
      let baseline: number | undefined;
      let endX = 0;
      for (const item of items) {
        if (!('str' in item)) continue;
        const [, , , height, x, y] = item.transform;
        if (baseline !== undefined) {
          if (Math.abs(y - baseline) > 2) text += '\n';
          else if (x - endX > Math.max(1, Math.abs(height) * 0.2)) text += ' ';
        }
        text += item.str;
        if (item.hasEOL) text += '\n';
        baseline = item.hasEOL ? undefined : y;
        endX = x + item.width;
        if (text.length > 250_000) throw new Error('too-large');
      }
      text += '\n';
      page.cleanup();
    }
    return text;
  } finally {
    signal.removeEventListener('abort', cancel);
    if (!signal.aborted) await task.destroy();
  }
}
