import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { NOT_FOUND_ANSWER } from '../src/lib/prompt.js';
import type { LlmProvider } from '../src/providers/types.js';
import { ingestDocument } from '../src/services/ingest.js';
import type { DocumentRepository } from '../src/store/repository.js';
import type { ChatResponse } from '../src/types.js';
import { buildSamplePdf } from './fixtures/samplePdf.js';
import { makeContext } from './helpers.js';

describe('POST /api/chat with an ingested PDF (in-memory store + cache)', () => {
  let ctx: ReturnType<typeof makeContext>;
  let documentId: string;

  beforeEach(async () => {
    ctx = makeContext();
    const result = await ingestDocument(ctx, {
      buffer: buildSamplePdf(),
      filename: 'Remote_Work_Policy.pdf',
      mimeType: 'application/pdf',
      source: 'test',
    });
    const doc = await result.done;
    expect(doc?.status).toBe('ready');
    documentId = doc!.id;
  });

  it('answers with an inline citation that maps to the right page', async () => {
    const res = await request(createApp(ctx))
      .post('/api/chat')
      .send({ question: 'How much is the home office stipend?' });
    expect(res.status).toBe(200);
    const body = res.body as ChatResponse;
    expect(body.answer).toContain('750 USD');
    expect(body.answer).toContain('[Remote Work Policy p.2]');
    expect(body.grounded).toBe(true);
    expect(body.citations[0]).toMatchObject({ title: 'Remote Work Policy', page: 2, pageEnd: 2, documentId });
    expect(body.citations[0]!.text).toContain('stipend of 750 USD');
    expect(body.cache).toEqual({ answer: 'miss', questionEmbedding: 'miss' });
    expect(body.provider).toEqual({ embeddings: 'mock-hashed-bow-256', llm: 'mock-extractive' });
  });

  it('serves a repeated (differently formatted) question from the answer cache', async () => {
    const answerSpy = vi.spyOn(ctx.llm, 'answer');
    const app = createApp(ctx);
    const first = await request(app).post('/api/chat').send({ question: 'Which VPN rules apply to laptops?' });
    const second = await request(app).post('/api/chat').send({ question: '  which vpn rules apply to LAPTOPS  ' });
    expect(first.body.cache.answer).toBe('miss');
    expect(second.body.cache.answer).toBe('hit');
    expect(second.body.answer).toBe(first.body.answer);
    expect(second.body.citations).toEqual(first.body.citations);
    expect(answerSpy).toHaveBeenCalledTimes(1);
  });

  it('invalidates cached answers when the document set changes', async () => {
    const app = createApp(ctx);
    const q = { question: 'How many days per week can I work remotely?' };
    expect((await request(app).post('/api/chat').send(q)).body.cache.answer).toBe('miss');

    const other = await ingestDocument(ctx, {
      buffer: Buffer.from('Travel policy. Flights over six hours may be booked in premium economy.'),
      filename: 'travel.txt',
      mimeType: 'text/plain',
      source: 'test',
    });
    await other.done;

    const after = await request(app).post('/api/chat').send(q);
    expect(after.body.cache.answer).toBe('miss');
    expect(after.body.cache.questionEmbedding).toBe('hit'); // the question vector itself is still cached
  });

  it('restricts retrieval to the requested documentIds', async () => {
    const app = createApp(ctx);
    const res = await request(app)
      .post('/api/chat')
      .send({ question: 'What is the stipend?', documentIds: ['00000000-0000-0000-0000-000000000000'] });
    expect(res.status).toBe(200);
    expect(res.body.citations).toEqual([]);
    expect(res.body.cache.answer).toBe('skipped');

    const scoped = await request(app).post('/api/chat').send({ question: 'What is the stipend?', documentIds: [documentId] });
    expect(scoped.body.citations.length).toBeGreaterThan(0);
  });

  it('validates the request body', async () => {
    const app = createApp(ctx);
    expect((await request(app).post('/api/chat').send({})).status).toBe(400);
    expect((await request(app).post('/api/chat').send({ question: 'hi' })).status).toBe(400);
    expect((await request(app).post('/api/chat').set('content-type', 'application/json').send('{bad')).status).toBe(400);
  });
});

describe('POST /api/chat with a mocked repository and LLM', () => {
  const chunk = {
    chunkId: '42',
    documentId: '11111111-1111-1111-1111-111111111111',
    title: 'Handbook',
    chunkIndex: 0,
    pageStart: 4,
    pageEnd: 4,
    text: 'Vacation allowance is 25 days per year.',
  };

  function mockRepo(score: number): DocumentRepository {
    return {
      readyDocumentIds: vi.fn().mockResolvedValue([chunk.documentId]),
      searchChunks: vi.fn().mockResolvedValue([{ ...chunk, score }]),
      ping: vi.fn().mockResolvedValue(true),
    } as unknown as DocumentRepository;
  }

  function stubLlm(reply: string): LlmProvider {
    return { name: 'stub', model: 'stub-1', answer: vi.fn().mockResolvedValue(reply) };
  }

  it('refuses without calling the LLM when no chunk clears the relevance threshold', async () => {
    const llm = stubLlm('should not be used');
    const ctx = makeContext({ repo: mockRepo(0.01), llm });
    const res = await request(createApp(ctx)).post('/api/chat').send({ question: 'What is the vacation allowance?' });
    expect(res.body).toMatchObject({ answer: NOT_FOUND_ANSWER, citations: [], grounded: false });
    expect(llm.answer).not.toHaveBeenCalled();
  });

  it('passes a grounded prompt to the LLM and strips citations it invented', async () => {
    const llm = stubLlm('You get 25 days [Handbook p.4]. You also get a car [Handbook p.99].');
    const repo = mockRepo(0.9);
    const ctx = makeContext({ repo, llm });
    const res = await request(createApp(ctx)).post('/api/chat').send({ question: 'What is the vacation allowance?' });

    expect(res.body.answer).toBe('You get 25 days [Handbook p.4]. You also get a car.');
    expect(res.body.citations).toHaveLength(1);
    expect(res.body.citations[0]).toMatchObject({ chunkId: '42', page: 4, label: '[Handbook p.4]' });

    const call = vi.mocked(llm.answer).mock.calls[0]![0];
    expect(call.system).toMatch(/ONLY from the numbered sources/);
    expect(call.prompt).toContain('label: [Handbook p.4]');
    expect(call.prompt).toContain('Vacation allowance is 25 days per year.');
    expect(repo.searchChunks).toHaveBeenCalledWith(
      expect.objectContaining({ documentIds: [chunk.documentId], limit: ctx.settings.RETRIEVAL_TOP_K * 3 }),
    );
  });

  it('marks an answer without valid citations as ungrounded', async () => {
    const ctx = makeContext({ repo: mockRepo(0.9), llm: stubLlm('Probably 30 days.') });
    const res = await request(createApp(ctx)).post('/api/chat').send({ question: 'What is the vacation allowance?' });
    expect(res.body).toMatchObject({ grounded: false, citations: [] });
  });

  it('uses the Redis-style cache: a pre-populated answer is returned without retrieval', async () => {
    const repo = mockRepo(0.9);
    const llm = stubLlm('You get 25 days [Handbook p.4].');
    const store = new Map<string, string>();
    const cache = {
      kind: 'fake-redis',
      get: vi.fn(async (k: string) => store.get(k) ?? null),
      set: vi.fn(async (k: string, v: string) => void store.set(k, v)),
      ping: vi.fn(async () => true),
      close: vi.fn(async () => {}),
    };
    const app = createApp(makeContext({ repo, llm, cache }));
    await request(app).post('/api/chat').send({ question: 'What is the vacation allowance?' });
    const res = await request(app).post('/api/chat').send({ question: 'What is the vacation allowance?' });

    expect(res.body.cache.answer).toBe('hit');
    expect(repo.searchChunks).toHaveBeenCalledTimes(1);
    expect(cache.set).toHaveBeenCalledWith(expect.stringMatching(/^ans:v1:stub-1:/), expect.any(String), 3600);
    expect(cache.set).toHaveBeenCalledWith(expect.stringMatching(/^emb:v1:/), expect.any(String), expect.any(Number));
  });
});
