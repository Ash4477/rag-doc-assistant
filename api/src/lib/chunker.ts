import type { Chunk, PageText } from '../types.js';

export interface ChunkOptions {
  /** Target maximum chunk length in characters. */
  chunkSize: number;
  /** Characters of trailing context repeated at the start of the next chunk. */
  overlap: number;
}

interface Word {
  text: string;
  page: number;
}

const SENTENCE_END = /[.!?:;]["')\]]?$/;

export function normalizeWhitespace(text: string): string {
  return text
    .replace(/-\n(?=[a-z])/g, '') // re-join words hyphenated across lines
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits page-tagged text into overlapping chunks on word boundaries.
 *
 * - Chunks never cross a page break, so every citation points at exactly one page. (pageStart/pageEnd
 *   are kept in the data model for formats where a chunk may legitimately span pages.)
 * - When possible a chunk ends on a sentence boundary found in the last quarter of the window,
 *   which keeps chunks readable when shown as a citation.
 * - Within a page, the next chunk starts `overlap` characters before the previous end, so a fact
 *   that straddles a chunk boundary is fully contained in at least one chunk.
 */
export function chunkPages(pages: PageText[], { chunkSize, overlap }: ChunkOptions): Chunk[] {
  if (overlap >= chunkSize) throw new Error('overlap must be smaller than chunkSize');

  const words: Word[] = [];
  for (const { page, text } of pages) {
    for (const w of normalizeWhitespace(text).split(' ')) {
      if (w) words.push({ text: w, page });
    }
  }

  const chunks: Chunk[] = [];
  let start = 0;
  while (start < words.length) {
    // Grow the window up to chunkSize characters (a single over-long word still forms a chunk).
    const page = words[start]!.page;
    let end = start;
    let length = 0;
    while (end < words.length && words[end]!.page === page) {
      const add = words[end]!.text.length + (end > start ? 1 : 0);
      if (end > start && length + add > chunkSize) break;
      length += add;
      end++;
    }

    const pageBreak = end < words.length && words[end]!.page !== page;

    // Prefer to stop at a sentence boundary in the last 25% of the window.
    if (end < words.length && !pageBreak) {
      let probeLength = length;
      for (let i = end - 1; i > start; i--) {
        if (probeLength < chunkSize * 0.75) break;
        if (SENTENCE_END.test(words[i]!.text)) {
          end = i + 1;
          break;
        }
        probeLength -= words[i]!.text.length + 1;
      }
    }

    const slice = words.slice(start, end);
    chunks.push({
      index: chunks.length,
      text: slice.map((w) => w.text).join(' '),
      pageStart: slice[0]!.page,
      pageEnd: slice[slice.length - 1]!.page,
    });

    if (end >= words.length) break;
    if (pageBreak) {
      start = end; // a new page starts a fresh chunk; overlap is not carried across pages
      continue;
    }

    // Step back from `end` until roughly `overlap` characters are repeated; always make progress.
    let next = end;
    let carried = 0;
    while (next - 1 > start && carried + words[next - 1]!.text.length + 1 <= overlap) {
      next--;
      carried += words[next]!.text.length + 1;
    }
    start = Math.max(next, start + 1);
  }

  return chunks;
}

/** Rough token estimate (~4 characters per token for English text). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
