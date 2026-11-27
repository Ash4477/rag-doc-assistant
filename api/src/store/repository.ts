import type { DocumentRecord, DocumentStatus, EmbeddedChunk, ScoredChunk } from '../types.js';

export interface NewDocument {
  title: string;
  filename: string;
  source: string;
  mimeType: string;
  contentHash: string;
  embeddingModel: string;
}

export interface SearchParams {
  embedding: number[];
  embeddingModel: string;
  /** Restrict to these documents; undefined means every ready document. */
  documentIds?: string[];
  limit: number;
}

/** Persistence boundary. PgRepository is the real implementation; MemoryRepository backs tests and demo mode. */
export interface DocumentRepository {
  createDocument(doc: NewDocument): Promise<DocumentRecord>;
  findByContentHash(contentHash: string, embeddingModel: string): Promise<DocumentRecord | null>;
  getDocument(id: string): Promise<DocumentRecord | null>;
  listDocuments(): Promise<DocumentRecord[]>;
  updateStatus(
    id: string,
    status: DocumentStatus,
    extra?: { error?: string | null; pageCount?: number },
  ): Promise<void>;
  insertChunks(documentId: string, chunks: EmbeddedChunk[]): Promise<void>;
  deleteDocument(id: string): Promise<boolean>;
  /** Ids of ready documents for the given model, optionally intersected with `filter`. */
  readyDocumentIds(embeddingModel: string, filter?: string[]): Promise<string[]>;
  searchChunks(params: SearchParams): Promise<ScoredChunk[]>;
  ping(): Promise<boolean>;
}
