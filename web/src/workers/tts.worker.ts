/// <reference lib="webworker" />

import { KokoroTTS } from 'kokoro-js';

const TTS_MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';

let ttsPromise: Promise<KokoroTTS> | null = null;

function getTts(): Promise<KokoroTTS> {
  if (!ttsPromise) {
    // Run Kokoro on WASM q8 by default so it never fights WebLLM for GPU VRAM
    ttsPromise = KokoroTTS.from_pretrained(TTS_MODEL, {
      dtype: 'q8',
      device: 'wasm',
    });
  }
  return ttsPromise;
}

self.addEventListener('message', async (ev: MessageEvent) => {
  const { id, type, text, voice } = ev.data as {
    id: number;
    type: 'speak' | 'warmup';
    text?: string;
    voice?: string;
  };
  try {
    const tts = await getTts();
    if (type === 'warmup') {
      self.postMessage({ id, ok: true });
      return;
    }
    const audio = await tts.generate(text ?? '', {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      voice: (voice || 'bm_george') as any,
    });
    const rawAudio = Array.isArray(audio.audio)
      ? (audio.audio[0] ?? new Float32Array(0))
      : audio.audio;
    const samples = new Float32Array(rawAudio);
    self.postMessage(
      { id, ok: true, samples, sampleRate: audio.sampling_rate || 24000 },
      [samples.buffer],
    );
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
