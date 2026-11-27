import type { DocumentRecord, DocumentStatus, EmbeddedChunk, ScoredChunk } from '../types.js';
import type { DocumentRepository, NewDocument, SearchParams } from './repository.js';

/** The subset of pg.Pool used here (also satisfied by PGlite in integration tests). */
export interface Queryable {
  query<R = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

interface DocumentRow {
  id: string;
  title: string;
  filename: string;
  source: string;
  mime_type: string;
  content_hash: string;
  status: DocumentStatus;
  error: string | null;
  page_count: number;
  chunk_count: number | string;
  embedding_model: string;
  created_at: Date | string;
  updated_at: Date | string;
}

const DOCUMENT_COLUMNS = `
  d.id, d.title, d.filename, d.source, d.mime_type, d.content_hash, d.status, d.error,
  d.page_count, d.embedding_model, d.created_at, d.updated_at,
  (SELECT count(*) FROM chunks c WHERE c.document_id = d.id)::int AS chunk_count`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapDocument(row: DocumentRow): DocumentRecord {
  return {
    id: row.id,
    title: row.title,
    filename: row.filename,
    source: row.source,
    mimeType: row.mime_type,
    contentHash: row.content_hash,
    status: row.status,
    error: row.error,
    pageCount: row.page_count,
    chunkCount: Number(row.chunk_count),
    embeddingModel: row.embedding_model,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

/** pgvector accepts the text form '[0.1,0.2,...]'. */
export function toVectorLiteral(embedding: number[]): string {
  return `[${embedding.join(',')}]`;
}

export class PgRepository implements DocumentRepository {
  constructor(private readonly db: Queryable) {}

  async createDocument(doc: NewDocument): Promise<DocumentRecord> {
    const { rows } = await this.db.query<{ id: string }>(
      `INSERT INTO documents (title, filename, source, mime_type, content_hash, embedding_model, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'processing') RETURNING id`,
      [doc.title, doc.filename, doc.source, doc.mimeType, doc.contentHash, doc.embeddingModel],
    );
    return (await this.getDocument(rows[0]!.id))!;
  }

  async findByContentHash(contentHash: string, embeddingModel: string): Promise<DocumentRecord | null> {
    const { rows } = await this.db.query<DocumentRow>(
      `SELECT ${DOCUMENT_COLUMNS} FROM documents d WHERE d.content_hash = $1 AND d.embedding_model = $2`,
      [contentHash, embeddingModel],
    );
    return rows[0] ? mapDocument(rows[0]) : null;
  }

  async getDocument(id: string): Promise<DocumentRecord | null> {
    if (!UUID.test(id)) return null;
    const { rows } = await this.db.query<DocumentRow>(
      `SELECT ${DOCUMENT_COLUMNS} FROM documents d WHERE d.id = $1`,
      [id],
    );
    return rows[0] ? mapDocument(rows[0]) : null;
  }

  async listDocuments(): Promise<DocumentRecord[]> {
    const { rows } = await this.db.query<DocumentRow>(
      `SELECT ${DOCUMENT_COLUMNS} FROM documents d ORDER BY d.created_at DESC`,
    );
    return rows.map(mapDocument);
  }

  async updateStatus(
    id: string,
    status: DocumentStatus,
    extra: { error?: string | null; pageCount?: number } = {},
  ): Promise<void> {
    await this.db.query(
      `UPDATE documents
          SET status = $2, error = $3, page_count = COALESCE($4, page_count), updated_at = now()
        WHERE id = $1`,
      [id, status, extra.error ?? null, extra.pageCount ?? null],
    );
  }

  async insertChunks(documentId: string, chunks: EmbeddedChunk[]): Promise<void> {
    // Multi-row INSERTs in batches: each statement is atomic and avoids one round-trip per chunk.
    const batchSize = 100;
    for (let offset = 0; offset < chunks.length; offset += batchSize) {
      const batch = chunks.slice(offset, offset + batchSize);
      const values: unknown[] = [];
      const tuples = batch.map((chunk, i) => {
        const p = i * 8;
        values.push(
          documentId,
          chunk.index,
          chunk.pageStart,
          chunk.pageEnd,
          chunk.text,
          chunk.contentHash,
          Math.ceil(chunk.text.length / 4),
          toVectorLiteral(chunk.embedding),
        );
        return `($${p + 1}, $${p + 2}, $${p + 3}, $${p + 4}, $${p + 5}, $${p + 6}, $${p + 7}, $${p + 8}::vector)`;
      });
      await this.db.query(
        `INSERT INTO chunks (document_id, chunk_index, page_start, page_end, content, content_hash, token_estimate, embedding)
         VALUES ${tuples.join(', ')}`,
        values,
      );
    }
  }

  async deleteDocument(id: string): Promise<boolean> {
    if (!UUID.test(id)) return false;
    const { rows } = await this.db.query(`DELETE FROM documents WHERE id = $1 RETURNING id`, [id]);
    return rows.length > 0; // chunks are removed by ON DELETE CASCADE
  }

  async readyDocumentIds(embeddingModel: string, filter?: string[]): Promise<string[]> {
    const ids = filter?.filter((id) => UUID.test(id));
    if (ids && ids.length === 0) return [];
    const { rows } = await this.db.query<{ id: string }>(
      `SELECT id FROM documents
        WHERE status = 'ready' AND embedding_model = $1 AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[]))
        ORDER BY id`,
      [embeddingModel, ids ?? null],
    );
    return rows.map((r) => r.id);
  }

  async searchChunks({ embedding, embeddingModel, documentIds, limit }: SearchParams): Promise<ScoredChunk[]> {
    // `<=>` is pgvector's cosine distance, served by the HNSW index (vector_cosine_ops).
    const { rows } = await this.db.query<{
      chunk_id: string;
      document_id: string;
      title: string;
      chunk_index: number;
      page_start: number;
      page_end: number;
      content: string;
      score: number | string;
    }>(
      `SELECT c.id::text AS chunk_id, c.document_id, d.title, c.chunk_index, c.page_start, c.page_end,
              c.content, 1 - (c.embedding <=> $1::vector) AS score
         FROM chunks c
         JOIN documents d ON d.id = c.document_id
        WHERE d.status = 'ready' AND d.embedding_model = $2
          AND ($3::uuid[] IS NULL OR c.document_id = ANY($3::uuid[]))
        ORDER BY c.embedding <=> $1::vector
        LIMIT $4`,
      [toVectorLiteral(embedding), embeddingModel, documentIds ?? null, limit],
    );
    return rows.map((r) => ({
      chunkId: r.chunk_id,
      documentId: r.document_id,
      title: r.title,
      chunkIndex: r.chunk_index,
      pageStart: r.page_start,
      pageEnd: r.page_end,
      text: r.content,
      score: Number(r.score),
    }));
  }

  async ping(): Promise<boolean> {
    try {
      await this.db.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }
}
