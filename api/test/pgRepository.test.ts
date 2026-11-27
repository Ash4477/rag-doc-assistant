/**
 * Runs the real SQL migration and PgRepository queries against PGlite (Postgres compiled to WASM)
 * with the pgvector extension, so the schema, HNSW index and `<=>` queries are verified without Docker.
 */
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MockEmbeddingProvider } from '../src/providers/mock.js';
import { runMigrations } from '../src/store/migrate.js';
import { PgRepository, type Queryable } from '../src/store/pgRepository.js';

const MODEL = 'mock-hashed-bow-1536';
const embedder = new MockEmbeddingProvider(1536);

let db: PGlite;
let repo: PgRepository;

beforeAll(async () => {
  db = new PGlite({ extensions: { vector } });
  const queryable = db as unknown as Queryable;
  expect(await runMigrations(queryable, (sql) => db.exec(sql))).toEqual(['001_init.sql']);
  expect(await runMigrations(queryable, (sql) => db.exec(sql))).toEqual([]); // idempotent
  repo = new PgRepository(queryable);
});

afterAll(async () => {
  await db?.close();
});

async function addDocument(title: string, texts: string[], hash = title) {
  const doc = await repo.createDocument({
    title,
    filename: `${title}.pdf`,
    source: 'test',
    mimeType: 'application/pdf',
    contentHash: hash,
    embeddingModel: MODEL,
  });
  const vectors = await embedder.embed(texts);
  await repo.insertChunks(
    doc.id,
    texts.map((text, i) => ({ index: i, text, pageStart: i + 1, pageEnd: i + 1, contentHash: `h${i}`, embedding: vectors[i]! })),
  );
  await repo.updateStatus(doc.id, 'ready', { pageCount: texts.length });
  return doc;
}

describe('PgRepository on pgvector', () => {
  it('creates the HNSW cosine index', async () => {
    const { rows } = await db.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes WHERE indexname = 'chunks_embedding_hnsw_idx'`,
    );
    expect(rows[0]?.indexdef).toMatch(/USING hnsw \(embedding vector_cosine_ops\)/);
  });

  it('stores documents/chunks and searches by cosine similarity with filters', async () => {
    const policy = await addDocument('Policy', [
      'Employees may work remotely three days per week.',
      'The home office stipend is 750 USD.',
    ]);
    const handbook = await addDocument('Handbook', ['Vacation allowance is 25 days per year.']);

    const list = await repo.listDocuments();
    expect(list.map((d) => [d.title, d.status, d.chunkCount, d.pageCount])).toEqual(
      expect.arrayContaining([
        ['Policy', 'ready', 2, 2],
        ['Handbook', 'ready', 1, 1],
      ]),
    );

    const [q] = await embedder.embed(['How much is the home office stipend?']);
    const all = await repo.searchChunks({ embedding: q!, embeddingModel: MODEL, limit: 3 });
    expect(all[0]).toMatchObject({ title: 'Policy', pageStart: 2, documentId: policy.id });
    expect(all[0]!.score).toBeGreaterThan(all[1]!.score);
    expect(all[0]!.score).toBeLessThanOrEqual(1);

    const scoped = await repo.searchChunks({ embedding: q!, embeddingModel: MODEL, documentIds: [handbook.id], limit: 3 });
    expect(scoped.map((c) => c.documentId)).toEqual([handbook.id]);

    expect(await repo.searchChunks({ embedding: q!, embeddingModel: 'other-model', limit: 3 })).toEqual([]);
    expect(await repo.readyDocumentIds(MODEL, [handbook.id, 'not-a-uuid'])).toEqual([handbook.id]);
    expect((await repo.readyDocumentIds(MODEL)).sort()).toEqual([policy.id, handbook.id].sort());
  });

  it('finds duplicates by content hash and cascades deletes to chunks', async () => {
    const doc = await addDocument('Temp', ['temporary content here'], 'hash-temp');
    expect((await repo.findByContentHash('hash-temp', MODEL))?.id).toBe(doc.id);
    expect(await repo.findByContentHash('hash-temp', 'other-model')).toBeNull();

    expect(await repo.deleteDocument(doc.id)).toBe(true);
    expect(await repo.deleteDocument(doc.id)).toBe(false);
    const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM chunks WHERE document_id = $1', [doc.id]);
    expect(rows[0]!.n).toBe(0);
    expect(await repo.getDocument('not-a-uuid')).toBeNull();
  });

  it('records failures', async () => {
    const doc = await repo.createDocument({
      title: 'Broken', filename: 'b.pdf', source: 'test', mimeType: 'application/pdf', contentHash: 'broken', embeddingModel: MODEL,
    });
    await repo.updateStatus(doc.id, 'failed', { error: 'boom' });
    expect(await repo.getDocument(doc.id)).toMatchObject({ status: 'failed', error: 'boom', chunkCount: 0 });
    expect(await repo.readyDocumentIds(MODEL, [doc.id])).toEqual([]);
  });
});
