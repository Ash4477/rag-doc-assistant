import type { Citation, ScoredChunk } from '../types.js';

/** Titles are embedded inside [..] markers, so strip characters that would break parsing. */
export function cleanTitle(title: string): string {
  const cleaned = title
    .replace(/\.pdf$/i, '')
    .replace(/[[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Untitled';
}

export function formatPageRef(pageStart: number, pageEnd: number): string {
  return pageEnd > pageStart ? `p.${pageStart}-${pageEnd}` : `p.${pageStart}`;
}

/** Inline citation label, e.g. "[Remote Work Policy p.3]". */
export function citationLabel(title: string, pageStart: number, pageEnd = pageStart): string {
  return `[${cleanTitle(title)} ${formatPageRef(pageStart, pageEnd)}]`;
}

export function toCitation(chunk: ScoredChunk): Citation {
  return {
    label: citationLabel(chunk.title, chunk.pageStart, chunk.pageEnd),
    chunkId: chunk.chunkId,
    documentId: chunk.documentId,
    title: cleanTitle(chunk.title),
    page: chunk.pageStart,
    pageEnd: chunk.pageEnd,
    text: chunk.text,
    score: Number(chunk.score.toFixed(4)),
  };
}

const MARKER = /\[([^[\]]+?) p\.(\d+)(?:-(\d+))?\]/g;

function key(title: string, page: number): string {
  return `${cleanTitle(title).toLowerCase()}#${page}`;
}

/**
 * Maps the [Title p.N] markers in an answer back to the retrieved sources, in order of first
 * appearance. Markers that do not match a retrieved source (an invented citation) are reported
 * separately so the caller can strip or flag them.
 */
export function extractCitations(
  answer: string,
  sources: Citation[],
): { cited: Citation[]; unknownMarkers: string[] } {
  const byKey = new Map<string, Citation>();
  for (const s of sources) {
    for (let p = s.page; p <= s.pageEnd; p++) {
      const k = key(s.title, p);
      const existing = byKey.get(k);
      if (!existing || s.score > existing.score) byKey.set(k, s);
    }
  }

  const cited: Citation[] = [];
  const unknownMarkers: string[] = [];
  for (const match of answer.matchAll(MARKER)) {
    const [marker, title, page] = match;
    const source = byKey.get(key(title!, Number(page)));
    if (!source) {
      if (!unknownMarkers.includes(marker)) unknownMarkers.push(marker);
    } else if (!cited.includes(source)) {
      cited.push(source);
    }
  }
  return { cited, unknownMarkers };
}

/** Removes citation markers that do not correspond to any retrieved chunk. */
export function stripUnknownMarkers(answer: string, unknownMarkers: string[]): string {
  let result = answer;
  for (const marker of unknownMarkers) result = result.split(marker).join('');
  return result.replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,;])/g, '$1').trim();
}
