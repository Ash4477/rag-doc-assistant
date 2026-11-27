import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PageText } from '../types.js';

export function isPdf(buffer: Buffer): boolean {
  return buffer.subarray(0, 5).toString('latin1') === '%PDF-';
}

/** Extracts text per page (1-based page numbers) using pdf.js. */
export async function extractPdfPages(buffer: Buffer): Promise<PageText[]> {
  const pdf = await getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  }).promise;

  try {
    const pages: PageText[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      let text = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        text += item.str;
        text += item.hasEOL ? '\n' : ' ';
      }
      pages.push({ page: pageNumber, text: text.trim() });
      page.cleanup();
    }
    return pages;
  } finally {
    await pdf.destroy();
  }
}

/** Minimal HTML-to-text for pages fetched by the scheduled URL/RSS workflow. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/**
 * PDFs are split into real pages. Plain text / HTML has no pages, so it is treated as page 1.
 */
export async function extractPages(
  buffer: Buffer,
  mimeType: string,
): Promise<{ pages: PageText[]; mimeType: string }> {
  if (isPdf(buffer)) return { pages: await extractPdfPages(buffer), mimeType: 'application/pdf' };

  const raw = buffer.toString('utf8');
  if (raw.includes('\u0000')) throw new UnsupportedFileError('Binary files other than PDF are not supported');
  if (mimeType.includes('html') || /^\s*<(!doctype|html)/i.test(raw)) {
    return { pages: [{ page: 1, text: htmlToText(raw) }], mimeType: 'text/html' };
  }
  if (mimeType.startsWith('text/') || mimeType === 'application/octet-stream' || mimeType === '') {
    return { pages: [{ page: 1, text: raw }], mimeType: 'text/plain' };
  }
  throw new UnsupportedFileError(`Unsupported file type: ${mimeType}`);
}

export class UnsupportedFileError extends Error {}
