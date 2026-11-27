/// <reference lib="webworker" />

import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
}

const MODEL_ID = 'Xenova/bge-small-en-v1.5';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let extractorPromise: Promise<any> | null = null;

async function getExtractor() {
  if (!extractorPromise) {
    const hasGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
    extractorPromise = pipeline('feature-extraction', MODEL_ID, {
      device: hasGpu ? 'webgpu' : 'wasm',
      dtype: 'q8',
    }).catch(() =>
      pipeline('feature-extraction', MODEL_ID, {
        device: 'wasm',
        dtype: 'q8',
      }),
    );
  }
  return extractorPromise;
}

self.addEventListener('message', async (ev: MessageEvent) => {
  const { id, type, text } = ev.data as {
    id: number;
    type: 'embed' | 'warmup';
    text?: string;
  };
  try {
    const extractor = await getExtractor();
    if (type === 'warmup') {
      self.postMessage({ id, ok: true });
      return;
    }
    const output = await extractor(text ?? '', {
      pooling: 'cls',
      normalize: true,
    });
    const vec = new Float32Array(output.data as Float32Array);
    self.postMessage({ id, ok: true, vector: vec }, [vec.buffer]);
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
