import type { AnswerRequest, EmbeddingProvider, LlmProvider } from './types.js';

interface OpenAiOptions {
  apiKey: string;
  baseUrl: string;
}

async function post<T>(opts: OpenAiOptions, path: string, body: unknown): Promise<T> {
  const response = await fetch(`${opts.baseUrl.replace(/\/$/, '')}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${opts.apiKey}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    throw new Error(`OpenAI ${path} failed: ${response.status} ${(await response.text()).slice(0, 300)}`);
  }
  return (await response.json()) as T;
}

export class OpenAiEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'openai';
  readonly minRelevanceScore = 0.25;

  constructor(
    private readonly opts: OpenAiOptions,
    readonly model: string,
    readonly dimensions: number,
  ) {}

  async embed(texts: string[]): Promise<number[][]> {
    const out: number[][] = [];
    // Stay well under the per-request input limit.
    for (let i = 0; i < texts.length; i += 96) {
      const batch = texts.slice(i, i + 96);
      const res = await post<{ data: { index: number; embedding: number[] }[] }>(this.opts, '/embeddings', {
        model: this.model,
        input: batch,
        dimensions: this.dimensions,
      });
      out.push(...res.data.sort((a, b) => a.index - b.index).map((d) => d.embedding));
    }
    return out;
  }
}

export class OpenAiLlmProvider implements LlmProvider {
  readonly name = 'openai';

  constructor(
    private readonly opts: OpenAiOptions,
    readonly model: string,
  ) {}

  async answer({ system, prompt }: AnswerRequest): Promise<string> {
    const res = await post<{ choices: { message: { content: string | null } }[] }>(
      this.opts,
      '/chat/completions',
      {
        model: this.model,
        temperature: 0,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
      },
    );
    return res.choices[0]?.message.content?.trim() ?? '';
  }
}
