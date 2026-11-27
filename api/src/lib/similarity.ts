import type { ScoredChunk } from '../types.js';

export function dot(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) throw new Error(`Vector length mismatch: ${a.length} vs ${b.length}`);
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
  return sum;
}

export function norm(a: readonly number[]): number {
  return Math.sqrt(dot(a, a));
}

/** Cosine similarity in [-1, 1]; 0 when either vector is all zeros. */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  const denominator = norm(a) * norm(b);
  return denominator === 0 ? 0 : dot(a, b) / denominator;
}

export function normalize(a: readonly number[]): number[] {
  const n = norm(a);
  return n === 0 ? [...a] : a.map((x) => x / n);
}

export interface RankOptions {
  topK: number;
  /** Chunks below this similarity are treated as irrelevant and never reach the prompt. */
  minScore: number;
  /** Optional cap so one long document cannot crowd out every other source. */
  maxPerDocument?: number;
}

/**
 * Final ranking over vector-search candidates: threshold, deterministic sort, per-document cap,
 * and removal of adjacent chunks from the same page whose text largely overlaps (chunk overlap
 * otherwise makes the model see the same sentence twice).
 */
export function rankChunks(candidates: ScoredChunk[], options: RankOptions): ScoredChunk[] {
  const sorted = candidates
    .filter((c) => Number.isFinite(c.score) && c.score >= options.minScore)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.documentId.localeCompare(b.documentId) ||
        a.chunkIndex - b.chunkIndex,
    );

  const picked: ScoredChunk[] = [];
  const perDocument = new Map<string, number>();
  for (const candidate of sorted) {
    if (picked.length >= options.topK) break;
    const count = perDocument.get(candidate.documentId) ?? 0;
    if (options.maxPerDocument !== undefined && count >= options.maxPerDocument) continue;
    const duplicate = picked.some(
      (p) =>
        p.documentId === candidate.documentId &&
        Math.abs(p.chunkIndex - candidate.chunkIndex) === 1 &&
        textOverlapRatio(p.text, candidate.text) > 0.6,
    );
    if (duplicate) continue;
    picked.push(candidate);
    perDocument.set(candidate.documentId, count + 1);
  }
  return picked;
}

/** Share of the shorter text's words that also appear in the other text. */
export function textOverlapRatio(a: string, b: string): number {
  const wa = new Set(a.toLowerCase().split(/\s+/).filter(Boolean));
  const wb = new Set(b.toLowerCase().split(/\s+/).filter(Boolean));
  const [small, large] = wa.size <= wb.size ? [wa, wb] : [wb, wa];
  if (small.size === 0) return 0;
  let shared = 0;
  for (const w of small) if (large.has(w)) shared++;
  return shared / small.size;
}
