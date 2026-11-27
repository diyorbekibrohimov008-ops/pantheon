import { splitSentences } from './sentences';

export type VoiceState = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking';
export type VoiceMode = 'handsfree' | 'ptt';

type VoiceEventMap = {
  state: VoiceState;
  mode: VoiceMode;
  status: string | null;
  transcript: string;
  error: string;
  bargein: void;
};

export interface VoiceSessionDeps {
  requestMic?: () => Promise<MediaStream>;
  transcribe?: (audio: Float32Array) => Promise<string>;
  speak?: (sentence: string, voiceId: string, signal: AbortSignal) => Promise<void>;
  /** Optional custom hands-free starter for unit tests. */
  startHandsFreeCapture?: (
    stream: MediaStream,
    handlers: {
      onSpeechStart: () => void;
      onSpeechEnd: (pcm16k: Float32Array) => void;
    },
  ) => Promise<() => void>;
}

const TARGET_SAMPLE_RATE = 16000;

/**
 * Linear-interpolated resampler converting arbitrary browser AudioContext sample rates
 * (typically 44.1 kHz or 48 kHz on Windows laptops) to Whisper's required 16 kHz mono PCM.
 */
export function resampleTo16k(input: Float32Array, inputRate: number): Float32Array {
  if (input.length === 0) return new Float32Array(0);
  if (!Number.isFinite(inputRate) || inputRate <= 0 || Math.abs(inputRate - TARGET_SAMPLE_RATE) < 1) {
    return new Float32Array(input);
  }
  const ratio = inputRate / TARGET_SAMPLE_RATE;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = input[Math.min(idx, input.length - 1)];
    const b = input[Math.min(idx + 1, input.length - 1)];
    out[i] = a + (b - a) * frac;
  }
  return out;
}

export function computeRms(frame: Float32Array): number {
  if (frame.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < frame.length; i++) {
    const v = frame[i];
    sum += v * v;
  }
  return Math.sqrt(sum / frame.length);
}

function concatFloat32(chunks: Float32Array[]): Float32Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const merged = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

let sttWorker: Worker | null = null;
let ttsWorker: Worker | null = null;
let rpcCounter = 1;

function callWorker<T>(
  w: Worker,
  payload: Record<string, unknown>,
  transfer?: Transferable[],
): Promise<T> {
  const id = rpcCounter++;
  return new Promise<T>((resolve, reject) => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.data?.id !== id) return;
      cleanup();
      if (ev.data.ok) {
        resolve(ev.data as T);
      } else {
        reject(new Error(ev.data.error || 'Worker failed'));
      }
    };
    const onError = (ev: ErrorEvent) => {
      cleanup();
      reject(new Error(ev.message || 'Voice worker failed to load'));
    };
    const cleanup = () => {
      w.removeEventListener('message', onMessage);
      w.removeEventListener('error', onError);
    };
    w.addEventListener('message', onMessage);
    w.addEventListener('error', onError);
    w.postMessage({ ...payload, id }, transfer ?? []);
  });
}

function getSttWorker(): Worker {
  if (!sttWorker) {
    sttWorker = new Worker(new URL('../../workers/stt.worker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return sttWorker;
}

function getTtsWorker(): Worker {
  if (!ttsWorker) {
    ttsWorker = new Worker(new URL('../../workers/tts.worker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return ttsWorker;
}

export async function warmupVoiceWorkers(which: { stt: boolean; tts: boolean }): Promise<void> {
  if (typeof Worker === 'undefined') return;
  const tasks: Promise<unknown>[] = [];
  if (which.stt) tasks.push(callWorker(getSttWorker(), { type: 'warmup' }));
  if (which.tts) tasks.push(callWorker(getTtsWorker(), { type: 'warmup' }));
  await Promise.all(tasks);
}

export class VoiceSession {
  public state: VoiceState = 'idle';
  public mode: VoiceMode = 'handsfree';

  private listeners: Record<string, Set<(val: unknown) => void>> = {};
  private stream: MediaStream | null = null;
  private stopHandsFreeFn: (() => void) | null = null;
  private audioCtx: AudioContext | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private pttChunks: Float32Array[] = [];
  private pttSource: MediaStreamAudioSourceNode | null = null;
  private pttProcessor: ScriptProcessorNode | null = null;
  private pttMute: GainNode | null = null;
  private pttSampleRate = TARGET_SAMPLE_RATE;
  private ttsQueue: { text: string; voice: string }[] = [];
  private ttsRunning = false;
  private ttsBuffer = '';
  private speakAbort: AbortController | null = null;
  private useBrowserTtsFallback = false;

  constructor(private readonly deps: VoiceSessionDeps = {}) {}

  on<K extends keyof VoiceEventMap>(event: K, cb: (val: VoiceEventMap[K]) => void): () => void {
    let set = this.listeners[event];
    if (!set) {
      set = new Set();
      this.listeners[event] = set;
    }
    const wrapped = cb as (val: unknown) => void;
    set.add(wrapped);
    return () => set?.delete(wrapped);
  }

  private emit<K extends keyof VoiceEventMap>(event: K, val: VoiceEventMap[K]): void {
    this.listeners[event]?.forEach((cb) => cb(val));
  }

  private setState(next: VoiceState): void {
    this.state = next;
    this.emit('state', next);
  }

  private setModeInternal(next: VoiceMode): void {
    this.mode = next;
    this.emit('mode', next);
  }

  private async ensureAudioContext(): Promise<AudioContext> {
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      this.audioCtx = new AudioContext();
    }
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  async setMode(nextMode: VoiceMode): Promise<void> {
    if (this.mode === nextMode && (this.state === 'idle' || nextMode === 'ptt' || this.stopHandsFreeFn)) {
      this.setModeInternal(nextMode);
      return;
    }
    this.setModeInternal(nextMode);
    if (this.state === 'idle' || !this.stream) return;

    if (nextMode === 'handsfree') {
      this.teardownPttNodes();
      await this.startHandsFree();
    } else {
      this.teardownHandsFree();
      this.setState('listening');
    }
  }

  async start(): Promise<void> {
    if (this.state !== 'idle') return;
    try {
      const requestMic =
        this.deps.requestMic ??
        (async () => {
          if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
            throw new Error('Microphone API unavailable in this browser.');
          }
          return navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          });
        });
      this.stream = await requestMic();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.emit(
        'error',
        `Microphone access unavailable (${msg}). Voice mode is off; text chat remains active.`,
      );
      this.setState('idle');
      return;
    }

    // Warm up local Whisper STT worker silently in the background when running in browser
    if (!this.deps.transcribe && typeof Worker !== 'undefined') {
      this.emit('status', 'Preparing local Whisper speech model…');
      void callWorker(getSttWorker(), { type: 'warmup' })
        .then(() => {
          if (this.state !== 'idle') this.emit('status', null);
        })
        .catch(() => {
          if (this.state !== 'idle') this.emit('status', null);
        });
    }

    if (this.mode === 'handsfree') {
      await this.startHandsFree();
    } else {
      this.setState('listening');
    }
  }

  private teardownHandsFree(): void {
    if (this.stopHandsFreeFn) {
      try {
        this.stopHandsFreeFn();
      } catch {
        // ignore
      }
      this.stopHandsFreeFn = null;
    }
  }

  private teardownPttNodes(): void {
    try {
      this.pttSource?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.pttProcessor?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.pttMute?.disconnect();
    } catch {
      // ignore
    }
    this.pttSource = null;
    this.pttProcessor = null;
    this.pttMute = null;
  }

  /**
   * Built-in zero-CDN Web Audio RMS voice activity detector.
   * Works 100% locally and offline without external Silero/worklet assets.
   */
  private async startHandsFree(): Promise<void> {
    this.teardownHandsFree();
    if (!this.stream) return;

    const handlers = {
      onSpeechStart: () => {
        if (this.state === 'speaking' || this.state === 'thinking') {
          this.bargeIn();
        }
      },
      onSpeechEnd: (audio16k: Float32Array) => {
        void this.handleAudioSegment(audio16k);
      },
    };

    try {
      if (this.deps.startHandsFreeCapture) {
        this.stopHandsFreeFn = await this.deps.startHandsFreeCapture(this.stream, handlers);
        this.setState('listening');
        return;
      }

      const ctx = await this.ensureAudioContext();
      const sampleRate = ctx.sampleRate || 48000;
      const source = ctx.createMediaStreamSource(this.stream);
      const processor = ctx.createScriptProcessor(2048, 1, 1);
      const mute = ctx.createGain();
      mute.gain.value = 0;

      const frameMs = (2048 / sampleRate) * 1000;
      const preRollFrames = Math.max(3, Math.ceil(350 / frameMs));
      const silenceHangoverMs = 850;
      const minSpeechMs = 280;
      const maxUtteranceMs = 20_000;

      let noiseFloor = 0.008;
      let speechActive = false;
      let consecutiveAbove = 0;
      let speechMs = 0;
      let silenceMs = 0;
      const preRoll: Float32Array[] = [];
      let utteranceChunks: Float32Array[] = [];

      processor.onaudioprocess = (ev) => {
        if (this.state === 'idle' || this.state === 'transcribing') return;
        const raw = new Float32Array(ev.inputBuffer.getChannelData(0));
        const rms = computeRms(raw);

        const isSpeakingOut = this.state === 'speaking';
        const startThreshold = isSpeakingOut
          ? Math.max(0.045, noiseFloor * 4.0)
          : Math.max(0.018, noiseFloor * 2.6);
        const keepThreshold = Math.max(0.012, noiseFloor * 1.8);

        if (!speechActive) {
          preRoll.push(raw);
          if (preRoll.length > preRollFrames) preRoll.shift();

          if (rms >= startThreshold) {
            consecutiveAbove++;
            if (consecutiveAbove >= 2) {
              speechActive = true;
              speechMs = frameMs * 2;
              silenceMs = 0;
              utteranceChunks = [...preRoll];
              preRoll.length = 0;
              handlers.onSpeechStart();
            }
          } else {
            consecutiveAbove = 0;
            // Slowly track ambient noise floor when quiet
            noiseFloor = noiseFloor * 0.96 + Math.min(rms, 0.03) * 0.04;
          }
          return;
        }

        utteranceChunks.push(raw);
        speechMs += frameMs;
        if (rms >= keepThreshold) {
          silenceMs = 0;
        } else {
          silenceMs += frameMs;
        }

        if (silenceMs >= silenceHangoverMs || speechMs >= maxUtteranceMs) {
          const captured = utteranceChunks;
          const totalSpeechMs = speechMs - silenceMs;
          speechActive = false;
          consecutiveAbove = 0;
          speechMs = 0;
          silenceMs = 0;
          utteranceChunks = [];

          if (totalSpeechMs >= minSpeechMs) {
            const merged = concatFloat32(captured);
            const pcm16k = resampleTo16k(merged, sampleRate);
            if (pcm16k.length >= 3200) {
              handlers.onSpeechEnd(pcm16k);
            }
          }
        }
      };

      source.connect(processor);
      processor.connect(mute);
      mute.connect(ctx.destination);

      this.stopHandsFreeFn = () => {
        try {
          source.disconnect();
        } catch {
          // ignore
        }
        try {
          processor.disconnect();
        } catch {
          // ignore
        }
        try {
          mute.disconnect();
        } catch {
          // ignore
        }
      };
      this.setState('listening');
    } catch (err) {
      this.emit(
        'error',
        `Hands-free microphone capture failed (${err instanceof Error ? err.message : String(err)}). Switched to push-to-talk.`,
      );
      this.setModeInternal('ptt');
      this.setState('listening');
    }
  }

  async startPushToTalk(): Promise<void> {
    if (!this.stream) return;
    if (this.state === 'speaking' || this.state === 'thinking') {
      this.bargeIn();
    }
    this.teardownPttNodes();
    this.pttChunks = [];
    try {
      const ctx = await this.ensureAudioContext();
      this.pttSampleRate = ctx.sampleRate || 48000;
      const src = ctx.createMediaStreamSource(this.stream);
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      const mute = ctx.createGain();
      mute.gain.value = 0;
      proc.onaudioprocess = (ev) => {
        this.pttChunks.push(new Float32Array(ev.inputBuffer.getChannelData(0)));
      };
      src.connect(proc);
      proc.connect(mute);
      mute.connect(ctx.destination);
      this.pttSource = src;
      this.pttProcessor = proc;
      this.pttMute = mute;
      this.setState('listening');
    } catch (err) {
      this.emit(
        'error',
        `Push-to-talk audio error: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async stopPushToTalk(): Promise<void> {
    this.teardownPttNodes();
    const merged = concatFloat32(this.pttChunks);
    this.pttChunks = [];
    const pcm16k = resampleTo16k(merged, this.pttSampleRate);
    if (pcm16k.length < 1600) return;
    await this.handleAudioSegment(pcm16k);
  }

  private async handleAudioSegment(audio: Float32Array): Promise<void> {
    this.setState('transcribing');
    try {
      const transcribe =
        this.deps.transcribe ??
        (async (pcm: Float32Array) => {
          const copy = new Float32Array(pcm);
          const res = await callWorker<{ text: string }>(
            getSttWorker(),
            { type: 'transcribe', audio: copy },
            [copy.buffer],
          );
          return res.text;
        });
      const text = (await transcribe(audio)).trim();
      this.emit('status', null);
      if (!text) {
        if (this.state !== 'idle') this.setState('listening');
        return;
      }
      if (this.state === 'idle') return;
      this.setState('thinking');
      this.emit('transcript', text);
    } catch (err) {
      this.emit('status', null);
      this.emit(
        'error',
        `Transcription error: ${err instanceof Error ? err.message : String(err)}`,
      );
      if (this.state !== 'idle') this.setState('listening');
    }
  }

  pushAssistantToken(token: string, voiceId: string): void {
    this.ttsBuffer += token;
    const { complete, rest } = splitSentences(this.ttsBuffer);
    this.ttsBuffer = rest;
    for (const s of complete) {
      this.enqueueSentence(s, voiceId);
    }
  }

  flushAssistantSpeech(voiceId: string): void {
    const tail = this.ttsBuffer.trim();
    this.ttsBuffer = '';
    if (tail) {
      this.enqueueSentence(tail, voiceId);
    } else if (!this.ttsRunning && this.state === 'thinking') {
      this.setState('listening');
    }
  }

  private enqueueSentence(text: string, voice: string): void {
    this.ttsQueue.push({ text, voice });
    if (!this.ttsRunning) {
      void this.drainTtsQueue();
    }
  }

  private async drainTtsQueue(): Promise<void> {
    this.ttsRunning = true;
    this.speakAbort = new AbortController();
    const signal = this.speakAbort.signal;
    this.setState('speaking');

    while (this.ttsQueue.length > 0 && !signal.aborted) {
      const next = this.ttsQueue.shift()!;
      try {
        if (this.deps.speak) {
          await this.deps.speak(next.text, next.voice, signal);
        } else if (this.useBrowserTtsFallback) {
          await this.speakViaBrowserSynthesis(next.text, signal);
        } else {
          try {
            await this.speakViaKokoro(next.text, next.voice, signal);
          } catch (kokoroErr) {
            if (signal.aborted) break;
            if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
              this.useBrowserTtsFallback = true;
              this.emit('status', 'Using system voice (local Kokoro unavailable)');
              await this.speakViaBrowserSynthesis(next.text, signal);
            } else {
              throw kokoroErr;
            }
          }
        }
      } catch (err) {
        if (!signal.aborted) {
          this.emit(
            'error',
            `Speech playback error: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
        break;
      }
    }

    this.ttsRunning = false;
    if (this.state !== 'idle') {
      this.setState('listening');
    }
  }

  private async speakViaBrowserSynthesis(text: string, signal: AbortSignal): Promise<void> {
    if (signal.aborted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    await new Promise<void>((resolve) => {
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.0;
      const cleanup = () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      };
      const onAbort = () => {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
        cleanup();
      };
      signal.addEventListener('abort', onAbort, { once: true });
      utter.onend = cleanup;
      utter.onerror = cleanup;
      window.speechSynthesis.speak(utter);
    });
  }

  private async speakViaKokoro(text: string, voice: string, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    const res = await callWorker<{ samples: Float32Array; sampleRate: number }>(
      getTtsWorker(),
      { type: 'speak', text, voice },
    );
    if (signal.aborted) return;

    const ctx = await this.ensureAudioContext();
    const buf = ctx.createBuffer(1, res.samples.length, res.sampleRate);
    buf.getChannelData(0).set(res.samples);

    await new Promise<void>((resolve) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      this.activeSource = src;
      const onAbort = () => {
        try {
          src.stop();
        } catch {
          // ignore
        }
        resolve();
      };
      signal.addEventListener('abort', onAbort, { once: true });
      src.onended = () => {
        signal.removeEventListener('abort', onAbort);
        if (this.activeSource === src) this.activeSource = null;
        resolve();
      };
      src.start();
    });
  }

  bargeIn(): void {
    this.ttsQueue = [];
    this.ttsBuffer = '';
    this.speakAbort?.abort();
    if (this.activeSource) {
      try {
        this.activeSource.stop();
      } catch {
        // ignore
      }
      this.activeSource = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    this.emit('bargein', undefined);
    if (this.state !== 'idle') {
      this.setState('listening');
    }
  }

  stop(): void {
    this.bargeIn();
    this.teardownHandsFree();
    this.teardownPttNodes();
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.emit('status', null);
    this.setState('idle');
  }
}
