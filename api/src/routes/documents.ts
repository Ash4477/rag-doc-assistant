import { Router } from 'express';
import multer from 'multer';
import { HttpError } from '../lib/errors.js';
import type { AppContext } from '../services/context.js';
import { ingestDocument } from '../services/ingest.js';

const ALLOWED_UPLOAD_TYPES = new Set(['application/pdf', 'text/plain', 'text/markdown']);

export function documentsRouter(ctx: AppContext): Router {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: ctx.settings.MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
      const ok = ALLOWED_UPLOAD_TYPES.has(file.mimetype) || /\.(pdf|txt|md)$/i.test(file.originalname);
      if (ok) cb(null, true);
      else cb(new HttpError(415, 'Only PDF (or plain text) uploads are supported'));
    },
  });

  router.get('/', async (_req, res) => {
    res.json({ documents: await ctx.repo.listDocuments() });
  });

  router.get('/:id', async (req, res) => {
    const document = await ctx.repo.getDocument(req.params.id);
    if (!document) throw new HttpError(404, 'Document not found');
    res.json({ document });
  });

  /** Multipart upload (field "file"). Returns 202 immediately; poll GET /api/documents for status. */
  router.post('/', upload.single('file'), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Expected a multipart field named "file"');
    const title = typeof req.body?.title === 'string' ? req.body.title : undefined;
    const result = await ingestDocument(ctx, {
      buffer: req.file.buffer,
      filename: req.file.originalname,
      mimeType: req.file.mimetype,
      source: 'upload',
      title,
    });
    if (req.query.wait === 'true') {
      const document = await result.done;
      res.status(result.duplicate ? 200 : 201).json({ document, duplicate: result.duplicate });
      return;
    }
    res.status(result.duplicate ? 200 : 202).json({ document: result.document, duplicate: result.duplicate });
  });

  router.delete('/:id', async (req, res) => {
    const deleted = await ctx.repo.deleteDocument(req.params.id);
    if (!deleted) throw new HttpError(404, 'Document not found');
    res.status(204).end();
  });

  return router;
}
