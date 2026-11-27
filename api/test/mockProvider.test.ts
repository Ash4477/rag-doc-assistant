import { describe, expect, it } from 'vitest';
import { toCitation } from '../src/lib/citations.js';
import { NOT_FOUND_ANSWER } from '../src/lib/prompt.js';
import { cosineSimilarity } from '../src/lib/similarity.js';
import { MockEmbeddingProvider, MockLlmProvider, tokenize } from '../src/providers/mock.js';

describe('MockEmbeddingProvider', () => {
  const provider = new MockEmbeddingProvider(1536);

  it('is deterministic and unit length', async () => {
    const [a, b] = await provider.embed(['Remote work policy', 'Remote work policy']);
    expect(a).toEqual(b);
    expect(a).toHaveLength(1536);
    expect(Math.hypot(...a!)).toBeCloseTo(1);
  });

  it('ranks lexically related text above unrelated text', async () => {
    const [q, related, unrelated] = await provider.embed([
      'How much is the home office stipend?',
      'Each remote employee receives a home office stipend of 750 USD.',
      'Security incidents must be reported within 24 hours.',
    ]);
    expect(cosineSimilarity(q!, related!)).toBeGreaterThan(cosineSimilarity(q!, unrelated!));
  });

  it('stems simple plurals and drops stopwords', () => {
    expect(tokenize('The policies and the laptops')).toEqual(['policy', 'laptop']);
  });
});

describe('MockLlmProvider', () => {
  const llm = new MockLlmProvider();
  const sources = [
    toCitation({
      chunkId: '1', documentId: 'd', title: 'Policy', chunkIndex: 0, pageStart: 2, pageEnd: 2, score: 0.8,
      text: 'Each remote employee receives a home office stipend of 750 USD. Laptops belong to Acme.',
    }),
  ];

  it('extracts the most relevant sentence and cites it', async () => {
    const answer = await llm.answer({ question: 'How big is the home office stipend?', sources, system: '', prompt: '' });
    expect(answer).toBe('Each remote employee receives a home office stipend of 750 USD [Policy p.2].');
  });

  it('refuses when nothing overlaps the question', async () => {
    const answer = await llm.answer({ question: 'What is the parental leave?', sources, system: '', prompt: '' });
    expect(answer).toBe(NOT_FOUND_ANSWER);
  });
});
