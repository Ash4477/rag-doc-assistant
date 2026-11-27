import type { Citation } from './types';

export type AnswerSegment =
  | { kind: 'text'; text: string }
  | { kind: 'citation'; label: string; citation: Citation; number: number };

const MARKER = /\[([^[\]]+?) p\.(\d+)(?:-(\d+))?\]/g;

function findCitation(citations: Citation[], label: string, title: string, page: number): Citation | undefined {
  return (
    citations.find((c) => c.label === label) ??
    citations.find((c) => c.title.toLowerCase() === title.toLowerCase() && page >= c.page && page <= c.pageEnd)
  );
}

/**
 * Splits an answer into plain text and citation chips (rendered as components, never as HTML).
 * Markers that do not resolve to a returned citation stay as plain text.
 */
export function splitAnswer(answer: string, citations: Citation[]): AnswerSegment[] {
  const segments: AnswerSegment[] = [];
  let last = 0;
  for (const match of answer.matchAll(MARKER)) {
    const [label, title, page] = match;
    const citation = findCitation(citations, label, title!, Number(page));
    if (!citation) continue;
    const start = match.index ?? 0;
    if (start > last) segments.push({ kind: 'text', text: answer.slice(last, start) });
    segments.push({ kind: 'citation', label, citation, number: citations.indexOf(citation) + 1 });
    last = start + label.length;
  }
  if (last < answer.length) segments.push({ kind: 'text', text: answer.slice(last) });
  return segments;
}
