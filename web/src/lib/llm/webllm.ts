import {
  BackendUnavailableError,
  ThinkStreamFilter,
  applyThinkControl,
  type ChatMessage,
  type GenerateOptions,
  type LLMBackend,
} from './types';

type GpuProvider = () => { requestAdapter?: () => Promise<unknown> } | undefined;

const defaultGpuProvider: GpuProvider = () => {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<unknown> } }).gpu;
};

export class WebLLMBackend implements LLMBackend {
  public readonly id = 'webllm' as const;
  public lastReasoning = '';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private engine: any = null;
  private loadedModel: string | null = null;

  constructor(
    private readonly modelId: string,
    private readonly getGpu: GpuProvider = defaultGpuProvider,
    private readonly thinkFirst: boolean = false,
  ) {}

  async init(onProgress: (frac: number, text: string) => void): Promise<void> {
    const gpu = this.getGpu();
    if (!gpu || typeof gpu.requestAdapter !== 'function') {
      throw new BackendUnavailableError(
        'WebGPU is not available in this browser. Switch to Local Ollama or a Remote Oracle server in Settings, or open Pantheon in Chrome/Edge on a GPU device.',
      );
    }
    const adapter = await gpu.requestAdapter().catch(() => null);
    if (!adapter) {
      throw new BackendUnavailableError(
        'No compatible GPU adapter was found for WebGPU. Try the smaller 3B–4B model or switch to Local Ollama in Settings.',
      );
    }

    if (this.engine && this.loadedModel === this.modelId) {
      onProgress(1, 'Model ready');
      return;
    }

    const webllm = await import('@mlc-ai/web-llm');
    const availableIds = new Set(
      (webllm.prebuiltAppConfig?.model_list ?? []).map((m: { model_id: string }) => m.model_id),
    );
    let chosenModel = this.modelId;
    if (availableIds.size > 0 && !availableIds.has(chosenModel)) {
      const fallbacks = [
        'Qwen3-8B-q4f16_1-MLC',
        'Llama-3.1-8B-Instruct-q4f16_1-MLC',
        'Qwen3-4B-q4f16_1-MLC',
        'Llama-3.2-3B-Instruct-q4f16_1-MLC',
      ];
      const match = fallbacks.find((id) => availableIds.has(id));
      if (match) chosenModel = match;
    }

    try {
      const worker = new Worker(
        new URL('../../workers/webllm.worker.ts', import.meta.url),
        { type: 'module' },
      );
      this.engine = await webllm.CreateWebWorkerMLCEngine(worker, chosenModel, {
        initProgressCallback: (report: { progress: number; text: string }) => {
          onProgress(report.progress ?? 0, report.text ?? 'Loading model...');
        },
        appConfig: webllm.prebuiltAppConfig,
      });
      this.loadedModel = chosenModel;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new BackendUnavailableError(
        `Could not load ${chosenModel} on WebGPU (${msg}). Try a smaller 4B model or switch to Local Ollama in Settings.`,
      );
    }
  }

  async generate(messages: ChatMessage[], opts: GenerateOptions): Promise<string> {
    if (!this.engine) {
      await this.init(() => {});
    }
    if (opts.signal?.aborted) {
      throw new Error('Generation aborted');
    }

    const prepared = applyThinkControl(messages, this.loadedModel || this.modelId, this.thinkFirst);
    this.lastReasoning = '';
    const filter = new ThinkStreamFilter();

    const chunks = await this.engine.chat.completions.create({
      messages: prepared,
      max_tokens: opts.maxTokens,
      temperature: opts.temperature,
      stream: true,
    });

    for await (const part of chunks) {
      if (opts.signal?.aborted) {
        if (typeof this.engine.interruptGenerate === 'function') {
          this.engine.interruptGenerate();
        }
        throw new Error('Generation aborted');
      }
      const delta = part?.choices?.[0]?.delta?.content ?? '';
      if (delta) {
        filter.push(delta, opts.onToken);
      }
    }

    filter.flush(opts.onToken);
    this.lastReasoning = filter.reasoning.trim();
    return filter.visible.trim();
  }
}
