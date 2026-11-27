import { createHash } from 'node:crypto';

export function sha256(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex');
}

/** Case/whitespace/trailing-punctuation insensitive form, so trivially different phrasings share a cache entry. */
export function normalizeQuestion(question: string): string {
  return question
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[?!.\s]+$/, '')
    .trim();
}

/** Embeddings are a pure function of (model, text), so they can be cached for a long time. */
export function embeddingCacheKey(model: string, text: string): string {
  return `emb:v1:${model}:${sha256(text)}`;
}

/**
 * Answer cache key = question hash + the exact set of documents that were in scope + the models.
 * Because the doc set is part of the key, uploading or deleting a document naturally invalidates
 * cached answers for "all documents" without any explicit purge.
 */
export function answerCacheKey(params: {
  question: string;
  documentIds: string[];
  llmModel: string;
  embeddingModel: string;
}): string {
  const docSet = sha256([...new Set(params.documentIds)].sort().join(','));
  const question = sha256(normalizeQuestion(params.question));
  return `ans:v1:${params.llmModel}:${params.embeddingModel}:${question}:${docSet}`;
}
