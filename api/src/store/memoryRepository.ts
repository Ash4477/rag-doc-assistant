import { randomUUID } from 'node:crypto';
import { cosineSimilarity } from '../lib/similarity.js';
import type { DocumentRecord, DocumentStatus, EmbeddedChunk, ScoredChunk } from '../types.js';
import type { DocumentRepository, NewDocument, SearchParams } from './repository.js';

interface StoredChunk extends EmbeddedChunk {
  id: string;
  documentId: string;
}

/**
 * In-memory implementation with brute-force cosine search. Used by tests and by
 * VECTOR_STORE=memory for running the app without Postgres. Same contract as PgRepository.
 */
export class MemoryRepository implements DocumentRepository {
  private readonly documents = new Map<string, DocumentRecord>();
  private readonly chunks: StoredChunk[] = [];
  private nextChunkId = 1;

  async createDocument(doc: NewDocument): Promise<DocumentRecord> {
    const now = new Date().toISOString();
    const record: DocumentRecord = {
      id: randomUUID(),
      ...doc,
      status: 'processing',
      error: null,
      pageCount: 0,
      chunkCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.documents.set(record.id, record);
    return { ...record };
  }

  async findByContentHash(contentHash: string, embeddingModel: string): Promise<DocumentRecord | null> {
    for (const d of this.documents.values()) {
      if (d.contentHash === contentHash && d.embeddingModel === embeddingModel) return this.withCount(d);
    }
    return null;
  }

  async getDocument(id: string): Promise<DocumentRecord | null> {
    const d = this.documents.get(id);
    return d ? this.withCount(d) : null;
  }

  async listDocuments(): Promise<DocumentRecord[]> {
    return [...this.documents.values()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((d) => this.withCount(d));
  }

  async updateStatus(
    id: string,
    status: DocumentStatus,
    extra: { error?: string | null; pageCount?: number } = {},
  ): Promise<void> {
    const d = this.documents.get(id);
    if (!d) return;
    d.status = status;
    d.error = extra.error ?? null;
    if (extra.pageCount !== undefined) d.pageCount = extra.pageCount;
    d.updatedAt = new Date().toISOString();
  }

  async insertChunks(documentId: string, chunks: EmbeddedChunk[]): Promise<void> {
    for (const chunk of chunks) {
      this.chunks.push({ ...chunk, id: String(this.nextChunkId++), documentId });
    }
  }

  async deleteDocument(id: string): Promise<boolean> {
    if (!this.documents.delete(id)) return false;
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      if (this.chunks[i]!.documentId === id) this.chunks.splice(i, 1);
    }
    return true;
  }

  async readyDocumentIds(embeddingModel: string, filter?: string[]): Promise<string[]> {
    return [...this.documents.values()]
      .filter((d) => d.status === 'ready' && d.embeddingModel === embeddingModel)
      .filter((d) => !filter || filter.includes(d.id))
      .map((d) => d.id)
      .sort();
  }

  async searchChunks({ embedding, embeddingModel, documentIds, limit }: SearchParams): Promise<ScoredChunk[]> {
    const results: ScoredChunk[] = [];
    for (const c of this.chunks) {
      const doc = this.documents.get(c.documentId);
      if (!doc || doc.status !== 'ready' || doc.embeddingModel !== embeddingModel) continue;
      if (documentIds && !documentIds.includes(c.documentId)) continue;
      results.push({
        chunkId: c.id,
        documentId: c.documentId,
        title: doc.title,
        chunkIndex: c.index,
        pageStart: c.pageStart,
        pageEnd: c.pageEnd,
        text: c.text,
        score: cosineSimilarity(embedding, c.embedding),
      });
    }
    return results.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  async ping(): Promise<boolean> {
    return true;
  }

  private withCount(d: DocumentRecord): DocumentRecord {
    return { ...d, chunkCount: this.chunks.filter((c) => c.documentId === d.id).length };
  }
}
