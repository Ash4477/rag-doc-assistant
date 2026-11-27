import { createApp } from './app.js';
import { loadConfig, loadDotEnv } from './config.js';
import { createEmbeddingProvider, createLlmProvider } from './providers/index.js';
import { createCache } from './store/cache.js';
import { MemoryRepository } from './store/memoryRepository.js';
import { PgRepository } from './store/pgRepository.js';
import { createPool, migratePool } from './store/postgres.js';
import type { DocumentRepository } from './store/repository.js';

loadDotEnv();
const config = loadConfig();
const embeddings = createEmbeddingProvider(config);
const llm = createLlmProvider(config);
const cache = createCache(config.REDIS_URL);

let repo: DocumentRepository;
let closeDb = async () => {};
if (config.VECTOR_STORE === 'memory') {
  console.warn('[startup] VECTOR_STORE=memory: documents are kept in memory and lost on restart');
  repo = new MemoryRepository();
} else {
  const pool = createPool(config.DATABASE_URL);
  const applied = await migratePool(pool);
  if (applied.length) console.log(`[startup] applied migrations: ${applied.join(', ')}`);
  repo = new PgRepository(pool);
  closeDb = () => pool.end();
}

if (!config.INGEST_SHARED_SECRET) {
  console.warn('[startup] INGEST_SHARED_SECRET is empty: POST /api/ingest/url is disabled');
}

const app = createApp({ repo, cache, embeddings, llm, settings: config });
const server = app.listen(config.PORT, () => {
  console.log(
    `[startup] API on :${config.PORT} | store=${config.VECTOR_STORE} cache=${cache.kind} ` +
      `embeddings=${embeddings.model} llm=${llm.model}`,
  );
});

async function shutdown(signal: string) {
  console.log(`[shutdown] ${signal}`);
  server.close();
  await Promise.allSettled([cache.close(), closeDb()]);
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
