import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import multer from 'multer';
import { HttpError } from './lib/errors.js';
import { UnsupportedFileError } from './lib/extract.js';
import { chatRouter } from './routes/chat.js';
import { documentsRouter } from './routes/documents.js';
import { ingestRouter } from './routes/ingest.js';
import type { AppContext } from './services/context.js';

export function createApp(ctx: AppContext): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: ctx.settings.CORS_ORIGIN.split(',').map((o) => o.trim()) }));
  // base64 payloads from n8n are ~4/3 the size of the file.
  app.use(express.json({ limit: `${Math.ceil(ctx.settings.MAX_UPLOAD_MB * 1.4)}mb` }));

  app.get('/api/health', async (_req, res) => {
    const [database, cache] = await Promise.all([ctx.repo.ping(), ctx.cache.ping()]);
    res.status(database ? 200 : 503).json({
      status: database && cache ? 'ok' : 'degraded',
      database,
      cache: { kind: ctx.cache.kind, ok: cache },
      providers: { embeddings: ctx.embeddings.model, llm: ctx.llm.model },
    });
  });

  app.use('/api/documents', documentsRouter(ctx));
  app.use('/api/ingest', ingestRouter(ctx));
  app.use('/api/chat', chatRouter(ctx));

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, details: err.details });
    } else if (err instanceof multer.MulterError) {
      res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: err.message });
    } else if (err instanceof UnsupportedFileError) {
      res.status(415).json({ error: err.message });
    } else if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
      res.status(err.status ?? 400).json({ error: err.message });
    } else {
      console.error(err);
      res.status(500).json({ error: 'Internal server error' });
    }
  };
  app.use(errorHandler);

  return app;
}
