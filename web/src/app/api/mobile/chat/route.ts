import type { NextRequest } from 'next/server';
import {
  isValidArchiveId,
  readArchivedConversation,
  upsertArchivedConversation,
} from '@/lib/archive/vault';
import type { Attachment } from '@/lib/chat/attachments';
import {
  generateReply,
  generateSmartTitle,
  makeConversationTitle,
  type Conversation,
  type StoredTurn,
} from '@/lib/chat/orchestrate';
import {
  loadServerLibrary,
  loadServerRouter,
} from '@/lib/library/server-loader';
import { LibraryOnlyBackend } from '@/lib/llm/library-only';
import { OpenAICompatBackend, unloadOllamaModel } from '@/lib/llm/openai-compat';
import { DEFAULT_LLM_SETTINGS, type LLMBackend, type LLMSettings } from '@/lib/llm/types';
import { getPersona } from '@/lib/personas/registry';
import { embedQueryServer } from '@/lib/rag/server-embedder';

export const runtime = 'nodejs';
export const maxDuration = 300;

const OLLAMA_ORIGIN = 'http://127.0.0.1:11434';
const OLLAMA_V1 = `${OLLAMA_ORIGIN}/v1`;

interface MobileChatRequest {
  conversationId?: string;
  mode?: 'auto' | 'fixed' | 'room';
  fixedPersonaId?: string;
  participants?: string[];
  roomAutoSelect?: boolean;
  overridePersonaId?: string;
  title?: string;
  titleCustomized?: boolean;
  turns?: StoredTurn[];
  message?: string;
  attachments?: Attachment[];
  backend?: 'direct' | 'library';
  model?: string;
  thinkFirst?: boolean;
  voice?: boolean;
}

async function ensureSingleVramModel(targetModel: string): Promise<void> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1200);
    const res = await fetch(`${OLLAMA_ORIGIN}/api/ps`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return;
    const json = (await res.json()) as { models?: { name?: string }[] };
    for (const m of json.models ?? []) {
      if (m.name && m.name !== targetModel) {
        await unloadOllamaModel(OLLAMA_V1, m.name);
      }
    }
  } catch {
    // Ollama may be warming up
  }
}

export async function POST(req: NextRequest) {
  let body: MobileChatRequest;
  try {
    body = (await req.json()) as MobileChatRequest;
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  }

  const convId = (body.conversationId ?? '').trim();
  const message = (body.message ?? '').trim();
  const attachments = Array.isArray(body.attachments) ? body.attachments : undefined;

  if (!isValidArchiveId(convId)) {
    return new Response(JSON.stringify({ error: 'Invalid conversationId' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  }
  if (!message && (!attachments || attachments.length === 0)) {
    return new Response(JSON.stringify({ error: 'Message or attachment required' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  }

  const effectiveMessage =
    message || 'Please read the attached file and share your perspective.';
  const mode = body.mode === 'fixed' ? 'fixed' : 'auto';
  const priorTurns = Array.isArray(body.turns) ? body.turns : [];
  const backendKind = body.backend === 'library' ? 'library' : 'direct';
  const modelId = (body.model ?? DEFAULT_LLM_SETTINGS.directModel).trim() || DEFAULT_LLM_SETTINGS.directModel;
  const thinkFirst = Boolean(body.thinkFirst);
  const voice = Boolean(body.voice);
  const isFirstTurn = priorTurns.length === 0 && !body.overridePersonaId;

  const settings: LLMSettings = {
    ...DEFAULT_LLM_SETTINGS,
    backend: backendKind,
    directUrl: OLLAMA_V1,
    directModel: modelId,
    thinkFirst,
  };

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const sendEvent = (event: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        } catch {
          // Stream closed by client
        }
      };

      const abortCtrl = new AbortController();
      const onReqAbort = () => abortCtrl.abort();
      req.signal.addEventListener('abort', onReqAbort);

      try {
        let backend: LLMBackend;
        if (backendKind === 'library') {
          backend = new LibraryOnlyBackend();
        } else {
          await ensureSingleVramModel(modelId);
          backend = new OpenAICompatBackend('direct', OLLAMA_V1, modelId, thinkFirst && !voice);
        }

        const userTurn: StoredTurn = {
          role: 'user',
          content: effectiveMessage,
          attachments: attachments?.length ? attachments : undefined,
        };

        const baseConv: Conversation = {
          id: convId,
          title:
            isFirstTurn && !body.titleCustomized
              ? makeConversationTitle(effectiveMessage)
              : (body.title?.trim() || makeConversationTitle(effectiveMessage)),
          titleCustomized: Boolean(body.titleCustomized),
          mode,
          fixedPersonaId: body.fixedPersonaId,
          turns: body.overridePersonaId ? priorTurns : [...priorTurns, userTurn],
          updatedAt: Date.now(),
        };

        if (mode === 'fixed' && body.fixedPersonaId) {
          const fp = getPersona(body.fixedPersonaId);
          if (fp) {
            sendEvent('route', {
              personaId: fp.id,
              personaName: fp.name,
              reason: '',
            });
          }
        } else if (body.overridePersonaId) {
          const op = getPersona(body.overridePersonaId);
          if (op) {
            sendEvent('route', {
              personaId: op.id,
              personaName: op.name,
              reason: `Chosen manually: ${op.shortName}`,
            });
          }
        }

        const reply = await generateReply(baseConv, effectiveMessage, {
          backend,
          settings,
          voice,
          signal: abortCtrl.signal,
          overridePersonaId: body.overridePersonaId,
          attachments,
          embedQueryFn: (q) => embedQueryServer(q, 1500),
          loadRouterFn: loadServerRouter,
          loadLibraryFn: loadServerLibrary,
          onRoute: (r) => {
            const p = getPersona(r.personaId);
            sendEvent('route', {
              personaId: r.personaId,
              personaName: p?.name ?? r.personaId,
              reason: r.reason,
            });
          },
          onToken: (tok) => {
            sendEvent('token', { text: tok });
          },
        });

        sendEvent('sources', {
          sources: reply.sources ?? [],
          libraryMissing: Boolean(reply.libraryMissing),
        });

        let finalTitle = baseConv.title;
        if (isFirstTurn && !baseConv.titleCustomized && !abortCtrl.signal.aborted) {
          const smart = await generateSmartTitle(
            effectiveMessage,
            reply.content,
            backend,
            abortCtrl.signal,
          );
          if (smart) finalTitle = smart;
        }

        const existingArchived = await readArchivedConversation(convId);
        const preserveRoom = existingArchived?.mode === 'room' || body.mode === 'room';
        const preservedParticipants =
          existingArchived?.participants ??
          (Array.isArray(body.participants) ? body.participants : undefined);
        const preservedRoomAutoSelect =
          existingArchived?.roomAutoSelect ?? body.roomAutoSelect;

        const finalized: Conversation = {
          ...baseConv,
          mode: preserveRoom ? 'room' : baseConv.mode,
          participants: preserveRoom ? preservedParticipants : undefined,
          roomAutoSelect: preserveRoom ? preservedRoomAutoSelect : undefined,
          title: finalTitle,
          turns: [...baseConv.turns, reply],
          updatedAt: Date.now(),
        };

        await upsertArchivedConversation(finalized);
        sendEvent('done', {
          conversation: finalized,
          reply,
        });
      } catch (err) {
        if (!abortCtrl.signal.aborted) {
          sendEvent('error', {
            message: err instanceof Error ? err.message : String(err),
          });
        }
      } finally {
        req.signal.removeEventListener('abort', onReqAbort);
        try {
          controller.close();
        } catch {
          // Already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    },
  });
}
