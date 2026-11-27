import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { extractPages, extractPdfPages } from '../src/lib/extract.js';
import { INGEST_SECRET_HEADER } from '../src/routes/ingest.js';
import { buildSamplePdf } from './fixtures/samplePdf.js';
import { TEST_SECRET, makeContext } from './helpers.js';

describe('PDF extraction', () => {
  it('extracts text per page from the sample PDF', async () => {
    const pages = await extractPdfPages(buildSamplePdf());
    expect(pages.map((p) => p.page)).toEqual([1, 2, 3]);
    expect(pages[0]!.text).toContain('three days per week');
    expect(pages[1]!.text).toContain('stipend of 750 USD');
    expect(pages[2]!.text).toContain('full-disk encryption');
  });

  it('treats HTML as a single page of plain text', async () => {
    const { pages, mimeType } = await extractPages(
      Buffer.from('<html><script>x()</script><p>Hello &amp; welcome</p></html>'),
      'text/html',
    );
    expect(mimeType).toBe('text/html');
    expect(pages[0]!.text.replace(/\s+/g, ' ').trim()).toBe('Hello & welcome');
  });
});

describe('document routes', () => {
  it('uploads a PDF (multipart), lists it with chunk counts, and deletes it', async () => {
    const app = createApp(makeContext());
    const upload = await request(app)
      .post('/api/documents?wait=true')
      .attach('file', buildSamplePdf(), { filename: 'acme-remote-work-policy.pdf', contentType: 'application/pdf' });
    expect(upload.status).toBe(201);
    expect(upload.body.document).toMatchObject({
      title: 'acme remote work policy',
      status: 'ready',
      pageCount: 3,
      source: 'upload',
    });
    expect(upload.body.document.chunkCount).toBeGreaterThan(1);

    const list = await request(app).get('/api/documents');
    expect(list.body.documents).toHaveLength(1);
    expect(list.body.documents[0].chunkCount).toBe(upload.body.document.chunkCount);

    const id = upload.body.document.id;
    expect((await request(app).delete(`/api/documents/${id}`)).status).toBe(204);
    expect((await request(app).delete(`/api/documents/${id}`)).status).toBe(404);
    expect((await request(app).get('/api/documents')).body.documents).toHaveLength(0);
  });

  it('returns 202 and processes in the background by default', async () => {
    const ctx = makeContext();
    const res = await request(createApp(ctx))
      .post('/api/documents')
      .attach('file', buildSamplePdf(), { filename: 'policy.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(202);
    expect(res.body.document.status).toBe('processing');
    await expect.poll(async () => (await ctx.repo.getDocument(res.body.document.id))?.status).toBe('ready');
  });

  it('rejects unsupported uploads and missing files', async () => {
    const app = createApp(makeContext());
    const image = await request(app)
      .post('/api/documents')
      .attach('file', Buffer.from([0x89, 0x50, 0x4e, 0x47]), { filename: 'x.png', contentType: 'image/png' });
    expect(image.status).toBe(415);
    expect((await request(app).post('/api/documents')).status).toBe(400);
  });

  it('marks a PDF without extractable text as failed', async () => {
    const ctx = makeContext();
    const { buildPdf } = await import('./fixtures/samplePdf.js');
    const res = await request(createApp(ctx))
      .post('/api/documents?wait=true')
      .attach('file', buildPdf([[]]), { filename: 'scan.pdf', contentType: 'application/pdf' });
    expect(res.body.document.status).toBe('failed');
    expect(res.body.document.error).toMatch(/No extractable text/);
  });

  it('reports health', async () => {
    const res = await request(createApp(makeContext())).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', database: true, cache: { kind: 'memory', ok: true } });
  });
});

describe('POST /api/ingest/url (n8n)', () => {
  const pdfBase64 = buildSamplePdf().toString('base64');

  it('requires the shared secret', async () => {
    const app = createApp(makeContext());
    const body = { base64: pdfBase64, filename: 'a.pdf' };
    expect((await request(app).post('/api/ingest/url').send(body)).status).toBe(401);
    expect((await request(app).post('/api/ingest/url').set(INGEST_SECRET_HEADER, 'wrong').send(body)).status).toBe(401);
  });

  it('is disabled when no secret is configured', async () => {
    const ctx = makeContext();
    ctx.settings.INGEST_SHARED_SECRET = '';
    const res = await request(createApp(ctx)).post('/api/ingest/url').set(INGEST_SECRET_HEADER, '').send({});
    expect(res.status).toBe(503);
  });

  it('ingests a base64 PDF synchronously and is idempotent on retries', async () => {
    const app = createApp(makeContext());
    const body = { base64: pdfBase64, filename: 'Drive Policy.pdf', source: 'gdrive' };
    const first = await request(app).post('/api/ingest/url').set(INGEST_SECRET_HEADER, TEST_SECRET).send(body);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ duplicate: false, document: { status: 'ready', source: 'gdrive', pageCount: 3 } });

    const retry = await request(app).post('/api/ingest/url').set(INGEST_SECRET_HEADER, TEST_SECRET).send(body);
    expect(retry.status).toBe(200);
    expect(retry.body.duplicate).toBe(true);
    expect(retry.body.document.id).toBe(first.body.document.id);
  });

  it('validates that exactly one of fileUrl/base64 is given', async () => {
    const app = createApp(makeContext());
    const send = (body: object) => request(app).post('/api/ingest/url').set(INGEST_SECRET_HEADER, TEST_SECRET).send(body);
    expect((await send({ filename: 'a.pdf' })).status).toBe(400);
    expect((await send({ filename: 'a.pdf', base64: pdfBase64, fileUrl: 'https://example.com/a.pdf' })).status).toBe(400);
    expect((await send({ filename: 'a.pdf', fileUrl: 'ftp://example.com/a.pdf' })).status).toBe(400);
  });
});
