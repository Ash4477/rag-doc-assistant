import type { Citation } from '../types.js';

export interface EmbeddingProvider {
  readonly name: string;
  /** Stored alongside each document so vectors from different models are never compared. */
  readonly model: string;
  readonly dimensions: number;
  /** Cosine similarity below which a chunk is considered irrelevant for this model. */
  readonly minRelevanceScore: number;
  embed(texts: string[]): Promise<number[][]>;
}

export interface AnswerRequest {
  question: string;
  sources: Citation[];
  system: string;
  prompt: string;
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  answer(request: AnswerRequest): Promise<string>;
}
