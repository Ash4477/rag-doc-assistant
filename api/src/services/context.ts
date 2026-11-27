import type { Config } from '../config.js';
import type { EmbeddingProvider, LlmProvider } from '../providers/types.js';
import type { Cache } from '../store/cache.js';
import type { DocumentRepository } from '../store/repository.js';

export type AppSettings = Pick<
  Config,
  | 'CHUNK_SIZE'
  | 'CHUNK_OVERLAP'
  | 'RETRIEVAL_TOP_K'
  | 'RETRIEVAL_MIN_SCORE'
  | 'EMBEDDING_CACHE_TTL_SECONDS'
  | 'ANSWER_CACHE_TTL_SECONDS'
  | 'INGEST_SHARED_SECRET'
  | 'MAX_UPLOAD_MB'
  | 'CORS_ORIGIN'
>;

/** Everything a request handler needs; injected so tests can swap in fakes. */
export interface AppContext {
  repo: DocumentRepository;
  cache: Cache;
  embeddings: EmbeddingProvider;
  llm: LlmProvider;
  settings: AppSettings;
}

export const defaultSettings: AppSettings = {
  CHUNK_SIZE: 1000,
  CHUNK_OVERLAP: 200,
  RETRIEVAL_TOP_K: 5,
  RETRIEVAL_MIN_SCORE: undefined,
  EMBEDDING_CACHE_TTL_SECONDS: 60 * 60 * 24 * 30,
  ANSWER_CACHE_TTL_SECONDS: 60 * 60,
  INGEST_SHARED_SECRET: '',
  MAX_UPLOAD_MB: 20,
  CORS_ORIGIN: 'http://localhost:5173',
};
