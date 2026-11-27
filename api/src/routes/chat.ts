import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { answerQuestion } from '../services/chat.js';
import type { AppContext } from '../services/context.js';

const chatSchema = z.object({
  question: z.string().trim().min(3, 'Question is too short').max(2000),
  documentIds: z.array(z.string().min(1)).max(100).optional(),
});

export function chatRouter(ctx: AppContext): Router {
  const router = Router();

  router.post('/', async (req, res) => {
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, 'Invalid request body', z.flattenError(parsed.error));
    const { question, documentIds } = parsed.data;
    res.json(await answerQuestion(ctx, { question, documentIds: documentIds?.length ? documentIds : undefined }));
  });

  return router;
}
