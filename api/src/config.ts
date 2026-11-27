import { existsSync } from 'node:fs';
import { z } from 'zod';

/** Loads .env from the api folder or the repo root for local runs; real env vars always win. */
export function loadDotEnv(candidates = ['.env', '../.env']): void {
  const file = candidates.find((f) => existsSync(f));
  if (file) process.loadEnvFile(file);
}

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.string().default('development'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),

  // Storage. VECTOR_STORE=memory runs without Postgres (dev/demo only, data is lost on restart).
  VECTOR_STORE: z.enum(['postgres', 'memory']).default('postgres'),
  DATABASE_URL: z.string().default('postgres://rag:rag@localhost:5432/rag'),
  REDIS_URL: z.string().default(''),

  // Providers. "auto" picks a real provider when its API key is present, otherwise the offline mock.
  EMBEDDING_PROVIDER: z.enum(['auto', 'openai', 'mock']).default('auto'),
  LLM_PROVIDER: z.enum(['auto', 'openai', 'anthropic', 'mock']).default('auto'),
  OPENAI_API_KEY: z.string().default(''),
  OPENAI_BASE_URL: z.string().default('https://api.openai.com/v1'),
  OPENAI_EMBEDDING_MODEL: z.string().default('text-embedding-3-small'),
  OPENAI_CHAT_MODEL: z.string().default('gpt-4o-mini'),
  ANTHROPIC_API_KEY: z.string().default(''),
  ANTHROPIC_MODEL: z.string().default('claude-haiku-5-5'),
  // Must match the vector(N) column in migrations/001_init.sql.
  EMBEDDING_DIM: z.coerce.number().int().positive().default(1536),

  // Retrieval and chunking.
  CHUNK_SIZE: z.coerce.number().int().min(200).default(1000),
  CHUNK_OVERLAP: z.coerce.number().int().min(0).default(200),
  RETRIEVAL_TOP_K: z.coerce.number().int().min(1).max(20).default(5),
  // Optional: defaults to the embedding provider's own threshold (scores are not comparable across models).
  RETRIEVAL_MIN_SCORE: z.coerce.number().min(-1).max(1).optional(),

  // Caching.
  EMBEDDING_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(60 * 60 * 24 * 30),
  ANSWER_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(60 * 60),

  // Ingestion.
  INGEST_SHARED_SECRET: z.string().default(''),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(20),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Treat empty variables (e.g. `RETRIEVAL_MIN_SCORE=` in .env) as unset so defaults apply.
  const defined = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const config = envSchema.parse(defined);
  if (config.CHUNK_OVERLAP >= config.CHUNK_SIZE) {
    throw new Error('CHUNK_OVERLAP must be smaller than CHUNK_SIZE');
  }
  return config;
}
