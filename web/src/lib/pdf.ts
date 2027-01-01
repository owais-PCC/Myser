// Reads the words of a PDF here in the browser. Only they are sent, so the file and its password stay on the computer (ADR-038).
import type { PDFDocumentProxy } from 'pdfjs-dist';

/** x, baseline from the top, width, text. In points. */
type Word = [number, number, number, string];

export class PasswordNeeded extends Error {
  readonly wrong: boolean;
  constructor(wrong: boolean) {
    super('This PDF has a password');
    this.wrong = wrong;
  }
}

export const isPdf = (bytes: Uint8Array) => String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-';

/** The JSON that the server takes instead of a PDF. */
export async function wordsOfPdf(bytes: Uint8Array, password?: string): Promise<string> {
  // Large, and most people never need it.
  const [pdf, { default: worker }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdf.GlobalWorkerOptions.workerSrc = worker;
  // The reader takes over the bytes, and another password may be tried.
  const task = pdf.getDocument({ data: bytes.slice(), password });
  try {
    return JSON.stringify({ pages: await pagesOf(await task.promise) });
  } catch (error) {
    if (error instanceof pdf.PasswordException) throw new PasswordNeeded(password !== undefined);
    throw new Error('This PDF can’t be opened. Download it from your bank again.');
  } finally {
    void task.destroy();
  }
}

export async function pagesOf(file: PDFDocumentProxy): Promise<Word[][]> {
  const pages: Word[][] = [];
  for (let n = 1; n <= Math.min(file.numPages, 61); n++) {
    const page = await file.getPage(n);
    const view = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    pages.push(items.flatMap((item): Word[] => {
      if (!('str' in item) || !item.str.trim()) return [];
      const [x, y] = view.convertToViewportPoint(item.transform[4] as number, item.transform[5] as number) as [number, number];
      // One item may hold several words. Each gets its share of the width.
      const letter = item.width / item.str.length;
      return [...item.str.matchAll(/\S+/g)].map((m) => [round(x + m.index * letter), round(y), round(m[0].length * letter), m[0]]);
    }));
    page.cleanup();
  }
  return pages;
}
const round = (n: number) => Math.round(n * 10) / 10;
