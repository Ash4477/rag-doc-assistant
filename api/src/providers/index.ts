import type { Config } from '../config.js';
import { AnthropicLlmProvider } from './anthropic.js';
import { MockEmbeddingProvider, MockLlmProvider } from './mock.js';
import { OpenAiEmbeddingProvider, OpenAiLlmProvider } from './openai.js';
import type { EmbeddingProvider, LlmProvider } from './types.js';

export type { EmbeddingProvider, LlmProvider } from './types.js';

function requireKey(key: string, name: string): string {
  if (!key) throw new Error(`${name} is required for the selected provider`);
  return key;
}

export function createEmbeddingProvider(config: Config): EmbeddingProvider {
  const choice =
    config.EMBEDDING_PROVIDER === 'auto' ? (config.OPENAI_API_KEY ? 'openai' : 'mock') : config.EMBEDDING_PROVIDER;
  if (choice === 'openai') {
    return new OpenAiEmbeddingProvider(
      { apiKey: requireKey(config.OPENAI_API_KEY, 'OPENAI_API_KEY'), baseUrl: config.OPENAI_BASE_URL },
      config.OPENAI_EMBEDDING_MODEL,
      config.EMBEDDING_DIM,
    );
  }
  return new MockEmbeddingProvider(config.EMBEDDING_DIM);
}

export function createLlmProvider(config: Config): LlmProvider {
  let choice = config.LLM_PROVIDER;
  if (choice === 'auto') {
    choice = config.ANTHROPIC_API_KEY ? 'anthropic' : config.OPENAI_API_KEY ? 'openai' : 'mock';
  }
  switch (choice) {
    case 'anthropic':
      return new AnthropicLlmProvider(requireKey(config.ANTHROPIC_API_KEY, 'ANTHROPIC_API_KEY'), config.ANTHROPIC_MODEL);
    case 'openai':
      return new OpenAiLlmProvider(
        { apiKey: requireKey(config.OPENAI_API_KEY, 'OPENAI_API_KEY'), baseUrl: config.OPENAI_BASE_URL },
        config.OPENAI_CHAT_MODEL,
      );
    default:
      return new MockLlmProvider();
  }
}
