export type DocumentStatus = 'processing' | 'ready' | 'failed';

export interface DocumentRecord {
  id: string;
  title: string;
  filename: string;
  source: string;
  mimeType: string;
  contentHash: string;
  status: DocumentStatus;
  error: string | null;
  pageCount: number;
  chunkCount: number;
  embeddingModel: string;
  createdAt: string;
  updatedAt: string;
}

export interface PageText {
  page: number;
  text: string;
}

export interface Chunk {
  index: number;
  text: string;
  pageStart: number;
  pageEnd: number;
}

export interface EmbeddedChunk extends Chunk {
  contentHash: string;
  embedding: number[];
}

/** A chunk returned by vector search, joined with its document title. */
export interface ScoredChunk {
  chunkId: string;
  documentId: string;
  title: string;
  chunkIndex: number;
  pageStart: number;
  pageEnd: number;
  text: string;
  score: number;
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
