import { embeddingCacheKey } from '../lib/cacheKeys.js';
import type { EmbeddingProvider } from '../providers/types.js';
import type { Cache } from '../store/cache.js';

export interface CachedEmbeddings {
  vectors: number[][];
  hits: number;
  misses: number;
}

/**
 * Embeds texts, reading/writing a content-hash keyed cache. Only cache misses are sent to the
 * provider (in one batch), which matters when re-ingesting a revised document or repeating questions.
 */
export async function embedWithCache(
  texts: string[],
  provider: EmbeddingProvider,
  cache: Cache,
  ttlSeconds: number,
): Promise<CachedEmbeddings> {
  const keys = texts.map((t) => embeddingCacheKey(provider.model, t));
  const vectors: (number[] | null)[] = await Promise.all(
    keys.map(async (k) => {
      const cached = await cache.get(k);
      return cached ? (JSON.parse(cached) as number[]) : null;
    }),
  );

  const missing = vectors.flatMap((v, i) => (v ? [] : [i]));
  if (missing.length > 0) {
    const fresh = await provider.embed(missing.map((i) => texts[i]!));
    if (fresh.length !== missing.length) throw new Error('Embedding provider returned the wrong number of vectors');
    await Promise.all(
      missing.map(async (textIndex, j) => {
        const vector = fresh[j]!;
        if (vector.length !== provider.dimensions) {
          throw new Error(`Expected ${provider.dimensions}-dim embedding, got ${vector.length}`);
        }
        vectors[textIndex] = vector;
        await cache.set(keys[textIndex]!, JSON.stringify(vector), ttlSeconds);
      }),
    );
  }

  return { vectors: vectors as number[][], hits: texts.length - missing.length, misses: missing.length };
}
