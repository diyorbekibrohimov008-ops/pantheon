'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '@/components/AppShell';
import {
  deviceStatus,
  downloadLibrary,
  downloadRouter,
  loadIndex,
  removeLibrary,
  type DeviceLibraryRecord,
  type LibraryIndex,
} from '@/lib/library/loader';
import { loadLLMSettings } from '@/lib/llm';
import {
  formatBytes,
  prefetchModels,
  requestPersistentStorage,
  storageInfo,
} from '@/lib/offline/manager';
import { planSync, runSync } from '@/lib/offline/sync';
import { getPersona } from '@/lib/personas/registry';

export default function OfflinePage() {
  const [index, setIndex] = useState<LibraryIndex | null>(null);
  const [device, setDevice] = useState<Record<string, DeviceLibraryRecord>>({});
  const [storage, setStorage] = useState({ usage: 0, quota: 0, persisted: false });
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [modelProgress, setModelProgress] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  async function refresh() {
    const [dev, st] = await Promise.all([deviceStatus(), storageInfo()]);
    setDevice(dev);
    setStorage(st);
    try {
      const idx = await loadIndex();
      setIndex(idx);
    } catch {
      // Offline: rely on device records
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function handleDownloadAll() {
    if (!index || busy) return;
    setBusy(true);
    abortRef.current = new AbortController();
    await requestPersistentStorage();
    setProgress('Caching router index…');
    await downloadRouter().catch(() => {});

    const plan = planSync(index, device, 'all');
    if (plan.download.length + plan.update.length + plan.remove.length === 0) {
      setProgress('Every available library is already up to date on this device.');
      setBusy(false);
      return;
    }

    const res = await runSync(
      plan,
      index,
      (id, done, total) => {
        setProgress(`Downloading ${id} (${done} of ${total})…`);
      },
      abortRef.current.signal,
    );
    setProgress(
      res.failed.length === 0
        ? `All ${plan.download.length + plan.update.length} libraries saved locally for offline use.`
        : `Completed with ${res.failed.length} failed: ${res.failed.join(', ')}`,
    );
    setBusy(false);
    await refresh();
  }

  async function handleRemoveAll() {
    if (busy) return;
    setBusy(true);
    for (const id of Object.keys(device)) {
      await removeLibrary(id);
    }
    setProgress('Removed all local libraries from this device.');
    setBusy(false);
    await refresh();
  }

  async function handleSingleDownload(id: string) {
    if (!index || busy) return;
    const entry = index.personas[id];
    if (!entry) return;
    setBusy(true);
    setProgress(`Downloading ${id}…`);
    try {
      await requestPersistentStorage();
      await downloadLibrary(id, entry.version);
      setProgress(`${id} saved locally.`);
    } catch (err) {
      setProgress(`Could not download ${id}: ${err instanceof Error ? err.message : String(err)}`);
    }
    setBusy(false);
    await refresh();
  }

  async function handleSingleRemove(id: string) {
    if (busy) return;
    setBusy(true);
    await removeLibrary(id);
    setProgress(`Removed ${id} from local storage.`);
    setBusy(false);
    await refresh();
  }

  async function handlePrefetchModels(which: { llm: boolean; embed: boolean; stt: boolean; tts: boolean }) {
    setBusy(true);
    try {
      await prefetchModels(which, loadLLMSettings(), (label, frac) => {
        setModelProgress(`${label} (${Math.round(frac * 100)}%)`);
      });
    } catch (err) {
      setModelProgress(`Model cache error: ${err instanceof Error ? err.message : String(err)}`);
    }
    setBusy(false);
    await refresh();
  }

  const allIds = Array.from(
    new Set([...Object.keys(index?.personas ?? {}), ...Object.keys(device)]),
  )
    .filter((id) => {
      if (!filter.trim()) return true;
      const p = getPersona(id);
      const hay = `${id} ${p?.name ?? ''} ${p?.fields.join(' ') ?? ''}`.toLowerCase();
      return hay.includes(filter.toLowerCase());
    })
    .sort();

  const totalRemoteBytes = index
    ? Object.values(index.personas).reduce((sum, x) => sum + x.bytes, 0)
    : 0;
  const localCount = Object.keys(device).length;
  const totalCount = index ? Object.keys(index.personas).length : localCount;

  return (
    <AppShell>
      <main className="px-6 py-10 flex-1">
        <div className="max-w-5xl mx-auto space-y-8">
          <header className="flex flex-wrap items-baseline justify-between gap-4 border-b border-rule pb-6">
            <div>
              <Link href="/library" className="text-xs text-muted hover:text-ink transition-colors">
                ← Back to Library
              </Link>
              <h1 className="font-serif text-3xl text-ink mt-2">
                Libraries on this device
              </h1>
              <p className="text-sm text-muted mt-1 max-w-[68ch]">
                Each thinker’s library is stored in its own local bucket on your device so
                Pantheon runs completely offline without calling the network.
              </p>
            </div>
            <div className="text-right text-xs text-muted space-y-1">
              <div>
                {localCount} of {totalCount} libraries stored locally
              </div>
              <div>
                Browser storage used: {formatBytes(storage.usage)}
                {storage.quota > 0 ? ` of ${formatBytes(storage.quota)}` : ''}
              </div>
              <div>
                Persistence: {storage.persisted ? 'Granted' : 'Requested on download'}
              </div>
            </div>
          </header>

          <section className="rounded-2xl folio-card bg-surface border border-rule p-6 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={busy || !index}
                onClick={handleDownloadAll}
                className="rounded-full px-4 py-2 bg-brass text-brass-fg text-sm font-medium hover:bg-brass-hover disabled:opacity-50 transition-colors"
              >
                Download all libraries ({formatBytes(totalRemoteBytes)})
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void refresh()}
                className="rounded-full px-4 py-2 border border-rule text-sm text-ink hover:border-brass transition-colors"
              >
                Check for updates
              </button>
              <button
                type="button"
                disabled={busy || localCount === 0}
                onClick={handleRemoveAll}
                className="rounded-full px-4 py-2 border border-rule text-sm text-muted hover:text-brass disabled:opacity-40 transition-colors"
              >
                Remove all
              </button>
              {busy && (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="rounded-full px-3 py-2 text-xs text-brass border border-brass/50"
                >
                  Stop
                </button>
              )}
            </div>
            {progress && <p className="text-sm text-brass">{progress}</p>}
          </section>

          <section className="rounded-2xl folio-card bg-surface border border-rule p-6 space-y-4">
            <h2 className="font-serif text-xl text-ink">On-device AI models</h2>
            <p className="text-sm text-muted max-w-[68ch]">
              Pre-cache the browser models before going offline. WebLLM (~1–5 GB) handles
              browser GPU replies; the embedder (~33 MB), Whisper (~75 MB), and Kokoro
              (~85 MB) power search, routing, and voice.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  handlePrefetchModels({ llm: false, embed: true, stt: true, tts: true })
                }
                className="rounded-full px-4 py-2 border border-brass text-sm text-brass hover:bg-brass/10 disabled:opacity-50 transition-colors"
              >
                Cache search &amp; voice models (~195 MB)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  handlePrefetchModels({ llm: true, embed: false, stt: false, tts: false })
                }
                className="rounded-full px-4 py-2 border border-rule text-sm text-ink hover:border-brass disabled:opacity-50 transition-colors"
              >
                Cache browser language model
              </button>
            </div>
            {modelProgress && <p className="text-sm text-brass">{modelProgress}</p>}
          </section>

          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-serif text-xl text-ink">
                Dedicated persona libraries ({allIds.length})
              </h2>
              <input
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter thinkers or fields…"
                className="rounded-full bg-elevated border border-rule px-4 py-1.5 text-sm text-ink placeholder:text-muted/70 w-64 focus:outline-none focus:border-brass"
              />
            </div>

            <div className="rounded-2xl overflow-hidden border border-rule divide-y divide-rule">
              {allIds.map((id) => {
                const p = getPersona(id);
                const remote = index?.personas[id];
                const local = device[id];
                const needsUpdate = Boolean(local && remote && local.version !== remote.version);

                return (
                  <div
                    key={id}
                    className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 bg-surface/70"
                  >
                    <div>
                      <div className="font-serif text-base text-ink">
                        {p?.name ?? id}
                      </div>
                      <div className="text-xs text-muted">
                        {remote ? `${remote.words.toLocaleString()} words` : 'Local copy'}
                        {remote ? ` · ${formatBytes(remote.bytes)}` : local ? ` · ${formatBytes(local.bytes)}` : ''}
                        {remote?.status === 'small' ? ' · Small library' : ''}
                        {local ? ` · Saved (${local.version})` : ' · Not downloaded'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {(!local || needsUpdate) && remote && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleSingleDownload(id)}
                          className="rounded-full px-3 py-1 text-xs border border-brass text-brass hover:bg-brass/10 disabled:opacity-40 transition-colors"
                        >
                          {needsUpdate ? 'Update' : 'Download'}
                        </button>
                      )}
                      {local && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleSingleRemove(id)}
                          className="rounded-full px-3 py-1 text-xs border border-rule text-muted hover:text-brass disabled:opacity-40 transition-colors"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {allIds.length === 0 && (
                <div className="p-6 text-sm text-muted">
                  No built libraries found yet. Run the corpus pipeline to populate libraries.
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </AppShell>
  );
}
