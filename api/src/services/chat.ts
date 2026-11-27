import { answerCacheKey } from '../lib/cacheKeys.js';
import { extractCitations, stripUnknownMarkers, toCitation } from '../lib/citations.js';
import { NOT_FOUND_ANSWER, SYSTEM_PROMPT, buildUserPrompt } from '../lib/prompt.js';
import { rankChunks } from '../lib/similarity.js';
import type { CacheStatus, ChatResponse, Citation } from '../types.js';
import type { AppContext } from './context.js';
import { embedWithCache } from './embeddings.js';

export interface ChatRequest {
  question: string;
  documentIds?: string[];
}

type CachedAnswer = Pick<ChatResponse, 'answer' | 'citations' | 'grounded'>;

/**
 * Retrieval-augmented answer:
 *  1. resolve the document scope and check the answer cache (question hash + doc set);
 *  2. embed the question (embedding cache) and fetch nearest chunks from the vector store;
 *  3. threshold + re-rank; if nothing relevant, refuse without calling the LLM;
 *  4. ask the LLM with a grounded prompt, then map [Title p.N] markers back to real chunks
 *     and strip any marker that does not match a retrieved source.
 */
export async function answerQuestion(ctx: AppContext, request: ChatRequest): Promise<ChatResponse> {
  const started = Date.now();
  const { repo, cache, embeddings, llm, settings } = ctx;
  const provider = { embeddings: embeddings.model, llm: llm.model };
  const respond = (body: CachedAnswer, answer: CacheStatus, questionEmbedding: CacheStatus): ChatResponse => ({
    ...body,
    cache: { answer, questionEmbedding },
    provider,
    timingMs: Date.now() - started,
  });

  const scope = await repo.readyDocumentIds(embeddings.model, request.documentIds);
  if (scope.length === 0) {
    return respond(
      { answer: 'No processed documents are available yet. Upload a PDF first.', citations: [], grounded: false },
      'skipped',
      'skipped',
    );
  }

  const cacheKey = answerCacheKey({
    question: request.question,
    documentIds: scope,
    llmModel: llm.model,
    embeddingModel: embeddings.model,
  });
  const cached = await cache.get(cacheKey);
  if (cached) return respond(JSON.parse(cached) as CachedAnswer, 'hit', 'skipped');

  const { vectors, hits } = await embedWithCache(
    [request.question.trim()],
    embeddings,
    cache,
    settings.EMBEDDING_CACHE_TTL_SECONDS,
  );
  const questionEmbedding: CacheStatus = hits > 0 ? 'hit' : 'miss';

  const candidates = await repo.searchChunks({
    embedding: vectors[0]!,
    embeddingModel: embeddings.model,
    documentIds: scope,
    limit: settings.RETRIEVAL_TOP_K * 3,
  });
  const sources: Citation[] = rankChunks(candidates, {
    topK: settings.RETRIEVAL_TOP_K,
    minScore: settings.RETRIEVAL_MIN_SCORE ?? embeddings.minRelevanceScore,
    maxPerDocument: Math.max(2, settings.RETRIEVAL_TOP_K - 1),
  }).map(toCitation);

  let result: CachedAnswer;
  if (sources.length === 0) {
    result = { answer: NOT_FOUND_ANSWER, citations: [], grounded: false };
  } else {
    const raw = await llm.answer({
      question: request.question,
      sources,
      system: SYSTEM_PROMPT,
      prompt: buildUserPrompt(request.question, sources),
    });
    const { cited, unknownMarkers } = extractCitations(raw, sources);
    const answer = stripUnknownMarkers(raw, unknownMarkers) || NOT_FOUND_ANSWER;
    const grounded = cited.length > 0;
    result = { answer, citations: grounded ? cited : [], grounded };
  }

  await cache.set(cacheKey, JSON.stringify(result), settings.ANSWER_CACHE_TTL_SECONDS);
  return respond(result, 'miss', questionEmbedding);
}
