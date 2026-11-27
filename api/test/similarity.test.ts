import { describe, expect, it } from 'vitest';
import { cosineSimilarity, normalize, rankChunks, textOverlapRatio } from '../src/lib/similarity.js';
import type { ScoredChunk } from '../src/types.js';

function chunk(partial: Partial<ScoredChunk> & { score: number }): ScoredChunk {
  return {
    chunkId: `${partial.documentId ?? 'd1'}-${partial.chunkIndex ?? 0}`,
    documentId: 'd1',
    title: 'Doc',
    chunkIndex: 0,
    pageStart: 1,
    pageEnd: 1,
    text: `text ${Math.random()}`,
    ...partial,
  };
}

describe('cosineSimilarity', () => {
  it('is 1 for identical direction, 0 for orthogonal, -1 for opposite', () => {
    expect(cosineSimilarity([1, 2, 3], [2, 4, 6])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1, 1], [-1, -1])).toBeCloseTo(-1);
  });

  it('returns 0 for zero vectors instead of NaN', () => {
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  });

  it('throws on dimension mismatch', () => {
    expect(() => cosineSimilarity([1], [1, 2])).toThrow(/mismatch/);
  });

  it('normalize produces unit vectors', () => {
    const v = normalize([3, 4]);
    expect(v).toEqual([0.6, 0.8]);
    expect(normalize([0, 0])).toEqual([0, 0]);
  });
});

describe('rankChunks', () => {
  it('sorts by score, applies the threshold and topK', () => {
    const ranked = rankChunks(
      [
        chunk({ chunkIndex: 0, score: 0.3 }),
        chunk({ chunkIndex: 5, score: 0.9 }),
        chunk({ chunkIndex: 9, score: 0.1 }),
        chunk({ chunkIndex: 12, score: 0.6 }),
      ],
      { topK: 2, minScore: 0.2 },
    );
    expect(ranked.map((c) => c.score)).toEqual([0.9, 0.6]);
  });

  it('is deterministic on ties', () => {
    const input = [
      chunk({ documentId: 'b', chunkIndex: 3, score: 0.5 }),
      chunk({ documentId: 'a', chunkIndex: 7, score: 0.5 }),
      chunk({ documentId: 'a', chunkIndex: 2, score: 0.5 }),
    ];
    const ranked = rankChunks(input, { topK: 3, minScore: 0 });
    expect(ranked.map((c) => `${c.documentId}${c.chunkIndex}`)).toEqual(['a2', 'a7', 'b3']);
  });

  it('caps results per document so one document cannot crowd out others', () => {
    const ranked = rankChunks(
      [
        chunk({ documentId: 'big', chunkIndex: 1, score: 0.95 }),
        chunk({ documentId: 'big', chunkIndex: 10, score: 0.94 }),
        chunk({ documentId: 'big', chunkIndex: 20, score: 0.93 }),
        chunk({ documentId: 'small', chunkIndex: 0, score: 0.5 }),
      ],
      { topK: 3, minScore: 0, maxPerDocument: 2 },
    );
    expect(ranked.map((c) => c.documentId)).toEqual(['big', 'big', 'small']);
  });

  it('drops an adjacent chunk whose text mostly overlaps an already picked one', () => {
    const shared = 'employees may work remotely up to three days per week after probation';
    const ranked = rankChunks(
      [
        chunk({ chunkIndex: 4, score: 0.9, text: `${shared} intro` }),
        chunk({ chunkIndex: 5, score: 0.85, text: `${shared} outro` }),
        chunk({ chunkIndex: 9, score: 0.5, text: 'completely different content about laptops' }),
      ],
      { topK: 3, minScore: 0 },
    );
    expect(ranked.map((c) => c.chunkIndex)).toEqual([4, 9]);
  });

  it('ignores NaN scores', () => {
    expect(rankChunks([chunk({ score: Number.NaN })], { topK: 5, minScore: -1 })).toEqual([]);
  });
});

describe('textOverlapRatio', () => {
  it('measures shared vocabulary relative to the shorter text', () => {
    expect(textOverlapRatio('a b c d', 'a b')).toBe(1);
    expect(textOverlapRatio('a b', 'c d')).toBe(0);
    expect(textOverlapRatio('', 'a')).toBe(0);
  });
});
