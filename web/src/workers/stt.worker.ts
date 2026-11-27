/// <reference lib="webworker" />

import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;

const STT_MODEL = 'onnx-community/whisper-base.en';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let asrPromise: Promise<any> | null = null;

async function getAsr() {
  if (!asrPromise) {
    const hasGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
    asrPromise = pipeline('automatic-speech-recognition', STT_MODEL, {
      device: hasGpu ? 'webgpu' : 'wasm',
      dtype: 'q8',
    }).catch(() =>
      pipeline('automatic-speech-recognition', STT_MODEL, {
        device: 'wasm',
        dtype: 'q8',
      }),
    );
  }
  return asrPromise;
}

self.addEventListener('message', async (ev: MessageEvent) => {
  const { id, type, audio } = ev.data as {
    id: number;
    type: 'transcribe' | 'warmup';
    audio?: Float32Array;
  };
  try {
    const asr = await getAsr();
    if (type === 'warmup') {
      self.postMessage({ id, ok: true, text: '' });
      return;
    }
    const result = await asr(audio ?? new Float32Array(0));
    const text = typeof result?.text === 'string' ? result.text.trim() : '';
    self.postMessage({ id, ok: true, text });
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
