import {
  deviceStatus,
  downloadRouter,
  loadIndex,
  type LibraryIndex,
} from '../library/loader';
import { createBackend, type LLMSettings } from '../llm';
import { warmupEmbedder } from '../rag/embedder';
import { warmupVoiceWorkers } from '../voice/session';
import { planSync, runSync } from './sync';

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function storageInfo(): Promise<{
  usage: number;
  quota: number;
  persisted: boolean;
}> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return { usage: 0, quota: 0, persisted: false };
  }
  const [est, persisted] = await Promise.all([
    navigator.storage.estimate().catch(() => ({ usage: 0, quota: 0 })),
    navigator.storage.persisted?.().catch(() => false) ?? Promise.resolve(false),
  ]);
  return {
    usage: est.usage ?? 0,
    quota: est.quota ?? 0,
    persisted: Boolean(persisted),
  };
}

export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch(() => {
    // Non-fatal in dev or restricted contexts
  });
}

export async function prefetchModels(
  which: { llm: boolean; embed: boolean; stt: boolean; tts: boolean },
  settings: LLMSettings,
  onProgress: (label: string, frac: number) => void,
): Promise<void> {
  await requestPersistentStorage();

  if (which.embed) {
    onProgress('Downloading embedding model (bge-small-en-v1.5)…', 0.1);
    await warmupEmbedder();
    onProgress('Embedding model cached on device', 0.25);
  }
  if (which.stt) {
    onProgress('Downloading speech recognizer (Whisper base.en)…', 0.35);
    await warmupVoiceWorkers({ stt: true, tts: false });
    onProgress('Whisper cached on device', 0.5);
  }
  if (which.tts) {
    onProgress('Downloading voice synthesizer (Kokoro-82M)…', 0.6);
    await warmupVoiceWorkers({ stt: false, tts: true });
    onProgress('Kokoro voice cached on device', 0.75);
  }
  if (which.llm) {
    onProgress(`Downloading language model (${settings.webllmModel})…`, 0.8);
    const backend = createBackend({ ...settings, backend: 'webllm' });
    await backend.init((frac, text) => {
      onProgress(text || 'Caching language model…', 0.8 + frac * 0.2);
    });
  }
  onProgress('Selected models are ready offline', 1);
}

export async function autoSyncDownloaded(): Promise<{
  index: LibraryIndex | null;
  updated: number;
  availableNew: number;
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { index: null, updated: 0, availableNew: 0 };
  }
  try {
    const [index, device] = await Promise.all([loadIndex(), deviceStatus()]);
    await downloadRouter().catch(() => {});

    const updatePlan = planSync(index, device, 'all-downloaded');
    if (updatePlan.update.length > 0 || updatePlan.remove.length > 0) {
      await runSync(updatePlan, index, () => {});
    }

    const fullPlan = planSync(index, device, 'all');
    return {
      index,
      updated: updatePlan.update.length,
      availableNew: fullPlan.download.length,
    };
  } catch {
    return { index: null, updated: 0, availableNew: 0 };
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
