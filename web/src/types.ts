// Mirrors the API response shapes (api/src/types.ts).
export type DocumentStatus = 'processing' | 'ready' | 'failed';

export interface DocumentRecord {
  id: string;
  title: string;
  filename: string;
  source: string;
  status: DocumentStatus;
  error: string | null;
  pageCount: number;
  chunkCount: number;
  createdAt: string;
}

export interface Citation {
  label: string;
  chunkId: string;
  documentId: string;
  title: string;
  page: number;
  pageEnd: number;
  text: string;
  score: number;
}

export type CacheStatus = 'hit' | 'miss' | 'skipped';

export interface ChatResponse {
  answer: string;
  citations: Citation[];
  grounded: boolean;
  cache: { answer: CacheStatus; questionEmbedding: CacheStatus };
  provider: { embeddings: string; llm: string };
  timingMs: number;
}

export interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  response?: ChatResponse;
  error?: boolean;
}
