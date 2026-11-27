'use client';

import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AppShell, notifyChatsChanged } from '@/components/AppShell';
import { Composer } from '@/components/Composer';
import type { Attachment } from '@/lib/chat/attachments';
import { makeConversationTitle, type Conversation } from '@/lib/chat/orchestrate';
import { store } from '@/lib/chat/store';
import {
  DEFAULT_LLM_SETTINGS,
  LOCAL_OLLAMA_MODELS,
  loadLLMSettings,
  saveLLMSettings,
  unloadOllamaModel,
  type LLMSettings,
} from '@/lib/llm';
import { fields, getFieldLabel, getPersona, visiblePersonas } from '@/lib/personas/registry';
import { loadQuotePool, pickRandomQuote, type PersonaQuote } from '@/lib/personas/quotes';
import type { FieldId, Persona } from '@/lib/personas/schema';

const STARTER_PROMPTS = [
  {
    id: 'machiavelli',
    label: 'What would Machiavelli say about hiring mercenaries?',
    icon: 'strategy',
  },
  {
    id: 'seneca',
    label: 'Ask Seneca how to stay steady when everything feels urgent',
    icon: 'stoic',
  },
  {
    id: 'buffett',
    label: 'How does Warren Buffett spot a durable business moat?',
    icon: 'capital',
  },
] as const;

function StarterIcon({ kind }: { kind: (typeof STARTER_PROMPTS)[number]['icon'] }) {
  if (kind === 'strategy') {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
      </svg>
    );
  }
  if (kind === 'stoic') {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <polygon points="16.2 7.8 14.1 14.1 7.8 16.2 9.9 9.9 16.2 7.8" />
      </svg>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 3v18h18" />
      <path d="m7 14 4-4 3 3 5-6" />
    </svg>
  );
}

function NewChatInner() {
  const router = useRouter();
  const params = useSearchParams();
  const backendParam = params.get('backend');
  const backendSuffix = backendParam ? `&backend=${encodeURIComponent(backendParam)}` : '';
  const backendFirst = backendParam ? `?backend=${encodeURIComponent(backendParam)}` : '';

  const [settings, setSettings] = useState<LLMSettings>(DEFAULT_LLM_SETTINGS);
  const [chatMode, setChatMode] = useState<'solo' | 'room'>('solo');
  const [selectedPersona, setSelectedPersona] = useState<Persona | null>(null);
  const [roomAutoSelect, setRoomAutoSelect] = useState(true);
  const [roomSeatIds, setRoomSeatIds] = useState<string[]>([]);
  const [roomFieldFilter, setRoomFieldFilter] = useState<'all' | FieldId>('all');
  const [quote, setQuote] = useState<PersonaQuote | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const modelMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSettings(loadLLMSettings());
    let active = true;
    void loadQuotePool().then((pool) => {
      if (active) setQuote(pickRandomQuote(pool));
    });

    const onNewChat = () => {
      setChatMode('solo');
      setSelectedPersona(null);
      setRoomAutoSelect(true);
      setRoomSeatIds([]);
      setRoomFieldFilter('all');
      setQuote(pickRandomQuote());
    };
    window.addEventListener('pantheon-new-chat', onNewChat);
    return () => {
      active = false;
      window.removeEventListener('pantheon-new-chat', onNewChat);
    };
  }, []);

  useEffect(() => {
    if (!pickerOpen && !modelMenuOpen) return;
    function onDocClick(e: MouseEvent) {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setPickerOpen(false);
        setModelMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [pickerOpen, modelMenuOpen]);

  const pickerList = useMemo(() => {
    const all = visiblePersonas();
    const q = pickerSearch.trim().toLowerCase();
    return all.filter((p) => {
      if (chatMode === 'room' && roomFieldFilter !== 'all' && !p.fields.includes(roomFieldFilter)) {
        return false;
      }
      if (!q) return true;
      return `${p.name} ${p.shortName} ${p.essence} ${p.aliases.join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [chatMode, pickerSearch, roomFieldFilter]);

  const primaryInRoomField = useMemo(() => {
    if (roomFieldFilter === 'all') return [];
    return visiblePersonas().filter((p) => p.fields[0] === roomFieldFilter);
  }, [roomFieldFilter]);

  function toggleRoomSeat(id: string) {
    setRoomAutoSelect(false);
    setRoomSeatIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function handleSelectPrimaryRoomField() {
    if (primaryInRoomField.length === 0) return;
    setRoomAutoSelect(false);
    setRoomSeatIds((prev) => {
      const next = new Set(prev);
      for (const p of primaryInRoomField) next.add(p.id);
      return Array.from(next);
    });
  }

  function handleModelChange(value: string) {
    const prevModel = settings.backend === 'direct' ? settings.directModel : '';
    let next: LLMSettings;
    if (value.startsWith('ollama:')) {
      const modelId = value.slice('ollama:'.length);
      next = {
        ...settings,
        backend: 'direct',
        directUrl: settings.directUrl || 'http://127.0.0.1:11434/v1',
        directModel: modelId,
      };
      if (prevModel && prevModel !== modelId) {
        void unloadOllamaModel(next.directUrl, prevModel);
      }
    } else if (value === 'webllm') {
      if (prevModel) void unloadOllamaModel(settings.directUrl, prevModel);
      next = { ...settings, backend: 'webllm' };
    } else {
      if (prevModel) void unloadOllamaModel(settings.directUrl, prevModel);
      next = { ...settings, backend: 'library' };
    }
    saveLLMSettings(next);
    setSettings(next);
  }

  async function startChat(text: string, attachments?: Attachment[]) {
    const id = crypto.randomUUID();
    let conv: Conversation;
    if (chatMode === 'room') {
      const useAuto = roomAutoSelect && roomSeatIds.length === 0;
      conv = {
        id,
        title: makeConversationTitle(text),
        mode: 'room',
        participants: useAuto ? [] : [...roomSeatIds],
        roomAutoSelect: useAuto,
        turns: [],
        updatedAt: Date.now(),
      };
    } else if (selectedPersona) {
      conv = {
        id,
        title: makeConversationTitle(text),
        mode: 'fixed',
        fixedPersonaId: selectedPersona.id,
        turns: [],
        updatedAt: Date.now(),
      };
    } else {
      conv = {
        id,
        title: makeConversationTitle(text),
        mode: 'auto',
        turns: [],
        updatedAt: Date.now(),
      };
    }
    await store.put(conv);
    notifyChatsChanged();

    if (attachments && attachments.length > 0) {
      try {
        window.sessionStorage.setItem(
          `pantheon_pending_att_${id}`,
          JSON.stringify(attachments),
        );
      } catch {
        // Ignore sessionStorage error
      }
    }
    router.push(`/c/${id}?q=${encodeURIComponent(text)}${backendSuffix}`);
  }

  const mindPickerControl = (
    <div className="flex items-center gap-1.5 flex-wrap">
      {/* 1-click Solo vs Discussion Room mode toggle */}
      <div
        role="group"
        aria-label="Conversation mode"
        className="inline-flex rounded-full bg-surface border border-rule/80 p-0.5 text-xs"
      >
        <button
          type="button"
          data-testid="mode-solo-btn"
          onClick={() => {
            setChatMode('solo');
            setPickerOpen(false);
          }}
          className={`rounded-full px-2.5 py-1 transition-colors ${
            chatMode === 'solo'
              ? 'bg-elevated text-ink font-medium shadow-xs'
              : 'text-muted hover:text-ink'
          }`}
        >
          Solo
        </button>
        <button
          type="button"
          data-testid="mode-room-btn"
          onClick={() => {
            setChatMode('room');
            setPickerOpen(false);
          }}
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 transition-colors ${
            chatMode === 'room'
              ? 'bg-brass/15 text-brass font-medium'
              : 'text-muted hover:text-ink'
          }`}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="3" />
            <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a3 3 0 0 1 0 5.75" />
          </svg>
          <span>Discussion Room</span>
        </button>
      </div>

      {/* Mode-aware Thinker / Panel Picker */}
      <div ref={pickerRef} className="relative">
        {chatMode === 'solo' ? (
          <div className="inline-flex items-center rounded-full bg-surface border border-rule/80 hover:border-brass/60 transition-colors">
            <button
              type="button"
              data-testid="mind-picker-btn"
              onClick={() => setPickerOpen((v) => !v)}
              className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium text-ink focus:outline-none"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-brass shrink-0"
                aria-hidden="true"
              >
                <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
              </svg>
              <span>{selectedPersona ? selectedPersona.shortName : 'Auto-route'}</span>
            </button>
            {selectedPersona && (
              <button
                type="button"
                aria-label="Clear selected thinker"
                onClick={() => setSelectedPersona(null)}
                className="pr-2.5 pl-0.5 text-xs text-muted hover:text-ink transition-colors"
              >
                ×
              </button>
            )}
          </div>
        ) : (
          <div className="inline-flex items-center rounded-full bg-surface border border-brass/50 hover:border-brass transition-colors">
            <button
              type="button"
              data-testid="room-picker-btn"
              onClick={() => setPickerOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-ink focus:outline-none"
            >
              <span>
                {roomSeatIds.length > 0
                  ? `${roomSeatIds.length} ${roomSeatIds.length === 1 ? 'mind' : 'minds'} seated`
                  : 'Auto-select best minds'}
              </span>
            </button>
            {roomSeatIds.length > 0 && (
              <button
                type="button"
                aria-label="Reset to auto-select panel"
                title="Reset to auto-select best minds"
                onClick={() => {
                  setRoomSeatIds([]);
                  setRoomAutoSelect(true);
                }}
                className="pr-2.5 pl-0.5 text-xs text-muted hover:text-ink transition-colors"
              >
                ×
              </button>
            )}
          </div>
        )}

        {pickerOpen && chatMode === 'solo' && (
          <div
            data-testid="mind-picker-popover"
            className="absolute left-0 top-full mt-2 z-50 w-72 rounded-2xl border border-rule bg-elevated composer-elevated p-2 space-y-2"
          >
            <input
              type="search"
              autoFocus
              value={pickerSearch}
              onChange={(e) => setPickerSearch(e.target.value)}
              placeholder="Find a thinker…"
              className="w-full rounded-full bg-surface border border-rule px-3 py-1.5 text-xs text-ink placeholder:text-muted/70 focus:outline-none focus:border-brass"
            />

            <div className="max-h-56 overflow-y-auto space-y-0.5 pr-0.5">
              <button
                type="button"
                onClick={() => {
                  setSelectedPersona(null);
                  setPickerOpen(false);
                  setPickerSearch('');
                }}
                className={`w-full text-left rounded-xl px-3 py-2 text-xs transition-colors ${
                  !selectedPersona
                    ? 'bg-surface text-brass font-medium'
                    : 'text-ink hover:bg-surface/70'
                }`}
              >
                <div>Auto-route (Best match)</div>
                <div className="text-[11px] text-muted mt-0.5">
                  Matches your question to the strongest primary library
                </div>
              </button>

              {pickerList.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setSelectedPersona(p);
                    setPickerOpen(false);
                    setPickerSearch('');
                  }}
                  className={`w-full text-left rounded-xl px-3 py-1.5 text-xs transition-colors ${
                    selectedPersona?.id === p.id
                      ? 'bg-surface text-brass font-medium'
                      : 'text-ink hover:bg-surface/70'
                  }`}
                >
                  <div className="truncate">{p.name}</div>
                  <div className="text-[11px] text-muted truncate">{p.essence}</div>
                </button>
              ))}
            </div>

            <div className="border-t border-rule/70 pt-1.5 px-1">
              <Link
                href={`/library${backendFirst}`}
                className="block text-center text-[11px] text-brass hover:underline py-1"
              >
                Browse full 11-discipline Library →
              </Link>
            </div>
          </div>
        )}

        {pickerOpen && chatMode === 'room' && (
          <div
            data-testid="room-picker-popover"
            className="absolute left-0 top-full mt-2 z-50 w-80 sm:w-96 rounded-2xl border border-rule bg-elevated composer-elevated p-3 space-y-2.5"
          >
            <button
              type="button"
              onClick={() => {
                setRoomAutoSelect(true);
                setRoomSeatIds([]);
                setPickerOpen(false);
              }}
              className={`w-full text-left rounded-xl px-3 py-2 text-xs border transition-colors ${
                roomAutoSelect && roomSeatIds.length === 0
                  ? 'border-brass bg-brass/10 text-brass font-medium'
                  : 'border-rule bg-surface/60 text-ink hover:border-brass/60'
              }`}
            >
              <div>Auto-select best minds in the field (Default)</div>
              <div className="text-[11px] text-muted mt-0.5 font-normal">
                Gathers every top mind relevant to your question — no artificial 3-person cap
              </div>
            </button>

            <input
              type="search"
              autoFocus
              value={pickerSearch}
              onChange={(e) => setPickerSearch(e.target.value)}
              placeholder="Or hand-pick any minds to seat…"
              className="w-full rounded-full bg-surface border border-rule px-3 py-1.5 text-xs text-ink placeholder:text-muted/70 focus:outline-none focus:border-brass"
            />

            <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
              <button
                type="button"
                onClick={() => setRoomFieldFilter('all')}
                className={`rounded-full px-2 py-0.5 text-[11px] border transition-colors ${
                  roomFieldFilter === 'all'
                    ? 'border-brass bg-brass/15 text-ink'
                    : 'border-rule text-muted hover:text-ink'
                }`}
              >
                All
              </button>
              {fields.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRoomFieldFilter(f.id)}
                  className={`rounded-full px-2 py-0.5 text-[11px] border transition-colors ${
                    roomFieldFilter === f.id
                      ? 'border-brass bg-brass/15 text-ink'
                      : 'border-rule text-muted hover:text-ink'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {roomFieldFilter !== 'all' && primaryInRoomField.length > 0 && (
              <button
                type="button"
                onClick={handleSelectPrimaryRoomField}
                className="w-full text-left rounded-xl border border-brass/40 bg-brass/10 px-3 py-1.5 text-[11px] text-brass hover:bg-brass/15 transition-colors"
              >
                + Seat all primary {getFieldLabel(roomFieldFilter)} ({primaryInRoomField.length})
              </button>
            )}

            <div className="max-h-52 overflow-y-auto space-y-0.5 pr-0.5">
              {pickerList.map((p) => {
                const checked = roomSeatIds.includes(p.id);
                return (
                  <label
                    key={p.id}
                    data-testid={`room-seat-option-${p.id}`}
                    className={`flex items-start gap-2.5 rounded-xl px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                      checked ? 'bg-surface text-ink' : 'text-ink/90 hover:bg-surface/60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleRoomSeat(p.id)}
                      className="mt-0.5 accent-[var(--brass)]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{p.name}</div>
                      <div className="text-[11px] text-muted truncate">{p.essence}</div>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-1 border-t border-rule/70 text-xs">
              <span className="text-muted tabular-nums">
                {roomSeatIds.length > 0
                  ? `${roomSeatIds.length} seated manually`
                  : 'Auto-panel active'}
              </span>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="rounded-full px-3 py-1 bg-brass text-brass-fg font-medium hover:bg-brass-hover transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const modelValue =
    settings.backend === 'direct'
      ? `ollama:${settings.directModel}`
      : settings.backend === 'webllm'
        ? 'webllm'
        : 'library';

  const activeModelLabel = useMemo(() => {
    if (settings.backend === 'direct') {
      const found = LOCAL_OLLAMA_MODELS.find((m) => m.id === settings.directModel);
      return found ? found.shortLabel : settings.directModel;
    }
    if (settings.backend === 'webllm') return 'Browser WebGPU';
    return 'Direct Library';
  }, [settings]);

  const modelOptions: { value: string; label: string; note: string }[] = [
    ...LOCAL_OLLAMA_MODELS.map((m) => ({
      value: `ollama:${m.id}`,
      label: m.shortLabel,
      note: 'Local RTX GPU · 1 in VRAM',
    })),
    ...(settings.backend === 'direct' &&
    !LOCAL_OLLAMA_MODELS.some((m) => m.id === settings.directModel)
      ? [
          {
            value: `ollama:${settings.directModel}`,
            label: settings.directModel,
            note: 'Custom local Ollama model',
          },
        ]
      : []),
    { value: 'webllm', label: 'Browser WebGPU', note: 'In-browser offline fallback' },
    { value: 'library', label: 'Direct Library', note: 'Verbatim quotes · zero AI' },
  ];

  const modelControl = (
    <div ref={modelMenuRef} className="relative">
      <button
        type="button"
        aria-label="Active model"
        aria-expanded={modelMenuOpen}
        data-testid="home-model-switcher"
        onClick={() => setModelMenuOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-muted hover:text-ink hover:bg-surface transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-brass/60"
      >
        <span>{activeModelLabel}</span>
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`transition-transform duration-200 ${modelMenuOpen ? 'rotate-180' : ''}`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {modelMenuOpen && (
        <div
          data-testid="home-model-menu"
          className="absolute right-0 top-full mt-2 z-50 w-60 rounded-2xl border border-rule bg-elevated composer-elevated p-1.5 space-y-0.5"
        >
          {modelOptions.map((opt) => {
            const active = modelValue === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  handleModelChange(opt.value);
                  setModelMenuOpen(false);
                }}
                className={`w-full text-left rounded-xl px-3 py-2 text-xs transition-colors ${
                  active
                    ? 'bg-surface text-brass font-medium'
                    : 'text-ink hover:bg-surface/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span>{opt.label}</span>
                  {active && <span className="w-1.5 h-1.5 rounded-full bg-brass" />}
                </div>
                <div className="text-[11px] text-muted mt-0.5">{opt.note}</div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <AppShell backendQuery={backendFirst}>
      <main className="flex-1 flex flex-col items-center justify-start px-5 sm:px-8 pt-[clamp(140px,26vh,275px)] pb-12 hero-aura">
        <div className="w-full max-w-[680px] flex flex-col items-center">
          <figure
            className={`w-full max-w-[620px] min-h-[96px] flex flex-col items-center justify-end text-center mb-8 px-2 transition-opacity duration-300 ${
              quote ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <blockquote
              data-testid="home-hero-heading"
              className="font-serif text-2xl sm:text-[31px] leading-[1.32] font-normal tracking-tight text-ink"
            >
              {quote ? `“${quote.text}”` : '\u00A0'}
            </blockquote>
            <figcaption className="mt-3">
              {quote && (
                <button
                  type="button"
                  data-testid="home-quote-author"
                  title={`Ask ${quote.author} directly`}
                  onClick={() => {
                    const p = getPersona(quote.personaId);
                    if (!p) return;
                    if (chatMode === 'room') {
                      setRoomAutoSelect(false);
                      setRoomSeatIds((prev) => (prev.includes(p.id) ? prev : [...prev, p.id]));
                    } else {
                      setSelectedPersona(p);
                    }
                  }}
                  className="text-sm font-sans text-muted hover:text-brass transition-colors focus:outline-none focus-visible:text-brass"
                >
                  — {quote.author}
                </button>
              )}
            </figcaption>
          </figure>

          <div className="w-full">
            <Composer
              variant="hero"
              placeholder={
                chatMode === 'room'
                  ? roomSeatIds.length > 0
                    ? 'Start the debate with your seated thinkers…'
                    : 'Ask a question — Pantheon will gather the best minds in the field…'
                  : selectedPersona
                    ? `Ask ${selectedPersona.shortName}…`
                    : 'Ask Pantheon'
              }
              submitLabel={chatMode === 'room' ? 'Open discussion' : 'Ask Pantheon'}
              leftExtras={mindPickerControl}
              rightExtras={modelControl}
              onSubmit={(text, att) => void startChat(text, att)}
            />
          </div>

          {/* Starter prompt lines below composer */}
          <div className="mt-7 w-full max-w-[560px] space-y-1">
            {STARTER_PROMPTS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => void startChat(item.label)}
                className="w-full flex items-center gap-3.5 rounded-full px-4 py-2.5 text-left text-[13.5px] text-muted hover:text-ink hover:bg-surface/75 transition-colors"
              >
                <span className="text-muted/80 shrink-0">
                  <StarterIcon kind={item.icon} />
                </span>
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      </main>
    </AppShell>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-canvas text-muted p-10 text-sm">
          Opening Pantheon…
        </div>
      }
    >
      <NewChatInner />
    </Suspense>
  );
}
