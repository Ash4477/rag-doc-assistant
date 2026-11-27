import { timingSafeEqual } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import type { AppContext } from '../services/context.js';
import { ingestDocument } from '../services/ingest.js';

export const INGEST_SECRET_HEADER = 'x-ingest-secret';

const bodySchema = z
  .object({
    fileUrl: z.url({ protocol: /^https?$/ }).optional(),
    base64: z.string().min(1).optional(),
    filename: z.string().min(1).max(255),
    source: z.string().min(1).max(50).default('n8n'),
    title: z.string().max(200).optional(),
    mimeType: z.string().max(100).optional(),
  })
  .refine((b) => Boolean(b.fileUrl) !== Boolean(b.base64), {
    message: 'Provide exactly one of fileUrl or base64',
  });

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function requireIngestSecret(secret: string): RequestHandler {
  return (req, _res, next) => {
    if (!secret) throw new HttpError(503, 'Ingestion endpoint disabled: INGEST_SHARED_SECRET is not set');
    const provided = req.get(INGEST_SECRET_HEADER) ?? '';
    if (!safeEqual(provided, secret)) throw new HttpError(401, 'Invalid or missing ingest secret');
    next();
  };
}

async function download(url: string, maxBytes: number): Promise<{ buffer: Buffer; mimeType: string }> {
  const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new HttpError(502, `Could not download file: HTTP ${response.status}`);
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared > maxBytes) throw new HttpError(413, 'Remote file is too large');
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > maxBytes) throw new HttpError(413, 'Remote file is too large');
  const mimeType = (response.headers.get('content-type') ?? 'application/octet-stream').split(';')[0]!.trim();
  return { buffer, mimeType };
}

/**
 * Machine-to-machine ingestion used by the n8n workflows. Unlike the UI upload it waits for
 * processing so the workflow run shows success/failure and the chunk count.
 */
export function ingestRouter(ctx: AppContext): Router {
  const router = Router();
  const maxBytes = ctx.settings.MAX_UPLOAD_MB * 1024 * 1024;

  router.post('/url', requireIngestSecret(ctx.settings.INGEST_SHARED_SECRET), async (req, res) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, 'Invalid request body', z.flattenError(parsed.error));
    const body = parsed.data;

    const file = body.fileUrl
      ? await download(body.fileUrl, maxBytes)
      : { buffer: Buffer.from(body.base64!, 'base64'), mimeType: 'application/octet-stream' };
    if (file.buffer.length === 0) throw new HttpError(400, 'File is empty');
    if (file.buffer.length > maxBytes) throw new HttpError(413, 'File is too large');

    const result = await ingestDocument(ctx, {
      buffer: file.buffer,
      filename: body.filename,
      mimeType: body.mimeType ?? file.mimeType,
      source: body.source,
      title: body.title,
    });
    const document = await result.done;
    if (!document) throw new HttpError(409, 'Document was deleted during ingestion');
    if (document.status === 'failed') {
      res.status(422).json({ document, duplicate: false, error: document.error });
      return;
    }
    res.status(result.duplicate ? 200 : 201).json({ document, duplicate: result.duplicate });
  });

  return router;
}
