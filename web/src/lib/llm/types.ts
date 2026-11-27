import type { ChatMessage } from '../chat/prompt';

export type { ChatMessage };

export interface GenerateOptions {
  maxTokens: number;
  temperature: number;
  signal?: AbortSignal;
  onToken: (token: string) => void;
  disableThinking?: boolean;
}

export interface LLMBackend {
  id: 'library' | 'webllm' | 'direct' | 'proxy' | 'fake';
  lastReasoning?: string;
  init(onProgress: (frac: number, text: string) => void): Promise<void>;
  generate(messages: ChatMessage[], opts: GenerateOptions): Promise<string>;
}

export interface LLMSettings {
  backend: 'library' | 'webllm' | 'direct' | 'proxy';
  webllmModel: string;
  directUrl: string;
  directModel: string;
  thinkFirst: boolean;
}

export const LOCAL_OLLAMA_MODELS = [
  {
    id: 'qwen3:8b',
    shortLabel: 'Qwen 3 8B',
    label: 'Qwen 3 8B (Default · ~5.2 GB · strong reasoning)',
    sizeGb: 5.2,
  },
  {
    id: 'gemma3:4b',
    shortLabel: 'Gemma 3 4B',
    label: 'Gemma 3 4B (~3.3 GB · fast & lightweight)',
    sizeGb: 3.3,
  },
  {
    id: 'llama3.1:8b',
    shortLabel: 'Llama 3.1 8B',
    label: 'Llama 3.1 8B (~4.9 GB · general purpose)',
    sizeGb: 4.9,
  },
] as const;

export const DEFAULT_LLM_SETTINGS: LLMSettings = {
  backend: 'direct',
  webllmModel: 'Qwen3-1.7B-q4f16_1-MLC',
  directUrl: 'http://127.0.0.1:11434/v1',
  directModel: process.env.NEXT_PUBLIC_OLLAMA_MODEL || 'qwen3:8b',
  thinkFirst: false,
};

export const WEBLLM_MODELS = [
  { id: 'Qwen3-1.7B-q4f16_1-MLC', label: 'Qwen3 1.7B (Fast download & snappy GPU replies)', sizeGb: 1.1 },
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 1B Instruct (Fastest / lightest)', sizeGb: 0.7 },
  { id: 'Qwen3-4B-q4f16_1-MLC', label: 'Qwen3 4B (Balanced depth & speed)', sizeGb: 2.4 },
  { id: 'Qwen3-8B-q4f16_1-MLC', label: 'Qwen3 8B (Best for 8 GB+ GPUs)', sizeGb: 5.0 },
  { id: 'Llama-3.1-8B-Instruct-q4f16_1-MLC', label: 'Llama 3.1 8B Instruct (8 GB VRAM)', sizeGb: 4.9 },
] as const;

export class BackendUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackendUnavailableError';
  }
}

export function splitThinkBlock(raw: string): { visible: string; reasoning: string } {
  const reasoningParts: string[] = [];
  const visible = raw
    .replace(/<think>([\s\S]*?)<\/think>/gi, (_m, inner: string) => {
      reasoningParts.push(inner.trim());
      return '';
    })
    .replace(/<think>[\s\S]*$/gi, (tail: string) => {
      reasoningParts.push(tail.replace(/^<think>/i, '').trim());
      return '';
    })
    .trimStart();

  return {
    visible,
    reasoning: reasoningParts.filter(Boolean).join('\n').trim(),
  };
}

/**
 * Incrementally strips <think>...</think> blocks from streamed tokens so reasoning
 * never leaks into live UI or TTS playback while remaining captured afterward.
 */
export class ThinkStreamFilter {
  private buffer = '';
  private inThink = false;
  public reasoning = '';
  public visible = '';

  push(chunk: string, onVisible: (t: string) => void): void {
    this.buffer += chunk;

    while (this.buffer.length > 0) {
      if (this.inThink) {
        const endIdx = this.buffer.toLowerCase().indexOf('</think>');
        if (endIdx !== -1) {
          this.reasoning += this.buffer.slice(0, endIdx);
          this.buffer = this.buffer.slice(endIdx + '</think>'.length);
          this.inThink = false;
          continue;
        }
        // Hold back up to 8 chars in case '</think>' straddles chunks
        const safe = Math.max(0, this.buffer.length - 8);
        if (safe > 0) {
          this.reasoning += this.buffer.slice(0, safe);
          this.buffer = this.buffer.slice(safe);
        }
        break;
      } else {
        const startIdx = this.buffer.toLowerCase().indexOf('<think>');
        if (startIdx !== -1) {
          const before = this.buffer.slice(0, startIdx);
          if (before) {
            this.visible += before;
            onVisible(before);
          }
          this.buffer = this.buffer.slice(startIdx + '<think>'.length);
          this.inThink = true;
          continue;
        }
        const safe = Math.max(0, this.buffer.length - 7);
        if (safe > 0) {
          const emit = this.buffer.slice(0, safe);
          this.visible += emit;
          onVisible(emit);
          this.buffer = this.buffer.slice(safe);
        }
        break;
      }
    }
  }

  flush(onVisible: (t: string) => void): void {
    if (!this.buffer) return;
    if (this.inThink) {
      this.reasoning += this.buffer;
    } else {
      this.visible += this.buffer;
      onVisible(this.buffer);
    }
    this.buffer = '';
  }
}

export function applyThinkControl(
  messages: ChatMessage[],
  model: string,
  thinkFirst: boolean,
): ChatMessage[] {
  if (!/qwen3/i.test(model) || thinkFirst) return messages;
  const copy = messages.map((m) => ({ ...m }));
  for (let i = copy.length - 1; i >= 0; i--) {
    if (copy[i].role === 'user') {
      if (!copy[i].content.includes('/no_think')) {
        copy[i].content = `${copy[i].content}\n/no_think`;
      }
      break;
    }
  }
  return copy;
}
