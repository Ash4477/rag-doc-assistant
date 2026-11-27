import { MockEmbeddingProvider, MockLlmProvider } from '../src/providers/mock.js';
import type { LlmProvider } from '../src/providers/types.js';
import { type AppContext, defaultSettings } from '../src/services/context.js';
import { MemoryCache } from '../src/store/cache.js';
import { MemoryRepository } from '../src/store/memoryRepository.js';
import type { DocumentRepository } from '../src/store/repository.js';

export const TEST_SECRET = 'test-secret';

export function makeContext(overrides: Partial<AppContext> = {}): AppContext {
  return {
    repo: new MemoryRepository(),
    cache: new MemoryCache(),
    embeddings: new MockEmbeddingProvider(256),
    llm: new MockLlmProvider(),
    settings: { ...defaultSettings, CHUNK_SIZE: 400, CHUNK_OVERLAP: 80, INGEST_SHARED_SECRET: TEST_SECRET },
    ...overrides,
  };
}

export type { DocumentRepository, LlmProvider };
