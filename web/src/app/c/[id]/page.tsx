'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { AppShell, notifyChatsChanged } from '@/components/AppShell';
import { BackendBanner } from '@/components/BackendBanner';
import { Composer } from '@/components/Composer';
import { MessageView } from '@/components/MessageView';
import { ModelLoader } from '@/components/ModelLoader';
import { OfflineBadge } from '@/components/OfflineBadge';
import { RoomRosterBar } from '@/components/RoomRosterBar';
import { SourcesMargin } from '@/components/SourcesMargin';
import { VoiceControl } from '@/components/VoiceControl';
import type { Attachment } from '@/lib/chat/attachments';
import {
  generateReply,
  generateRoomRound,
  generateSmartTitle,
  makeConversationTitle,
  truncateConversationAt,
  type Conversation,
  type StoredTurn,
} from '@/lib/chat/orchestrate';
import { store } from '@/lib/chat/store';
import {
  BackendUnavailableError,
  LOCAL_OLLAMA_MODELS,
  createBackend,
  loadLLMSettings,
  saveLLMSettings,
  unloadOllamaModel,
  type LLMBackend,
  type LLMSettings,
} from '@/lib/llm';
import { getPersona, visiblePersonas } from '@/lib/personas/registry';
import {
  VoiceSession,
  type VoiceMode,
  type VoiceState,
} from '@/lib/voice/session';

interface RoomLiveState {
  activeSpeakerId: string | null;
  speakerIndex: number;
  totalSpeakers: number;
  speakingOrder: string[];
}

function ConversationInner() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const convId = params.id;
  const forceFake = searchParams.get('backend') === 'fake';

  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [selectedTurnIdx, setSelectedTurnIdx] = useState<number>(-1);
  const [generating, setGenerating] = useState(false);
  const [modelProgress, setModelProgress] = useState<{ frac: number; text: string } | null>(null);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [settings, setSettings] = useState<LLMSettings>(() => loadLLMSettings());
  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [voiceMode, setVoiceMode] = useState<VoiceMode>('handsfree');
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [roomLiveState, setRoomLiveState] = useState<RoomLiveState | null>(null);
  const [mentionTrigger, setMentionTrigger] = useState<{ text: string; seq: number } | null>(null);
  const [soloInviteOpen, setSoloInviteOpen] = useState(false);
  const [soloInviteSearch, setSoloInviteSearch] = useState('');

  const backendRef = useRef<LLMBackend | null>(null);
  const backendKeyRef = useRef<string>('');
  const abortRef = useRef<AbortController | null>(null);
  const voiceRef = useRef<VoiceSession | null>(null);
  const soloInviteRef = useRef<HTMLDivElement | null>(null);
  const autoQueryFired = useRef(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const ensureBackend = useCallback(
    async (activeSettings: LLMSettings): Promise<LLMBackend> => {
      const wantedId = forceFake ? 'fake' : activeSettings.backend;
      const wantedKey = `${wantedId}:${activeSettings.directUrl}:${activeSettings.directModel}:${activeSettings.webllmModel}:${activeSettings.thinkFirst}`;
      if (!backendRef.current || backendKeyRef.current !== wantedKey) {
        backendRef.current = createBackend(activeSettings, { forceFake });
        backendKeyRef.current = wantedKey;
      }
      const b = backendRef.current;
      if (b.id === 'webllm') {
        setModelProgress({
          frac: 0.02,
          text: `Starting local GPU engine (${activeSettings.webllmModel}) — first run caches model offline…`,
        });
      }
      await b.init((frac, text) => {
        if (frac < 1) {
          setModelProgress({ frac, text });
        } else {
          setModelProgress(null);
        }
      });
      setModelProgress(null);
      return b;
    },
    [forceFake],
  );

  const runRoomRound = useCallback(
    async (
      userText: string | null,
      opts?: {
        baseConv?: Conversation;
        attachments?: Attachment[];
        onlyPersonaIds?: string[];
      },
    ) => {
      const current = opts?.baseConv ?? conversation;
      if (!current || generating) return;

      setBackendError(null);
      setGenerating(true);

      const isFirstTurn = current.turns.length === 0 && userText !== null;
      const userTurn: StoredTurn | null =
        userText !== null
          ? {
              role: 'user',
              content: userText,
              attachments: opts?.attachments?.length ? opts.attachments : undefined,
            }
          : null;

      let workingConv: Conversation = {
        ...current,
        mode: 'room',
        title:
          isFirstTurn && userText && !current.titleCustomized
            ? makeConversationTitle(userText)
            : current.title,
        turns: userTurn ? [...current.turns, userTurn] : [...current.turns],
        updatedAt: Date.now(),
      };
      setConversation(workingConv);
      await store.put(workingConv);
      notifyChatsChanged();

      const ctrl = new AbortController();
      abortRef.current = ctrl;

      let activeTurnIdx = -1;
      let streamed = '';

      try {
        const backend = await ensureBackend(settings);

        const result = await generateRoomRound(current, userText, {
          backend,
          settings,
          signal: ctrl.signal,
          attachments: opts?.attachments,
          onlyPersonaIds: opts?.onlyPersonaIds,
          embedQueryFn:
            forceFake && process.env.NODE_ENV !== 'production'
              ? async () => new Float32Array(384)
              : undefined,
          onPanelResolved: (info) => {
            workingConv = {
              ...workingConv,
              participants: info.participants,
              updatedAt: Date.now(),
            };
            setConversation(workingConv);
            setRoomLiveState({
              activeSpeakerId: info.speakingOrder[0] ?? null,
              speakerIndex: 0,
              totalSpeakers: info.speakingOrder.length,
              speakingOrder: info.speakingOrder,
            });
            void store.put(workingConv);
            notifyChatsChanged();
          },
          onSpeakerStart: (info) => {
            streamed = '';
            const placeholder: StoredTurn = {
              role: 'assistant',
              personaId: info.personaId,
              routeReason: info.routeReason,
              content: '',
            };
            workingConv = {
              ...workingConv,
              turns: [...workingConv.turns, placeholder],
              updatedAt: Date.now(),
            };
            activeTurnIdx = workingConv.turns.length - 1;
            setConversation(workingConv);
            setSelectedTurnIdx(activeTurnIdx);
            setRoomLiveState((prev) => ({
              activeSpeakerId: info.personaId,
              speakerIndex: info.speakerIndex,
              totalSpeakers: info.totalSpeakers,
              speakingOrder: prev?.speakingOrder ?? [],
            }));
          },
          onSpeakerToken: (_personaId, tok) => {
            streamed += tok;
            if (activeTurnIdx >= 0) {
              const copy = [...workingConv.turns];
              copy[activeTurnIdx] = { ...copy[activeTurnIdx], content: streamed };
              workingConv = { ...workingConv, turns: copy };
              setConversation(workingConv);
            }
          },
          onSpeakerComplete: async (turn) => {
            if (activeTurnIdx >= 0) {
              const copy = [...workingConv.turns];
              copy[activeTurnIdx] = turn;
              workingConv = { ...workingConv, turns: copy, updatedAt: Date.now() };
              activeTurnIdx = -1;
              setConversation(workingConv);
              await store.put(workingConv);
              notifyChatsChanged();
            }
          },
        });

        // Strip any trailing empty placeholder if stopped before meaningful text streamed
        if (activeTurnIdx >= 0) {
          const dangling = workingConv.turns[activeTurnIdx];
          if (dangling && !dangling.content.trim()) {
            workingConv = {
              ...workingConv,
              turns: workingConv.turns.slice(0, activeTurnIdx),
            };
          }
          activeTurnIdx = -1;
        }

        workingConv = {
          ...workingConv,
          participants: result.participants,
          updatedAt: Date.now(),
        };
        setConversation(workingConv);
        await store.put(workingConv);
        notifyChatsChanged();

        if (isFirstTurn && userText && !workingConv.titleCustomized && result.turns.length > 0) {
          const targetId = workingConv.id;
          void generateSmartTitle(userText, result.turns[0].content, backend).then(
            async (smartTitle) => {
              if (!smartTitle || smartTitle === workingConv.title) return;
              const latest = await store.get(targetId);
              if (!latest || latest.titleCustomized) return;
              const titled: Conversation = { ...latest, title: smartTitle };
              await store.put(titled);
              setConversation((prev) =>
                prev && prev.id === targetId && !prev.titleCustomized
                  ? { ...prev, title: smartTitle }
                  : prev,
              );
              notifyChatsChanged();
            },
          );
        }
      } catch (err) {
        if (err instanceof BackendUnavailableError) {
          setBackendError(err.message);
        } else if (!(err instanceof Error && /abort/i.test(err.message))) {
          setBackendError(err instanceof Error ? err.message : String(err));
        }
        if (activeTurnIdx >= 0) {
          const dangling = workingConv.turns[activeTurnIdx];
          if (dangling && !dangling.content.trim()) {
            workingConv = {
              ...workingConv,
              turns: workingConv.turns.slice(0, activeTurnIdx),
            };
            setConversation(workingConv);
          }
        }
      } finally {
        setRoomLiveState(null);
        setGenerating(false);
        abortRef.current = null;
      }
    },
    [conversation, ensureBackend, forceFake, generating, settings],
  );

  const sendMessage = useCallback(
    async (
      text: string,
      opts?: {
        baseConv?: Conversation;
        overridePersonaId?: string;
        spoken?: boolean;
        attachments?: Attachment[];
      },
    ) => {
      const current = opts?.baseConv ?? conversation;
      if (!current || generating) return;

      if (current.mode === 'room' && !opts?.overridePersonaId) {
        await runRoomRound(text, { baseConv: current, attachments: opts?.attachments });
        return;
      }

      setBackendError(null);
      setGenerating(true);

      const userTurn: StoredTurn = {
        role: 'user',
        content: text,
        attachments: opts?.attachments?.length ? opts.attachments : undefined,
      };
      const placeholderAssistant: StoredTurn = {
        role: 'assistant',
        personaId:
          opts?.overridePersonaId ??
          (current.mode === 'fixed' ? current.fixedPersonaId : undefined),
        content: '',
      };

      const nextTurns = opts?.overridePersonaId
        ? [...current.turns, placeholderAssistant]
        : [...current.turns, userTurn, placeholderAssistant];

      const isFirstTurn = current.turns.length === 0 && !opts?.overridePersonaId;
      const updated: Conversation = {
        ...current,
        title:
          isFirstTurn && !current.titleCustomized
            ? makeConversationTitle(text)
            : current.title,
        turns: nextTurns,
        updatedAt: Date.now(),
      };
      const assistantIdx = updated.turns.length - 1;
      setConversation(updated);
      setSelectedTurnIdx(assistantIdx);

      const ctrl = new AbortController();
      abortRef.current = ctrl;

      try {
        const backend = await ensureBackend(settings);
        let streamed = '';
        let activePersonaVoice = 'bm_george';

        const reply = await generateReply(
          {
            ...current,
            turns: opts?.overridePersonaId ? current.turns : [...current.turns, userTurn],
          },
          text,
          {
            backend,
            settings,
            voice: Boolean(opts?.spoken || voiceActive),
            signal: ctrl.signal,
            overridePersonaId: opts?.overridePersonaId,
            attachments: opts?.attachments,
            embedQueryFn:
              forceFake && process.env.NODE_ENV !== 'production'
                ? async () => new Float32Array(384)
                : undefined,
            onRoute: (r) => {
              const p = getPersona(r.personaId);
              if (p) activePersonaVoice = p.voice;
              setConversation((prev) => {
                if (!prev) return prev;
                const copy = [...prev.turns];
                copy[assistantIdx] = {
                  ...copy[assistantIdx],
                  personaId: r.personaId,
                  routeReason: r.reason,
                };
                return { ...prev, turns: copy };
              });
            },
            onToken: (tok) => {
              streamed += tok;
              if (opts?.spoken || voiceActive) {
                const pid =
                  opts?.overridePersonaId ??
                  (current.mode === 'fixed' ? current.fixedPersonaId : undefined);
                const voiceId = (pid && getPersona(pid)?.voice) || activePersonaVoice;
                voiceRef.current?.pushAssistantToken(tok, voiceId);
              }
              setConversation((prev) => {
                if (!prev) return prev;
                const copy = [...prev.turns];
                copy[assistantIdx] = { ...copy[assistantIdx], content: streamed };
                return { ...prev, turns: copy };
              });
            },
          },
        );

        if (opts?.spoken || voiceActive) {
          const voiceId = (reply.personaId && getPersona(reply.personaId)?.voice) || activePersonaVoice;
          voiceRef.current?.flushAssistantSpeech(voiceId);
        }

        const finalized: Conversation = {
          ...updated,
          turns: [...updated.turns.slice(0, assistantIdx), reply],
          updatedAt: Date.now(),
        };
        setConversation(finalized);
        await store.put(finalized);
        notifyChatsChanged();

        // Silently refine into a concise 2-4 word AI summary title (Gemini-style) using the already-loaded model
        if (isFirstTurn && !finalized.titleCustomized) {
          const targetId = finalized.id;
          void generateSmartTitle(text, reply.content, backend).then(async (smartTitle) => {
            if (!smartTitle || smartTitle === finalized.title) return;
            const latest = await store.get(targetId);
            if (!latest || latest.titleCustomized) return;
            const titled: Conversation = { ...latest, title: smartTitle };
            await store.put(titled);
            setConversation((prev) =>
              prev && prev.id === targetId && !prev.titleCustomized
                ? { ...prev, title: smartTitle }
                : prev,
            );
            notifyChatsChanged();
          });
        }
      } catch (err) {
        if (err instanceof BackendUnavailableError) {
          setBackendError(err.message);
        } else if (!(err instanceof Error && /abort/i.test(err.message))) {
          setBackendError(err instanceof Error ? err.message : String(err));
        }
        setConversation((prev) => {
          if (!prev) return prev;
          const last = prev.turns[assistantIdx];
          if (last && !last.content) {
            return { ...prev, turns: prev.turns.slice(0, assistantIdx) };
          }
          return prev;
        });
      } finally {
        setGenerating(false);
        abortRef.current = null;
      }
    },
    [conversation, ensureBackend, forceFake, generating, runRoomRound, settings, voiceActive],
  );

  const sendMessageRef = useRef(sendMessage);
  sendMessageRef.current = sendMessage;

  // Load conversation from IndexedDB (falling back to permanent disk archive if cleared)
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    autoQueryFired.current = false;
    setGenerating(false);
    setBackendError(null);
    setModelProgress(null);
    setSelectedTurnIdx(-1);

    let cancelled = false;
    void (async () => {
      let found = await store.get(convId);
      if (!found) {
        try {
          const res = await fetch(`/api/archive?id=${encodeURIComponent(convId)}`);
          if (res.ok) {
            const archived = (await res.json()) as Conversation;
            if (archived && archived.id === convId) {
              found = {
                id: archived.id,
                title: archived.title,
                titleCustomized: archived.titleCustomized,
                mode: archived.mode,
                fixedPersonaId: archived.fixedPersonaId,
                participants: archived.participants,
                roomAutoSelect: archived.roomAutoSelect,
                turns: archived.turns ?? [],
                updatedAt: archived.updatedAt ?? Date.now(),
              };
              await store.put(found, { skipArchive: true });
            }
          }
        } catch {
          // Offline or not archived yet
        }
      }
      if (cancelled) return;

      const conv: Conversation =
        found ?? {
          id: convId,
          title: 'New inquiry',
          mode: 'auto',
          turns: [],
          updatedAt: Date.now(),
        };
      if (!found) {
        await store.put(conv);
        notifyChatsChanged();
      }
      setConversation(conv);
      const lastAssistant = [...conv.turns].reverse().findIndex((t) => t.role === 'assistant');
      if (lastAssistant !== -1) {
        setSelectedTurnIdx(conv.turns.length - 1 - lastAssistant);
      }

      const initialQ = searchParams.get('q');
      if (initialQ && conv.turns.length === 0 && !autoQueryFired.current) {
        autoQueryFired.current = true;
        let pendingAttachments: Attachment[] | undefined;
        try {
          const rawAtt = window.sessionStorage.getItem(`pantheon_pending_att_${convId}`);
          if (rawAtt) {
            pendingAttachments = JSON.parse(rawAtt) as Attachment[];
            window.sessionStorage.removeItem(`pantheon_pending_att_${convId}`);
          }
        } catch {
          // Ignore sessionStorage error
        }
        void sendMessageRef.current(initialQ, {
          baseConv: conv,
          attachments: pendingAttachments,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [conversation?.turns.length]);

  useEffect(() => {
    return () => {
      voiceRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    if (conversation?.mode === 'room' && voiceActive) {
      voiceRef.current?.stop();
      voiceRef.current = null;
      setVoiceActive(false);
      setVoiceState('idle');
      setVoiceStatus(null);
    }
  }, [conversation?.mode, voiceActive]);

  useEffect(() => {
    if (!soloInviteOpen) return;
    function onDocClick(e: MouseEvent) {
      if (soloInviteRef.current && !soloInviteRef.current.contains(e.target as Node)) {
        setSoloInviteOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setSoloInviteOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [soloInviteOpen]);

  function handleInsertMention(shortName: string) {
    setMentionTrigger((prev) => ({
      text: `@${shortName}`,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }

  async function handleRemoveParticipant(personaId: string) {
    if (!conversation || conversation.mode !== 'room' || generating) return;
    const currentList = conversation.participants ?? [];
    if (currentList.length <= 1) return;
    const nextConv: Conversation = {
      ...conversation,
      participants: currentList.filter((id) => id !== personaId),
      roomAutoSelect: false,
      updatedAt: Date.now(),
    };
    setConversation(nextConv);
    await store.put(nextConv);
    notifyChatsChanged();
  }

  async function handleInviteParticipants(personaIds: string[], chimeInNow: boolean) {
    if (!conversation || conversation.mode !== 'room' || personaIds.length === 0) return;
    const merged = Array.from(new Set([...(conversation.participants ?? []), ...personaIds]));
    const nextConv: Conversation = {
      ...conversation,
      participants: merged,
      roomAutoSelect: false,
      updatedAt: Date.now(),
    };
    setConversation(nextConv);
    await store.put(nextConv);
    notifyChatsChanged();

    if (chimeInNow && !generating) {
      void runRoomRound(null, { baseConv: nextConv, onlyPersonaIds: personaIds });
    }
  }

  async function handleUpgradeSoloToRoom(invitedId: string) {
    if (!conversation || conversation.mode === 'room' || generating) return;
    setSoloInviteOpen(false);
    setSoloInviteSearch('');

    let existingId = conversation.fixedPersonaId;
    if (!existingId) {
      for (let i = conversation.turns.length - 1; i >= 0; i--) {
        if (conversation.turns[i].role === 'assistant' && conversation.turns[i].personaId) {
          existingId = conversation.turns[i].personaId;
          break;
        }
      }
    }
    const participants = Array.from(
      new Set([existingId, invitedId].filter((id): id is string => Boolean(id))),
    );
    const upgraded: Conversation = {
      ...conversation,
      mode: 'room',
      fixedPersonaId: undefined,
      participants,
      roomAutoSelect: false,
      updatedAt: Date.now(),
    };
    setConversation(upgraded);
    await store.put(upgraded);
    notifyChatsChanged();

    if (upgraded.turns.length > 0) {
      void runRoomRound(null, { baseConv: upgraded, onlyPersonaIds: [invitedId] });
    }
  }

  async function handleEditUserTurn(
    turnIdx: number,
    newText: string,
    attachments?: Attachment[],
  ) {
    if (!conversation || generating) return;
    const truncatedBase = truncateConversationAt(conversation, turnIdx);
    const truncated: Conversation =
      turnIdx === 0 && truncatedBase.mode === 'room' && truncatedBase.roomAutoSelect
        ? { ...truncatedBase, participants: [] }
        : truncatedBase;
    await store.put(truncated);
    setConversation(truncated);
    notifyChatsChanged();
    void sendMessage(newText, { baseConv: truncated, attachments });
  }

  async function toggleVoice() {
    if (conversation?.mode === 'room') return;
    if (voiceActive) {
      voiceRef.current?.stop();
      voiceRef.current = null;
      setVoiceActive(false);
      setVoiceState('idle');
      setVoiceStatus(null);
      return;
    }
    setVoiceError(null);
    setVoiceStatus(null);
    const session = new VoiceSession();
    session.mode = voiceMode;
    session.on('state', (s) => {
      setVoiceState(s);
      if (s === 'idle') setVoiceActive(false);
    });
    session.on('mode', (m) => setVoiceMode(m));
    session.on('status', (st) => setVoiceStatus(st));
    session.on('error', (msg) => setVoiceError(msg));
    session.on('bargein', () => abortRef.current?.abort());
    session.on('transcript', (text) => {
      void sendMessageRef.current(text, { spoken: true });
    });
    voiceRef.current = session;
    setVoiceActive(true);
    await session.start();
  }

  function handleSwitchQuickModel(value: string) {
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
    backendRef.current = null;
    backendKeyRef.current = '';
    setBackendError(null);
    setModelProgress(null);
  }

  function handleUseDirectLibrary() {
    handleSwitchQuickModel('library');
  }

  function handleUseSmallerModel() {
    const next: LLMSettings = {
      ...settings,
      backend: 'webllm',
      webllmModel: 'Qwen3-1.7B-q4f16_1-MLC',
    };
    saveLLMSettings(next);
    setSettings(next);
    backendRef.current = null;
    backendKeyRef.current = '';
    setBackendError(null);
  }

  function handleUseOllama() {
    handleSwitchQuickModel(`ollama:${LOCAL_OLLAMA_MODELS[0].id}`);
  }

  const isRoom = conversation?.mode === 'room';
  const fixedPersona =
    conversation?.mode === 'fixed' && conversation.fixedPersonaId
      ? getPersona(conversation.fixedPersonaId)
      : undefined;

  const activeTurn =
    conversation && selectedTurnIdx >= 0
      ? conversation.turns[selectedTurnIdx]
      : undefined;
  const activeSpeaker =
    activeTurn?.personaId ? getPersona(activeTurn.personaId) : fixedPersona;

  const soloInviteCandidates = useMemo(() => {
    const exclude = new Set<string>();
    if (conversation?.fixedPersonaId) exclude.add(conversation.fixedPersonaId);
    for (let i = (conversation?.turns.length ?? 0) - 1; i >= 0; i--) {
      const pid = conversation?.turns[i].personaId;
      if (pid) {
        exclude.add(pid);
        break;
      }
    }
    const q = soloInviteSearch.trim().toLowerCase();
    return visiblePersonas().filter((p) => {
      if (exclude.has(p.id)) return false;
      if (!q) return true;
      return `${p.name} ${p.shortName} ${p.essence} ${p.aliases.join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [conversation, soloInviteSearch]);

  const upNextIds = useMemo(() => {
    if (!roomLiveState) return [];
    return roomLiveState.speakingOrder.slice(roomLiveState.speakerIndex + 1);
  }, [roomLiveState]);

  return (
    <AppShell
      activeConvId={convId}
      backendQuery={forceFake ? '?backend=fake' : ''}
      onActiveRenamed={(updated) => setConversation(updated)}
    >
      <header className="sticky top-0 z-10 header-glass backdrop-blur border-b border-rule/80">
        <div className="max-w-6xl mx-auto px-5 sm:px-7 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3 min-w-0">
            <h1
              data-testid="conversation-header"
              className="font-serif text-lg text-brass truncate"
            >
              {isRoom
                ? conversation?.title || 'Discussion Room'
                : fixedPersona
                  ? fixedPersona.name
                  : conversation?.title || 'Auto-routed dialogue'}
            </h1>
            {isRoom && (
              <span className="text-xs text-muted hidden sm:inline shrink-0 tabular-nums">
                {conversation?.participants?.length
                  ? `Discussion Room · ${conversation.participants.length} seated`
                  : 'Discussion Room'}
              </span>
            )}
            {fixedPersona && (
              <span className="text-xs text-muted hidden sm:inline shrink-0">
                {fixedPersona.born}–{fixedPersona.died ?? 'present'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isRoom && conversation && (
              <div ref={soloInviteRef} className="relative">
                <button
                  type="button"
                  disabled={generating}
                  data-testid="upgrade-to-room-btn"
                  onClick={() => setSoloInviteOpen((v) => !v)}
                  title="Invite another thinker to turn this chat into a multi-thinker Discussion Room"
                  className="rounded-full px-3 py-1.5 text-xs border border-rule bg-surface text-muted hover:text-ink hover:border-brass/60 disabled:opacity-40 transition-colors"
                >
                  + Invite to debate
                </button>
                {soloInviteOpen && (
                  <div
                    data-testid="upgrade-to-room-popover"
                    className="absolute right-0 top-full mt-2 z-50 w-72 rounded-2xl border border-rule bg-elevated composer-elevated p-2.5 space-y-2"
                  >
                    <div className="text-xs font-medium text-ink px-1">
                      Invite another thinker to debate
                    </div>
                    <input
                      type="search"
                      autoFocus
                      value={soloInviteSearch}
                      onChange={(e) => setSoloInviteSearch(e.target.value)}
                      placeholder="Find a mind to bring in…"
                      className="w-full rounded-full bg-surface border border-rule px-3 py-1.5 text-xs text-ink placeholder:text-muted/70 focus:outline-none focus:border-brass"
                    />
                    <div className="max-h-56 overflow-y-auto space-y-0.5 pr-0.5">
                      {soloInviteCandidates.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => void handleUpgradeSoloToRoom(p.id)}
                          className="w-full text-left rounded-xl px-2.5 py-1.5 text-xs text-ink hover:bg-surface transition-colors"
                        >
                          <div className="truncate font-medium">{p.name}</div>
                          <div className="text-[11px] text-muted truncate">{p.essence}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <select
              aria-label="Active model"
              data-testid="model-switcher"
              value={
                settings.backend === 'direct'
                  ? `ollama:${settings.directModel}`
                  : settings.backend === 'webllm'
                    ? 'webllm'
                    : 'library'
              }
              onChange={(e) => handleSwitchQuickModel(e.target.value)}
              className="rounded-full bg-surface border border-rule hover:border-brass/60 px-3 py-1.5 text-xs text-ink focus:outline-none focus:border-brass transition-colors"
            >
              {LOCAL_OLLAMA_MODELS.map((m) => (
                <option key={m.id} value={`ollama:${m.id}`}>
                  {m.shortLabel} (Local GPU)
                </option>
              ))}
              {settings.backend === 'direct' &&
                !LOCAL_OLLAMA_MODELS.some((m) => m.id === settings.directModel) && (
                  <option value={`ollama:${settings.directModel}`}>
                    {settings.directModel} (Local GPU)
                  </option>
                )}
              <option value="webllm">Browser WebGPU (Offline)</option>
              <option value="library">Direct Library (Quotes only)</option>
            </select>
            <VoiceControl
              active={voiceActive}
              state={voiceState}
              mode={voiceMode}
              status={voiceStatus}
              error={voiceError}
              disabled={isRoom}
              disabledReason="Voice mode is available in solo chats (multi-speaker voice coming soon)"
              onToggle={toggleVoice}
              onModeChange={(m) => {
                setVoiceMode(m);
                void voiceRef.current?.setMode(m);
              }}
              onPttDown={() => void voiceRef.current?.startPushToTalk()}
              onPttUp={() => void voiceRef.current?.stopPushToTalk()}
            />
            <OfflineBadge />
          </div>
        </div>
      </header>

      <div className="max-w-6xl w-full mx-auto flex-1 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-8 px-5 sm:px-7 py-7">
        {/* Reading folio column */}
        <main className="flex flex-col min-w-0">
          <div className="w-full max-w-[68ch] mx-auto flex-1 flex flex-col">
            {isRoom && conversation && (
              <RoomRosterBar
                participantIds={conversation.participants ?? []}
                activeSpeakerId={roomLiveState?.activeSpeakerId}
                speakerIndex={roomLiveState?.speakerIndex}
                totalSpeakers={roomLiveState?.totalSpeakers}
                upNextIds={upNextIds}
                generating={generating}
                canAnotherRound={
                  conversation.turns.length > 0 &&
                  (conversation.participants?.length ?? 0) >= 2
                }
                onMention={handleInsertMention}
                onRemove={(pid) => void handleRemoveParticipant(pid)}
                onInvite={(ids, chimeInNow) => void handleInviteParticipants(ids, chimeInNow)}
                onAnotherRound={() => void runRoomRound(null)}
              />
            )}

            {fixedPersona && (
              <div className="border-b border-rule/80 pb-4 mb-6 space-y-1">
                <p className="text-sm text-muted">{fixedPersona.essence}</p>
                <p className="text-xs text-muted/80">
                  Library: {fixedPersona.libraryNote}
                </p>
              </div>
            )}

            {modelProgress && (
              <div className="mb-4">
                <ModelLoader progress={modelProgress.frac} label={modelProgress.text} />
              </div>
            )}

            {backendError && (
              <div className="mb-4">
                <BackendBanner
                  message={backendError}
                  onUseDirectLibrary={handleUseDirectLibrary}
                  onUseSmallerModel={handleUseSmallerModel}
                  onUseOllama={handleUseOllama}
                  onDismiss={() => setBackendError(null)}
                />
              </div>
            )}

            <div className="flex-1 space-y-8 pb-8">
              {conversation?.turns.length === 0 && (
                <div className="reading-folio text-muted text-base py-6">
                  {isRoom
                    ? 'Ask a question below to begin the roundtable. Every mind suited to the question will weigh in sequentially, debate each other by name, and then hand the floor back to you.'
                    : fixedPersona
                      ? `You are in the reading room with ${fixedPersona.name}. Write or speak a question to draw from their works.`
                      : 'Ask any question below or switch on voice mode. Pantheon will choose the thinker whose own library speaks most directly to it.'}
                </div>
              )}

              {conversation?.turns.map((turn, idx) => (
                <MessageView
                  key={`${idx}-${turn.role}-${turn.personaId ?? ''}`}
                  turn={turn}
                  selected={idx === selectedTurnIdx}
                  disabled={generating}
                  inRoom={isRoom}
                  loadingStatus={
                    generating && idx === conversation.turns.length - 1
                      ? (modelProgress?.text ?? 'Consulting primary sources…')
                      : null
                  }
                  onSelectSources={() => {
                    if (turn.role === 'assistant') setSelectedTurnIdx(idx);
                  }}
                  onEditUserTurn={
                    turn.role === 'user'
                      ? (newText, att) => void handleEditUserTurn(idx, newText, att)
                      : undefined
                  }
                  onReplyMention={
                    isRoom && turn.role === 'assistant' ? handleInsertMention : undefined
                  }
                  onAskAnother={
                    !isRoom && turn.role === 'assistant'
                      ? (otherId) => {
                          for (let j = idx - 1; j >= 0; j--) {
                            if (conversation.turns[j].role === 'user') {
                              void sendMessage(conversation.turns[j].content, {
                                overridePersonaId: otherId,
                                attachments: conversation.turns[j].attachments,
                              });
                              break;
                            }
                          }
                        }
                      : undefined
                  }
                />
              ))}
              <div ref={bottomRef} />
            </div>

            <div className="sticky bottom-4 w-full">
              <Composer
                variant="dock"
                generating={generating}
                insertMention={mentionTrigger}
                onSubmit={(t, att) => void sendMessage(t, { attachments: att })}
                onStop={() => abortRef.current?.abort()}
                placeholder={
                  isRoom
                    ? 'Join the debate, or use @Name to address or invite a thinker…'
                    : fixedPersona
                      ? `Write to ${fixedPersona.shortName}…`
                      : 'Ask Pantheon, or name a thinker…'
                }
              />
            </div>
          </div>
        </main>

        {/* Right margin: verbatim source passages */}
        <div className="hidden lg:block border-l border-rule/80 pl-6">
          <div className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto pr-1">
            <SourcesMargin
              speakerName={activeSpeaker?.shortName}
              passages={activeTurn?.sources ?? []}
              libraryMissing={activeTurn?.libraryMissing}
            />
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export default function ConversationPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-canvas text-muted p-10 text-sm">
          Loading conversation…
        </div>
      }
    >
      <ConversationInner />
    </Suspense>
  );
}
