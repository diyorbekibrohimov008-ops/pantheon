import { LibraryOnlyBackend } from './library-only';
import { OpenAICompatBackend } from './openai-compat';
import {
  DEFAULT_LLM_SETTINGS,
  type ChatMessage,
  type GenerateOptions,
  type LLMBackend,
  type LLMSettings,
} from './types';
import { WebLLMBackend } from './webllm';

export * from './types';
export { LibraryOnlyBackend } from './library-only';
export { unloadOllamaModel } from './openai-compat';

const SETTINGS_KEY = 'pantheon_llm_settings_v2';

export class FakeLLMBackend implements LLMBackend {
  public readonly id = 'fake' as const;
  public lastReasoning = '';

  async init(onProgress: (frac: number, text: string) => void): Promise<void> {
    onProgress(1, 'Test backend ready');
  }

  async generate(messages: ChatMessage[], opts: GenerateOptions): Promise<string> {
    if (opts.signal?.aborted) throw new Error('Generation aborted');
    const sys = messages[0]?.content ?? '';
    const nameMatch = sys.match(/^You are ([^(\n]+)/);
    const speaker = nameMatch ? nameMatch[1].trim() : 'Thinker';
    const userMsg = messages[messages.length - 1]?.content ?? '';
    const reply = `Speaking plainly from my works regarding "${userMsg.slice(0, 60)}": judge every matter by its effectual results, not appearances. — ${speaker}`;
    for (const part of reply.split(/(?<=\s)/)) {
      if (opts.signal?.aborted) throw new Error('Generation aborted');
      opts.onToken(part);
    }
    return reply;
  }
}

export function createBackend(
  settings: LLMSettings,
  opts?: { forceFake?: boolean },
): LLMBackend {
  if (opts?.forceFake && process.env.NODE_ENV !== 'production') {
    return new FakeLLMBackend();
  }
  if (settings.backend === 'library') {
    return new LibraryOnlyBackend();
  }
  if (settings.backend === 'direct') {
    return new OpenAICompatBackend(
      'direct',
      settings.directUrl,
      settings.directModel,
      settings.thinkFirst,
    );
  }
  if (settings.backend === 'proxy') {
    return new OpenAICompatBackend(
      'proxy',
      '/api/llm',
      settings.directModel,
      settings.thinkFirst,
    );
  }
  return new WebLLMBackend(settings.webllmModel, undefined, settings.thinkFirst);
}

export function loadLLMSettings(): LLMSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_LLM_SETTINGS };
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      const host = window.location.hostname;
      const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
      if (!isLocal) {
        return { ...DEFAULT_LLM_SETTINGS, backend: 'library' };
      }
      return { ...DEFAULT_LLM_SETTINGS };
    }
    return { ...DEFAULT_LLM_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_LLM_SETTINGS };
  }
}

export function saveLLMSettings(settings: LLMSettings): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}
