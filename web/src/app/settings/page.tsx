'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AppShell, notifyChatsChanged } from '@/components/AppShell';
import type { ArchiveSummary } from '@/lib/archive/vault';
import { store } from '@/lib/chat/store';
import {
  DEFAULT_LLM_SETTINGS,
  LOCAL_OLLAMA_MODELS,
  WEBLLM_MODELS,
  loadLLMSettings,
  saveLLMSettings,
  unloadOllamaModel,
  type LLMSettings,
} from '@/lib/llm';

export default function SettingsPage() {
  const [settings, setSettings] = useState<LLMSettings>(DEFAULT_LLM_SETTINGS);
  const [saved, setSaved] = useState(false);
  const [online, setOnline] = useState(true);
  const [archiveDir, setArchiveDir] = useState<string>('');
  const [archivedItems, setArchivedItems] = useState<ArchiveSummary[]>([]);
  const [archiveStatus, setArchiveStatus] = useState<string | null>(null);
  const [archiveBusy, setArchiveBusy] = useState(false);

  const loadArchive = useCallback(async () => {
    try {
      const res = await fetch('/api/archive', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { archiveDir: string; items: ArchiveSummary[] };
      setArchiveDir(data.archiveDir || '');
      setArchivedItems(data.items || []);
    } catch {
      // Offline or unavailable
    }
  }, []);

  useEffect(() => {
    setSettings(loadLLMSettings());
    setOnline(navigator.onLine);
    void loadArchive();
  }, [loadArchive]);

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const prev = loadLLMSettings();
    if (
      prev.backend === 'direct' &&
      prev.directModel &&
      (settings.backend !== 'direct' || settings.directModel !== prev.directModel)
    ) {
      void unloadOllamaModel(prev.directUrl, prev.directModel);
    }
    saveLLMSettings(settings);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  async function handleSyncArchiveNow() {
    setArchiveBusy(true);
    setArchiveStatus(null);
    const n = await store.syncAllToArchive(true);
    await loadArchive();
    setArchiveStatus(`Backed up ${n} active ${n === 1 ? 'chat' : 'chats'} to disk.`);
    setArchiveBusy(false);
  }

  async function handleRestoreChat(id: string) {
    setArchiveBusy(true);
    setArchiveStatus(null);
    const restored = await store.restoreFromArchive(id);
    if (restored) {
      notifyChatsChanged();
      await loadArchive();
      setArchiveStatus(`Restored “${restored.title}” back to your Chats sidebar.`);
    } else {
      setArchiveStatus('Could not restore chat from archive.');
    }
    setArchiveBusy(false);
  }

  const deletedCount = archivedItems.filter((item) => item.deletedFromApp).length;

  return (
    <AppShell>
      <main className="px-6 py-10 flex-1">
        <div className="max-w-2xl mx-auto space-y-10">
          <header className="border-b border-rule pb-6">
            <h1 className="font-serif text-3xl text-ink">Settings</h1>
            <p className="text-sm text-muted mt-1">
              Choose where the language model runs and manage your permanent local chat archive. Zero third-party API keys are used in any mode.
            </p>
          </header>

          <form onSubmit={handleSave} className="space-y-8">
            <fieldset className="space-y-3">
              <legend className="font-serif text-xl text-ink mb-2">
                Answer mode
              </legend>

              <label className="block rounded-2xl folio-card border border-rule bg-surface p-4 cursor-pointer hover:border-brass/60 transition-colors">
                <div className="flex items-center gap-3">
                  <input
                    type="radio"
                    name="backend"
                    checked={settings.backend === 'direct'}
                    onChange={() => setSettings({ ...settings, backend: 'direct' })}
                  />
                  <span className="font-medium text-ink">
                    Local Ollama on this laptop (Default — 100% private &amp; offline)
                  </span>
                </div>
                <p className="text-xs text-muted mt-1.5 pl-6">
                  Runs any Ollama model you download locally at 127.0.0.1:11434. Strictly 1 model stays in VRAM at a time; switching evicts the other automatically.
                </p>
              </label>

              <label className="block rounded-2xl folio-card border border-rule bg-surface p-4 cursor-pointer hover:border-brass/60 transition-colors">
                <div className="flex items-center gap-3">
                  <input
                    type="radio"
                    name="backend"
                    checked={settings.backend === 'webllm'}
                    onChange={() => setSettings({ ...settings, backend: 'webllm' })}
                  />
                  <span className="font-medium text-ink">
                    Browser WebGPU AI (optional browser-only fallback, works offline)
                  </span>
                </div>
                <p className="text-xs text-muted mt-1.5 pl-6">
                  Runs an open-weight conversational model inside Chrome/Edge via WebLLM when Ollama is unavailable.
                </p>
              </label>

              <label className="block rounded-2xl folio-card border border-rule bg-surface p-4 cursor-pointer hover:border-brass/60 transition-colors">
                <div className="flex items-center gap-3">
                  <input
                    type="radio"
                    name="backend"
                    checked={settings.backend === 'library'}
                    onChange={() => setSettings({ ...settings, backend: 'library' })}
                  />
                  <span className="font-medium text-ink">
                    Direct Library (Quotes only — zero AI model)
                  </span>
                </div>
                <p className="text-xs text-muted mt-1.5 pl-6">
                  Returns raw verbatim passages and citations directly from each thinker’s library with zero model usage.
                </p>
              </label>

              <label
                className={`block rounded-2xl folio-card border border-rule bg-surface p-4 ${
                  online ? 'cursor-pointer hover:border-brass/60 transition-colors' : 'opacity-50'
                }`}
              >
                <div className="flex items-center gap-3">
                  <input
                    type="radio"
                    name="backend"
                    disabled={!online}
                    checked={settings.backend === 'proxy'}
                    onChange={() => setSettings({ ...settings, backend: 'proxy' })}
                  />
                  <span className="font-medium text-ink">
                    Remote self-hosted server (Oracle VM proxy){!online ? ' — offline' : ''}
                  </span>
                </div>
                <p className="text-xs text-muted mt-1.5 pl-6">
                  Forwards through /api/llm to LLM_REMOTE_URL configured in your deployment environment.
                </p>
              </label>
            </fieldset>

            {settings.backend === 'webllm' && (
              <div className="space-y-2">
                <label htmlFor="webllm-model" className="block text-sm text-muted">
                  Browser model
                </label>
                <select
                  id="webllm-model"
                  value={settings.webllmModel}
                  onChange={(e) =>
                    setSettings({ ...settings, webllmModel: e.target.value })
                  }
                  className="w-full rounded-xl bg-elevated border border-rule px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:border-brass"
                >
                  {WEBLLM_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} (~{m.sizeGb} GB)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {settings.backend === 'direct' && (
              <div className="space-y-4">
                <div>
                  <label htmlFor="ollama-preset" className="block text-sm text-muted mb-1">
                    Installed local GPU model (strictly 1 loaded in VRAM at a time)
                  </label>
                  <select
                    id="ollama-preset"
                    value={
                      LOCAL_OLLAMA_MODELS.some((m) => m.id === settings.directModel)
                        ? settings.directModel
                        : '__custom__'
                    }
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') {
                        setSettings({ ...settings, directModel: e.target.value });
                      }
                    }}
                    className="w-full rounded-xl bg-elevated border border-rule px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:border-brass"
                  >
                    {LOCAL_OLLAMA_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                    <option value="__custom__">Custom Ollama model tag…</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="direct-model" className="block text-sm text-muted mb-1">
                    Model tag
                  </label>
                  <input
                    id="direct-model"
                    type="text"
                    value={settings.directModel}
                    onChange={(e) =>
                      setSettings({ ...settings, directModel: e.target.value })
                    }
                    className="w-full rounded-xl bg-elevated border border-rule px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:border-brass"
                  />
                </div>
                <div>
                  <label htmlFor="direct-url" className="block text-sm text-muted mb-1">
                    Local Ollama base URL
                  </label>
                  <input
                    id="direct-url"
                    type="url"
                    value={settings.directUrl}
                    onChange={(e) =>
                      setSettings({ ...settings, directUrl: e.target.value })
                    }
                    className="w-full rounded-xl bg-elevated border border-rule px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:border-brass"
                  />
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-rule bg-surface p-4">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.thinkFirst}
                  onChange={(e) =>
                    setSettings({ ...settings, thinkFirst: e.target.checked })
                  }
                  className="mt-1"
                />
                <div>
                  <span className="text-sm font-medium text-ink">
                    Think before answering (text mode only)
                  </span>
                  <p className="text-xs text-muted mt-1">
                    Lets reasoning models (such as Qwen 3.5) work through arguments privately before replying in voice. Automatically off during voice mode for low latency.
                  </p>
                </div>
              </label>
            </div>

            <div className="flex items-center gap-4">
              <button
                type="submit"
                className="rounded-full px-6 py-2.5 bg-brass text-brass-fg text-sm font-medium hover:bg-brass-hover transition-colors"
              >
                Save settings
              </button>
              {saved && <span className="text-sm text-emerald-600 dark:text-emerald-400">Saved</span>}
            </div>
          </form>

          {/* Permanent Local Chat Vault */}
          <section
            data-testid="permanent-archive-section"
            className="border-t border-rule pt-8 space-y-4"
          >
            <div>
              <h2 className="font-serif text-xl text-ink">Permanent chat archive</h2>
              <p className="text-xs text-muted mt-1 leading-relaxed">
                Every chat — including chats you delete from the sidebar and earlier branches before question edits — is automatically saved permanently to your SSD in both structured JSON (`chats/`) and human-readable Markdown (`readable/`). Deleting a chat in Pantheon never removes its archive file.
              </p>
            </div>

            {archiveDir && (
              <div className="rounded-xl border border-rule bg-surface px-3.5 py-2.5 text-xs">
                <span className="text-muted">Archive folder on disk: </span>
                <code className="text-ink break-all">{archiveDir}</code>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={archiveBusy}
                onClick={() => void handleSyncArchiveNow()}
                className="rounded-full px-4 py-1.5 text-xs font-medium border border-brass text-brass hover:bg-brass/10 disabled:opacity-40 transition-colors"
              >
                Back up all chats now
              </button>
              <a
                href="/api/archive?export=1"
                className="rounded-full px-4 py-1.5 text-xs font-medium border border-rule text-ink hover:border-brass transition-colors"
              >
                Download full backup (.json)
              </a>
              <span className="text-xs text-muted ml-auto tabular-nums">
                {archivedItems.length} archived · {deletedCount} deleted from sidebar
              </span>
            </div>

            {archiveStatus && (
              <p className="text-xs text-brass">{archiveStatus}</p>
            )}

            <div className="rounded-2xl border border-rule divide-y divide-rule max-h-80 overflow-y-auto bg-surface/60">
              {archivedItems.length === 0 ? (
                <div className="p-4 text-xs text-muted">
                  No chats archived yet — conversations are vaulted automatically as you chat.
                </div>
              ) : (
                archivedItems.map((item) => (
                  <div
                    key={item.id}
                    data-testid={`archived-chat-${item.id}`}
                    className="flex items-center justify-between gap-3 px-4 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-ink truncate">{item.title}</span>
                        {item.mode === 'room' && (
                          <span className="rounded-full px-2 py-0.5 text-[10px] border border-rule text-muted shrink-0">
                            Discussion Room
                            {item.participants?.length ? ` · ${item.participants.length}` : ''}
                          </span>
                        )}
                        {item.deletedFromApp && (
                          <span className="rounded-full px-2 py-0.5 text-[10px] border border-brass/40 text-brass shrink-0">
                            Deleted from sidebar
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-muted mt-0.5">
                        {item.turnCount} {item.turnCount === 1 ? 'entry' : 'entries'} ·{' '}
                        {new Date(item.updatedAt).toLocaleString()}
                      </div>
                    </div>
                    {item.deletedFromApp && (
                      <button
                        type="button"
                        disabled={archiveBusy}
                        data-testid={`restore-archived-chat-${item.id}`}
                        onClick={() => void handleRestoreChat(item.id)}
                        className="rounded-full px-3 py-1 text-xs border border-brass text-brass hover:bg-brass/10 disabled:opacity-40 transition-colors shrink-0"
                      >
                        Restore
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </main>
    </AppShell>
  );
}
