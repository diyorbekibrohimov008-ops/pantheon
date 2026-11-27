import {
  BackendUnavailableError,
  ThinkStreamFilter,
  applyThinkControl,
  type ChatMessage,
  type GenerateOptions,
  type LLMBackend,
} from './types';

function ollamaOriginFromBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/v1\/?$/, '').replace(/\/$/, '');
}

const defaultFetch: typeof fetch = (input, init) => globalThis.fetch(input, init);

/**
 * Explicitly evict a model from Ollama VRAM (keep_alive: 0) so switching models
 * never leaves two models resident on the GPU at the same time.
 */
export async function unloadOllamaModel(
  baseUrl: string,
  model: string,
  fetchImpl: typeof fetch = defaultFetch,
): Promise<void> {
  if (!model.trim()) return;
  const endpoint = `${ollamaOriginFromBaseUrl(baseUrl)}/api/generate`;
  try {
    await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, keep_alive: 0 }),
    });
  } catch {
    // Best-effort unload when Ollama isn't running yet
  }
}

export class OpenAICompatBackend implements LLMBackend {
  public lastReasoning = '';

  constructor(
    public readonly id: 'direct' | 'proxy',
    private readonly baseUrl: string,
    private readonly model: string,
    private readonly thinkFirst: boolean = false,
    private readonly fetchImpl: typeof fetch = defaultFetch,
  ) {}

  async init(onProgress: (frac: number, text: string) => void): Promise<void> {
    onProgress(1, this.id === 'direct' ? `Connected to ${this.baseUrl}` : 'Remote proxy ready');
  }

  async generate(messages: ChatMessage[], opts: GenerateOptions): Promise<string> {
    if (opts.signal?.aborted) {
      throw new Error('Generation aborted');
    }

    const endpoint =
      this.id === 'proxy'
        ? '/api/llm'
        : `${this.baseUrl.replace(/\/$/, '')}/chat/completions`;

    const allowThink = this.thinkFirst && !opts.disableThinking;
    const prepared =
      this.id === 'direct'
        ? messages
        : applyThinkControl(messages, this.model, allowThink);

    let res: Response;
    const doFetch = this.fetchImpl;
    try {
      res = await doFetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: opts.signal,
        body: JSON.stringify({
          model: this.model,
          messages: prepared,
          max_tokens: opts.maxTokens,
          temperature: opts.temperature,
          stream: true,
          reasoning_effort: allowThink ? 'medium' : 'none',
        }),
      });
    } catch (err) {
      if (opts.signal?.aborted) throw new Error('Generation aborted');
      throw new BackendUnavailableError(
        `Could not reach ${endpoint} (${err instanceof Error ? err.message : String(err)}). Check Ollama/server status or CORS settings.`,
      );
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new BackendUnavailableError(
        `LLM endpoint returned HTTP ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`,
      );
    }

    if (!res.body) {
      const json = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const raw = json.choices?.[0]?.message?.content ?? '';
      const filter = new ThinkStreamFilter();
      filter.push(raw, opts.onToken);
      filter.flush(opts.onToken);
      this.lastReasoning = filter.reasoning.trim();
      return filter.visible.trim();
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const filter = new ThinkStreamFilter();
    this.lastReasoning = '';
    let sseBuf = '';

    while (true) {
      if (opts.signal?.aborted) {
        await reader.cancel().catch(() => {});
        throw new Error('Generation aborted');
      }
      const { value, done } = await reader.read();
      if (done) break;
      sseBuf += decoder.decode(value, { stream: true });

      const lines = sseBuf.split(/\r?\n/);
      sseBuf = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload) as {
            choices?: {
              delta?: { content?: string; reasoning_content?: string; reasoning?: string };
            }[];
          };
          const delta = parsed.choices?.[0]?.delta;
          const reasonTok = delta?.reasoning_content ?? delta?.reasoning;
          if (reasonTok) {
            filter.reasoning += reasonTok;
          }
          if (delta?.content) {
            filter.push(delta.content, opts.onToken);
          }
        } catch {
          // Ignore malformed SSE fragment
        }
      }
    }

    filter.flush(opts.onToken);
    this.lastReasoning = filter.reasoning.trim();
    return filter.visible.trim();
  }
}
