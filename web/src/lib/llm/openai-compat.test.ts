import { describe, it, expect } from 'vitest';
import { OpenAICompatBackend, unloadOllamaModel } from './openai-compat';
import { WebLLMBackend } from './webllm';
import { BackendUnavailableError, splitThinkBlock } from './types';

function makeSseStream(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) {
        controller.enqueue(enc.encode(c));
      }
      controller.close();
    },
  });
}

describe('LLM backends', () => {
  it('SSE parser yields tokens across arbitrary chunk boundaries and sends reasoning_effort=none when thinkFirst is false', async () => {
    const stream = makeSseStream([
      'data: {"choices":[{"delta":{"content":"All "}}]}\n\nda',
      'ta: {"choices":[{"delta":{"content":"states"}}]}\n\n',
      'data: [DONE]\n\n',
    ]);
    let sentBody = '';
    const fakeFetch: typeof fetch = async function (this: unknown, _url, init) {
      // Simulate Chrome Window.fetch illegal invocation check when called as a class method
      if (this instanceof OpenAICompatBackend) {
        throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
      }
      sentBody = String(init?.body ?? '');
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      });
    };

    const backend = new OpenAICompatBackend('direct', 'http://localhost:11434/v1', 'qwen3:8b', false, fakeFetch);
    const tokens: string[] = [];
    const text = await backend.generate(
      [{ role: 'user', content: 'Hello' }],
      { maxTokens: 100, temperature: 0.7, onToken: (t) => tokens.push(t) },
    );
    expect(tokens.join('')).toBe('All states');
    expect(text).toBe('All states');
    expect(JSON.parse(sentBody).reasoning_effort).toBe('none');
  });

  it('strips <think>...</think> blocks from visible output and captures reasoning', async () => {
    const split = splitThinkBlock('<think>Consider Roman history first.</think>A prince must study war.');
    expect(split.reasoning).toBe('Consider Roman history first.');
    expect(split.visible).toBe('A prince must study war.');

    const stream = makeSseStream([
      'data: {"choices":[{"delta":{"content":"<think>Secret "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"plan</think>Visible answer."}}]}\n\n',
      'data: [DONE]\n\n',
    ]);
    const fakeFetch: typeof fetch = async () => new Response(stream, { status: 200 });
    const backend = new OpenAICompatBackend('direct', 'http://localhost:11434/v1', 'qwen3:8b', true, fakeFetch);
    const visibleTokens: string[] = [];
    const out = await backend.generate(
      [{ role: 'user', content: 'Advise me' }],
      { maxTokens: 100, temperature: 0.7, onToken: (t) => visibleTokens.push(t) },
    );
    expect(visibleTokens.join('')).toBe('Visible answer.');
    expect(out).toBe('Visible answer.');
    expect(backend.lastReasoning).toBe('Secret plan');
  });

  it('WebLLM throws BackendUnavailableError when navigator.gpu is missing', async () => {
    const backend = new WebLLMBackend('Qwen3-8B-q4f16_1-MLC', () => undefined);
    await expect(backend.init(() => {})).rejects.toBeInstanceOf(BackendUnavailableError);
  });

  it('unloadOllamaModel sends keep_alive: 0 to /api/generate to free VRAM immediately', async () => {
    const calls: { url: string; body: string }[] = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), body: String(init?.body ?? '') });
      return new Response('{}', { status: 200 });
    };
    await unloadOllamaModel('http://127.0.0.1:11434/v1', 'qwen3:8b', fakeFetch);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://127.0.0.1:11434/api/generate');
    expect(JSON.parse(calls[0].body)).toEqual({
      model: 'qwen3:8b',
      keep_alive: 0,
    });
  });
});
