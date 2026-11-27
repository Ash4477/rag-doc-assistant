import { describe, expect, it, vi } from 'vitest';
import { answerCacheKey, embeddingCacheKey, normalizeQuestion } from '../src/lib/cacheKeys.js';
import { MockEmbeddingProvider } from '../src/providers/mock.js';
import { embedWithCache } from '../src/services/embeddings.js';
import { MemoryCache } from '../src/store/cache.js';

const base = { question: 'How many remote days?', documentIds: ['b', 'a'], llmModel: 'm', embeddingModel: 'e' };

describe('cache keys', () => {
  it('normalizes case, whitespace and trailing punctuation of questions', () => {
    expect(normalizeQuestion('  How many   REMOTE days??  ')).toBe('how many remote days');
    expect(answerCacheKey(base)).toBe(answerCacheKey({ ...base, question: 'how many remote days' }));
  });

  it('is independent of document id order and duplicates', () => {
    expect(answerCacheKey(base)).toBe(answerCacheKey({ ...base, documentIds: ['a', 'b', 'a'] }));
  });

  it('changes when the document set, question or models change', () => {
    const key = answerCacheKey(base);
    expect(answerCacheKey({ ...base, documentIds: ['a'] })).not.toBe(key);
    expect(answerCacheKey({ ...base, documentIds: ['a', 'b', 'c'] })).not.toBe(key);
    expect(answerCacheKey({ ...base, question: 'How many office days?' })).not.toBe(key);
    expect(answerCacheKey({ ...base, llmModel: 'other' })).not.toBe(key);
    expect(answerCacheKey({ ...base, embeddingModel: 'other' })).not.toBe(key);
  });

  it('namespaces keys and never embeds raw text', () => {
    const key = embeddingCacheKey('text-embedding-3-small', 'secret contract text');
    expect(key).toMatch(/^emb:v1:text-embedding-3-small:[0-9a-f]{64}$/);
    expect(answerCacheKey(base)).toMatch(/^ans:v1:m:e:[0-9a-f]{64}:[0-9a-f]{64}$/);
  });
});

describe('MemoryCache', () => {
  it('expires entries after their TTL', async () => {
    let now = 1_000;
    const cache = new MemoryCache(() => now);
    await cache.set('k', 'v', 10);
    expect(await cache.get('k')).toBe('v');
    now += 10_001;
    expect(await cache.get('k')).toBeNull();
  });
});

describe('embedWithCache', () => {
  it('only sends cache misses to the provider', async () => {
    const provider = new MockEmbeddingProvider(64);
    const spy = vi.spyOn(provider, 'embed');
    const cache = new MemoryCache();

    const first = await embedWithCache(['alpha', 'beta'], provider, cache, 60);
    expect(first).toMatchObject({ hits: 0, misses: 2 });

    const second = await embedWithCache(['beta', 'gamma', 'alpha'], provider, cache, 60);
    expect(second).toMatchObject({ hits: 2, misses: 1 });
    expect(spy).toHaveBeenLastCalledWith(['gamma']);
    expect(second.vectors[0]).toEqual(first.vectors[1]);
    expect(second.vectors[2]).toEqual(first.vectors[0]);
  });
});
