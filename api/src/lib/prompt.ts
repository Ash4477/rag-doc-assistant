import type { Citation } from '../types.js';

export const NOT_FOUND_ANSWER =
  "I couldn't find information about that in the selected documents.";

export const SYSTEM_PROMPT = `You are a document Q&A assistant. Answer ONLY from the numbered sources provided.
Rules:
- Every factual sentence must end with the citation label of the source it came from, copied exactly, e.g. [Employee Handbook p.3].
- Use only labels that appear in the sources. Never invent page numbers or titles.
- If the sources do not contain the answer, reply exactly: "${NOT_FOUND_ANSWER}"
- Be concise. Do not use prior knowledge, even if you are confident.`;

/** Builds the user turn: sources (with their labels) first, then the question. */
export function buildUserPrompt(question: string, sources: Citation[]): string {
  const blocks = sources.map(
    (s, i) => `Source ${i + 1} — label: ${s.label}\n"""\n${s.text}\n"""`,
  );
  return `Sources:\n\n${blocks.join('\n\n')}\n\nQuestion: ${question.trim()}\n\nAnswer with inline citation labels:`;
}
