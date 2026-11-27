import path from 'node:path';
import { sha256 } from '../lib/cacheKeys.js';
import { chunkPages } from '../lib/chunker.js';
import { extractPages } from '../lib/extract.js';
import type { DocumentRecord, EmbeddedChunk } from '../types.js';
import type { AppContext } from './context.js';
import { embedWithCache } from './embeddings.js';

export interface IngestInput {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  source: string;
  title?: string;
}

export interface IngestResult {
  document: DocumentRecord;
  duplicate: boolean;
  /** Resolves when chunking/embedding finishes (already settled for duplicates). */
  done: Promise<DocumentRecord | null>;
}

export function titleFromFilename(filename: string): string {
  const base = path.basename(filename).replace(/\.[a-z0-9]+$/i, '');
  return base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Untitled';
}

/**
 * Registers a document (status "processing") and processes it in the background:
 * extract pages -> chunk with overlap -> embed (cached) -> store vectors -> status "ready".
 * Identical bytes are de-duplicated by content hash, which makes n8n retries idempotent.
 */
export async function ingestDocument(ctx: AppContext, input: IngestInput): Promise<IngestResult> {
  const contentHash = sha256(input.buffer);
  const existing = await ctx.repo.findByContentHash(contentHash, ctx.embeddings.model);
  if (existing && existing.status !== 'failed') {
    return { document: existing, duplicate: true, done: Promise.resolve(existing) };
  }
  if (existing) await ctx.repo.deleteDocument(existing.id); // retry a previously failed ingestion

  const document = await ctx.repo.createDocument({
    title: input.title?.trim() || titleFromFilename(input.filename),
    filename: path.basename(input.filename),
    source: input.source,
    mimeType: input.mimeType,
    contentHash,
    embeddingModel: ctx.embeddings.model,
  });

  const done = processDocument(ctx, document.id, input).then(
    () => ctx.repo.getDocument(document.id),
    async (err: Error) => {
      console.error(`[ingest] ${document.id} failed: ${err.message}`);
      await ctx.repo.updateStatus(document.id, 'failed', { error: err.message.slice(0, 500) });
      return ctx.repo.getDocument(document.id); // null if it was deleted mid-ingestion
    },
  );

  return { document, duplicate: false, done };
}

async function processDocument(ctx: AppContext, documentId: string, input: IngestInput): Promise<void> {
  const { pages } = await extractPages(input.buffer, input.mimeType);
  const chunks = chunkPages(pages, { chunkSize: ctx.settings.CHUNK_SIZE, overlap: ctx.settings.CHUNK_OVERLAP });
  if (chunks.length === 0) {
    throw new Error('No extractable text found (scanned PDFs need OCR, which is out of scope)');
  }

  const { vectors, hits } = await embedWithCache(
    chunks.map((c) => c.text),
    ctx.embeddings,
    ctx.cache,
    ctx.settings.EMBEDDING_CACHE_TTL_SECONDS,
  );
  const embedded: EmbeddedChunk[] = chunks.map((chunk, i) => ({
    ...chunk,
    contentHash: sha256(chunk.text),
    embedding: vectors[i]!,
  }));

  await ctx.repo.insertChunks(documentId, embedded);
  await ctx.repo.updateStatus(documentId, 'ready', { pageCount: pages.length });
  console.log(
    `[ingest] ${documentId}: ${pages.length} pages, ${chunks.length} chunks (${hits} embeddings from cache)`,
  );
}
