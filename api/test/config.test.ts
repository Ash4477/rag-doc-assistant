import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createEmbeddingProvider, createLlmProvider } from '../src/providers/index.js';

describe('config and provider selection', () => {
  it('treats empty variables as unset and falls back to offline mock providers', () => {
    const config = loadConfig({ RETRIEVAL_MIN_SCORE: '', OPENAI_API_KEY: '', CHUNK_SIZE: '800' });
    expect(config.RETRIEVAL_MIN_SCORE).toBeUndefined();
    expect(config.CHUNK_SIZE).toBe(800);
    expect(createEmbeddingProvider(config).name).toBe('mock');
    expect(createLlmProvider(config).name).toBe('mock');
  });

  it('auto-selects real providers when keys are present (Anthropic preferred for chat)', () => {
    const config = loadConfig({ OPENAI_API_KEY: 'sk-test', ANTHROPIC_API_KEY: 'ak-test' });
    expect(createEmbeddingProvider(config)).toMatchObject({ name: 'openai', model: 'text-embedding-3-small', dimensions: 1536 });
    expect(createLlmProvider(config).name).toBe('anthropic');
    expect(createLlmProvider({ ...config, LLM_PROVIDER: 'openai' }).name).toBe('openai');
  });

  it('fails fast on an explicit provider without a key, and on invalid chunking', () => {
    expect(() => createLlmProvider(loadConfig({ LLM_PROVIDER: 'anthropic' }))).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => loadConfig({ CHUNK_SIZE: '500', CHUNK_OVERLAP: '500' })).toThrow(/CHUNK_OVERLAP/);
  });
});
