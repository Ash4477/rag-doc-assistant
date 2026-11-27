import { NOT_FOUND_ANSWER } from '../lib/prompt.js';
import type { AnswerRequest, EmbeddingProvider, LlmProvider } from './types.js';

const STOPWORDS = new Set(
  `a an and are as at be but by can do does for from has have how i if in into is it its may
  me my no not of on or our should so than that the their them then there these they this to
  was we were what when where which who why will with you your about after before many much
  any all also each per up out over under more most other some such only own same too very`.split(/\s+/),
);

/** Lowercase, drop stopwords and apply a tiny suffix stemmer so "policies"/"policy" match. */
export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9$%]+/g) ?? [])
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    .map(stem);
}

function stem(word: string): string {
  if (/^\d/.test(word)) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) return word.slice(0, -1);
  return word;
}

/** 32-bit FNV-1a hash. */
function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Deterministic offline embeddings: a signed, hashed bag of words (the "hashing trick") with
 * sublinear term frequency, L2-normalised. Not semantic, but lexical overlap is enough to make
 * retrieval meaningful in demos and tests without any API key.
 */
export class MockEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'mock';
  readonly model: string;
  // Sparse lexical vectors give low absolute cosine scores; one shared keyword in a 1000-char chunk is ~0.1.
  readonly minRelevanceScore = 0.05;

  constructor(readonly dimensions = 1536) {
    this.model = `mock-hashed-bow-${dimensions}`;
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => this.embedOne(t));
  }

  embedOne(text: string): number[] {
    const counts = new Map<string, number>();
    for (const token of tokenize(text)) counts.set(token, (counts.get(token) ?? 0) + 1);

    const vector = new Array<number>(this.dimensions).fill(0);
    for (const [token, count] of counts) {
      const h = fnv1a(token);
      const sign = h & 1 ? 1 : -1;
      vector[(h >>> 1) % this.dimensions]! += sign * (1 + Math.log(count));
    }
    const length = Math.sqrt(vector.reduce((s, x) => s + x * x, 0));
    return length === 0 ? vector : vector.map((x) => x / length);
  }
}

/**
 * Offline "LLM": extractive answering. Picks the sentences from the retrieved sources with the
 * highest keyword overlap with the question and cites each one, so the full citation pipeline
 * (markers -> citation chips) works end to end without a model.
 */
export class MockLlmProvider implements LlmProvider {
  readonly name = 'mock';
  readonly model = 'mock-extractive';

  constructor(private readonly maxSentences = 3) {}

  async answer({ question, sources }: AnswerRequest): Promise<string> {
    const questionTerms = new Set(tokenize(question));
    if (questionTerms.size === 0) return NOT_FOUND_ANSWER;

    const candidates: { sentence: string; label: string; score: number; order: number }[] = [];
    sources.forEach((source, sourceIndex) => {
      const sentences = source.text.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [];
      sentences.forEach((raw, sentenceIndex) => {
        const sentence = raw.trim();
        const terms = new Set(tokenize(sentence));
        let overlap = 0;
        for (const t of questionTerms) if (terms.has(t)) overlap++;
        if (overlap === 0 || sentence.length < 20) return;
        // Overlap ratio, lightly boosted by retrieval score.
        const score = overlap / questionTerms.size + 0.1 * source.score;
        candidates.push({ sentence, label: source.label, score, order: sourceIndex * 1000 + sentenceIndex });
      });
    });

    if (candidates.length === 0) return NOT_FOUND_ANSWER;

    const best = candidates.sort((a, b) => b.score - a.score || a.order - b.order);
    const chosen: typeof candidates = [];
    for (const c of best) {
      if (chosen.length >= this.maxSentences) break;
      if (chosen.some((x) => x.sentence === c.sentence)) continue; // overlapping chunks repeat text
      if (chosen.length > 0 && c.score < chosen[0]!.score * 0.5) break;
      chosen.push(c);
    }

    return chosen
      .map(({ sentence, label }) => `${sentence.replace(/[.!?]+$/, '')} ${label}.`)
      .join(' ');
  }
}
