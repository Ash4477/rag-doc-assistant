import { describe, expect, it } from 'vitest';
import { chunkPages, normalizeWhitespace } from '../src/lib/chunker.js';

const words = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`).join(' ');

describe('chunkPages', () => {
  it('returns a single chunk for short text', () => {
    const chunks = chunkPages([{ page: 1, text: 'Hello   world.\n\nSecond line.' }], { chunkSize: 200, overlap: 20 });
    expect(chunks).toEqual([{ index: 0, text: 'Hello world. Second line.', pageStart: 1, pageEnd: 1 }]);
  });

  it('returns no chunks for empty pages', () => {
    expect(chunkPages([{ page: 1, text: '   ' }, { page: 2, text: '' }], { chunkSize: 100, overlap: 10 })).toEqual([]);
  });

  it('respects the size limit and repeats roughly `overlap` characters between chunks', () => {
    const text = words('w', 300);
    const chunks = chunkPages([{ page: 1, text }], { chunkSize: 200, overlap: 50 });
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(200);

    for (let i = 1; i < chunks.length; i++) {
      const prevWords = chunks[i - 1]!.text.split(' ');
      const nextWords = chunks[i]!.text.split(' ');
      // The next chunk starts with the tail of the previous one.
      const firstNext = nextWords[0]!;
      const posInPrev = prevWords.lastIndexOf(firstNext);
      expect(posInPrev).toBeGreaterThan(0);
      const overlapText = prevWords.slice(posInPrev).join(' ');
      expect(nextWords.slice(0, prevWords.length - posInPrev).join(' ')).toBe(overlapText);
      expect(overlapText.length).toBeGreaterThanOrEqual(35);
      expect(overlapText.length).toBeLessThanOrEqual(50);
    }
  });

  it('covers every word of the input', () => {
    const text = words('x', 500);
    const chunks = chunkPages([{ page: 1, text }], { chunkSize: 300, overlap: 60 });
    const seen = new Set(chunks.flatMap((c) => c.text.split(' ')));
    for (const w of text.split(' ')) expect(seen.has(w)).toBe(true);
    expect(chunks.map((c) => c.index)).toEqual(chunks.map((_, i) => i));
  });

  it('tracks page numbers and never lets a chunk span a page break', () => {
    const chunks = chunkPages(
      [
        { page: 1, text: words('a', 60) },
        { page: 2, text: words('b', 30) },
        { page: 3, text: words('c', 30) },
      ],
      { chunkSize: 120, overlap: 20 },
    );
    expect(chunks[0]!.pageStart).toBe(1);
    expect(chunks.at(-1)!.pageEnd).toBe(3);
    const prefixForPage: Record<number, string> = { 1: 'a', 2: 'b', 3: 'c' };
    for (const c of chunks) {
      expect(c.pageEnd).toBe(c.pageStart);
      for (const w of c.text.split(' ')) expect(w[0]).toBe(prefixForPage[c.pageStart]);
    }
    // Each page starts a fresh chunk with its own first word (no overlap carried across pages).
    expect(chunks.filter((c) => /^(a0|b0|c0) /.test(c.text)).map((c) => c.pageStart)).toEqual([1, 2, 3]);
    // Overlap still applies inside a page.
    const page1 = chunks.filter((c) => c.pageStart === 1);
    expect(page1.length).toBeGreaterThan(1);
    expect(page1[0]!.text.split(' ')).toContain(page1[1]!.text.split(' ')[0]);
  });

  it('prefers to end chunks on sentence boundaries', () => {
    const sentence = 'The quick brown fox jumps over the lazy dog.';
    const text = Array.from({ length: 20 }, () => sentence).join(' ');
    const chunks = chunkPages([{ page: 1, text }], { chunkSize: 200, overlap: 40 });
    for (const c of chunks.slice(0, -1)) expect(c.text.endsWith('.')).toBe(true);
  });

  it('always makes progress, even with a word longer than the chunk size', () => {
    const chunks = chunkPages([{ page: 1, text: `short ${'x'.repeat(500)} tail` }], { chunkSize: 100, overlap: 30 });
    expect(chunks.map((c) => c.text)).toEqual(['short', 'x'.repeat(500), 'tail']);
  });

  it('rejects overlap >= chunk size', () => {
    expect(() => chunkPages([], { chunkSize: 100, overlap: 100 })).toThrow();
  });
});

describe('normalizeWhitespace', () => {
  it('joins words hyphenated across line breaks', () => {
    expect(normalizeWhitespace('reim-\nbursed  up\tto')).toBe('reimbursed up to');
  });
});
