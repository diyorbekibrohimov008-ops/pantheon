import {
  loadLibrary,
  loadRouter,
  type Library,
  type RouterData,
} from '../library/loader';
import type { LLMBackend, LLMSettings } from '../llm/types';
import { getPersona, personas, visiblePersonas } from '../personas/registry';
import type { Persona } from '../personas/schema';
import { embedQuery } from '../rag/embedder';
import { retrieve, type Passage } from '../rag/retrieve';
import { routeQuery, type RouteResult } from '../router/route';
import { parseAddressedParticipants, selectRoomPanel } from '../router/room';
import type { Attachment } from './attachments';
import { buildMessages, roomMaxTokens, type ChatTurn } from './prompt';

export type { Attachment };

export interface StoredTurn extends ChatTurn {
  sources?: Passage[];
  routeReason?: string;
  reasoning?: string;
  libraryMissing?: boolean;
  attachments?: Attachment[];
}

export interface Conversation {
  id: string;
  title: string;
  titleCustomized?: boolean;
  mode: 'auto' | 'fixed' | 'room';
  fixedPersonaId?: string;
  participants?: string[];
  roomAutoSelect?: boolean;
  turns: StoredTurn[];
  updatedAt: number;
}

export interface GenerateReplyDeps {
  backend: LLMBackend;
  settings: LLMSettings;
  voice: boolean;
  onToken: (token: string) => void;
  onRoute: (result: RouteResult) => void;
  signal?: AbortSignal;
  overridePersonaId?: string;
  attachments?: Attachment[];
  embedQueryFn?: (text: string) => Promise<Float32Array>;
  loadRouterFn?: () => Promise<RouterData>;
  loadLibraryFn?: (id: string) => Promise<Library>;
  availablePersonas?: Persona[];
}

const TITLE_STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'of', 'at', 'by', 'for', 'with',
  'about', 'into', 'from', 'to', 'in', 'on', 'is', 'are', 'was', 'were', 'be',
  'been', 'being', 'am', 'do', 'does', 'did', 'have', 'has', 'had', 'will',
  'would', 'could', 'should', 'can', 'may', 'might', 'must', 'what', 'which',
  'who', 'whom', 'whose', 'when', 'where', 'why', 'how', 'whether', 'that',
  'this', 'these', 'those', 'i', 'me', 'my', 'we', 'our', 'you', 'your', 'they',
  'them', 'their', 'he', 'him', 'his', 'she', 'her', 'it', 'its', 'please',
  'tell', 'ask', 'say', 'says', 'said', 'think', 'thinks', 'explain', 'help',
  'give', 'want', 'need', 'know', 'just', 'really', 'very', 'so', 'some', 'any',
  'all', 'everything', 'something', 'anything', 'nothing', 'feels', 'feel',
  'spot', 'find', 'get', 'make', 'let', 'us', 'here', 'there', 'than', 'then',
]);

const LEADING_PHRASE_PATTERNS: RegExp[] = [
  /^(?:hey|hi|hello|please|ok|okay)\b[,!\s]*/i,
  /^(?:can|could|would|will)\s+you\s+(?:please\s+)?(?:tell\s+me|explain|help\s+me(?:\s+with)?|advise\s+me(?:\s+on)?|describe|summarize|give\s+me(?:\s+advice\s+on)?)\s+/i,
  /^what\s+(?:would|does|did|do)\s+[A-Z][\w'.-]*(?:\s+[A-Z][\w'.-]*){0,2}\s+(?:say|think|advise|write|recommend)\s+(?:about|on|regarding)\s+/i,
  /^ask\s+[A-Z][\w'.-]*(?:\s+[A-Z][\w'.-]*){0,2}\s+(?:how\s+to|what\s+to|why|about|on|regarding)\s+/i,
  /^how\s+(?:does|did|would|do)\s+[A-Z][\w'.-]*(?:\s+[A-Z][\w'.-]*){0,2}\s+(?:spot|judge|handle|deal\s+with|view|think\s+about|approach|evaluate)\s+/i,
  /^(?:what\s+is|what\s+are|what\s+was|how\s+do\s+i|how\s+to|how\s+can\s+i|why\s+do|why\s+does|why\s+is|tell\s+me\s+about|explain\s+to\s+me|i\s+want\s+to\s+know\s+about)\s+/i,
];

function toTitleWord(word: string): string {
  if (!word) return '';
  if (word.length <= 4 && word === word.toUpperCase() && /[A-Z]/.test(word)) {
    return word;
  }
  return word[0].toUpperCase() + word.slice(1).toLowerCase();
}

/**
 * Produces an instant, concise 2-4 word topic title from the user's opening message
 * (never dumping the full raw question verbatim).
 */
export function makeConversationTitle(firstUserMessage: string): string {
  let text = firstUserMessage.replace(/\s+/g, ' ').trim();
  if (!text) return 'New Chat';

  // Strip trailing question/exclamation marks and leading conversational boilerplate
  text = text.replace(/[?!.]+$/g, '').trim();
  for (const re of LEADING_PHRASE_PATTERNS) {
    text = text.replace(re, '').trim();
  }

  const rawWords = text
    .split(/\s+/)
    .map((w) => w.replace(/^[^A-Za-z0-9'-]+|[^A-Za-z0-9'-]+$/g, ''))
    .filter(Boolean);

  if (rawWords.length === 0) return 'New Chat';

  // If the stripped core is already short (1-3 words), keep it cleanly titled
  if (rawWords.length <= 3) {
    const cleanShort = rawWords.filter((w) => !TITLE_STOP_WORDS.has(w.toLowerCase()));
    const chosen = cleanShort.length > 0 ? cleanShort : rawWords;
    return chosen.map(toTitleWord).join(' ').slice(0, 38);
  }

  // Otherwise extract up to 3 core topic keywords (preserving natural order)
  const keywords = rawWords.filter((w) => {
    const low = w.toLowerCase();
    return low.length >= 2 && !TITLE_STOP_WORDS.has(low);
  });

  const picked = (keywords.length >= 2 ? keywords : rawWords).slice(0, 3);
  const title = picked.map(toTitleWord).join(' ').trim();
  if (!title) return 'New Chat';
  return title.length > 38 ? `${title.slice(0, 37)}…` : title;
}

/**
 * Sanitizes an LLM-generated short chat title into 1-5 crisp words.
 */
export function sanitizeGeneratedTitle(raw: string): string | null {
  const withoutThink = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trim();

  const firstLine = withoutThink
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean);
  if (!firstLine) return null;

  const cleaned = firstLine
    .replace(/^(?:title|topic|summary)\s*:\s*/i, '')
    .replace(/^[*#>\-•\s]+/, '')
    .replace(/[*_`~]/g, '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .replace(/[.!?:;]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned.length < 2) return null;
  const words = cleaned.split(' ').slice(0, 5);
  const finalTitle = words.join(' ').trim();
  if (finalTitle.length < 2) return null;
  return finalTitle.length > 42 ? finalTitle.slice(0, 42).trim() : finalTitle;
}

/**
 * Uses the already-loaded local LLM (zero VRAM swap, ~0.2s) to generate a concise
 * 2-4 word Gemini-style topic summary right after the first exchange.
 */
export async function generateSmartTitle(
  userText: string,
  assistantReply: string,
  backend: LLMBackend,
  signal?: AbortSignal,
): Promise<string | null> {
  if (backend.id === 'library' || backend.id === 'fake') {
    return null;
  }
  try {
    const raw = await backend.generate(
      [
        {
          role: 'system',
          content:
            'Write a very short 2 to 4 word title summarizing the conversation topic (like Gemini sidebar chat names). Output ONLY the plain title in Title Case—no quotes, no punctuation, no markdown, no explanation.',
        },
        {
          role: 'user',
          content: `User question: ${userText.slice(0, 320)}\nReply excerpt: ${assistantReply.slice(0, 220)}\n\nShort title (2-4 words):`,
        },
      ],
      {
        maxTokens: 18,
        temperature: 0.2,
        disableThinking: true,
        signal,
        onToken: () => {},
      },
    );
    return sanitizeGeneratedTitle(raw);
  } catch {
    return null;
  }
}

export function renameConversation(conv: Conversation, rawTitle: string): Conversation {
  const cleaned = rawTitle.replace(/\s+/g, ' ').trim();
  if (!cleaned) return conv;
  return {
    ...conv,
    title: cleaned.slice(0, 120),
    titleCustomized: true,
    updatedAt: Date.now(),
  };
}

export function truncateConversationAt(conv: Conversation, turnIndex: number): Conversation {
  const safeIdx = Math.max(0, Math.min(turnIndex, conv.turns.length));
  return {
    ...conv,
    turns: conv.turns.slice(0, safeIdx),
    updatedAt: Date.now(),
  };
}

export function composePromptWithAttachments(
  userText: string,
  attachments?: Attachment[],
): string {
  if (!attachments || attachments.length === 0) return userText;
  const blocks = attachments.map((att) => {
    if (!att.text) {
      return `[Attached file: ${att.name} — ${att.note || 'empty file'}]`;
    }
    const suffix = att.truncated ? '\n[…truncated for context window]' : '';
    return `[Attached file: ${att.name}]\n${att.text}${suffix}`;
  });
  return `${userText}\n\n${blocks.join('\n\n')}`;
}

function lastSpeakerId(turns: StoredTurn[]): string | null {
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].role === 'assistant' && turns[i].personaId) {
      return turns[i].personaId!;
    }
  }
  return null;
}

export async function generateReply(
  c: Conversation,
  userText: string,
  deps: GenerateReplyDeps,
): Promise<StoredTurn> {
  if (deps.signal?.aborted) {
    throw new Error('Generation aborted');
  }

  const embedFn = deps.embedQueryFn ?? embedQuery;
  const routerFn = deps.loadRouterFn ?? (() => loadRouter());
  const libraryFn = deps.loadLibraryFn ?? ((id: string) => loadLibrary(id));

  // Build query vector (skip ONNX embedder in library mode; cap first-run download wait to 1.5s so local Ollama replies start immediately)
  let qvec: Float32Array;
  if (deps.backend.id === 'library' && !deps.embedQueryFn) {
    qvec = new Float32Array(384);
  } else if (deps.embedQueryFn) {
    try {
      qvec = await embedFn(userText);
    } catch {
      qvec = new Float32Array(384);
    }
  } else {
    try {
      qvec = await Promise.race([
        embedFn(userText),
        new Promise<Float32Array>((resolve) =>
          setTimeout(() => resolve(new Float32Array(384)), 1500),
        ),
      ]);
    } catch {
      qvec = new Float32Array(384);
    }
  }

  let persona: Persona | undefined;
  let routeReason: string | undefined;

  if (deps.overridePersonaId) {
    persona = getPersona(deps.overridePersonaId);
    routeReason = persona ? `Chosen manually: ${persona.shortName}` : undefined;
  } else if (c.mode === 'fixed' && c.fixedPersonaId) {
    persona = getPersona(c.fixedPersonaId);
  } else {
    let routerData: RouterData;
    try {
      routerData = await routerFn();
    } catch {
      routerData = { model: 'bge-small-en-v1.5', dim: 384, personas: {} };
    }
    const routerIds = new Set(Object.keys(routerData.personas));
    const pool =
      deps.availablePersonas ??
      (routerIds.size > 0
        ? visiblePersonas(routerIds).filter((p) => routerIds.has(p.id))
        : visiblePersonas());
    const finalPool = pool.length > 0 ? pool : personas;
    const routed = routeQuery(
      qvec,
      userText,
      routerData,
      lastSpeakerId(c.turns),
      finalPool,
    );
    deps.onRoute(routed);
    persona = getPersona(routed.personaId) ?? finalPool[0];
    routeReason = routed.reason;
  }

  if (!persona) {
    persona = personas[0];
  }

  // Retrieve passages from this persona's isolated library
  let passages: Passage[] = [];
  let libraryMissing = false;
  try {
    const lib = await libraryFn(persona.id);
    passages = retrieve(lib, qvec, userText, deps.voice ? 4 : 6);
  } catch {
    libraryMissing = true;
    passages = [];
  }

  if (deps.signal?.aborted) {
    throw new Error('Generation aborted');
  }

  const promptUserText = composePromptWithAttachments(userText, deps.attachments);
  const historyWithAttachments: ChatTurn[] = c.turns.map((t) => ({
    ...t,
    content: t.role === 'user' ? composePromptWithAttachments(t.content, t.attachments) : t.content,
  }));

  const messages = buildMessages(persona, passages, historyWithAttachments, promptUserText, {
    budgetTokens: 8192,
    voice: deps.voice,
    thinkFirst: deps.settings.thinkFirst && !deps.voice,
  });

  const content = await deps.backend.generate(messages, {
    maxTokens: deps.voice ? 250 : 700,
    temperature: 0.7,
    signal: deps.signal,
    onToken: deps.onToken,
  });

  return {
    role: 'assistant',
    personaId: persona.id,
    content,
    sources: passages,
    routeReason,
    reasoning: deps.backend.lastReasoning || undefined,
    libraryMissing: libraryMissing || undefined,
  };
}

export interface GenerateRoomRoundDeps {
  backend: LLMBackend;
  settings: LLMSettings;
  onPanelResolved?: (info: {
    participants: string[];
    speakingOrder: string[];
    newlyInvited: string[];
    fieldLabel?: string;
  }) => void;
  onSpeakerStart?: (info: {
    personaId: string;
    speakerIndex: number;
    totalSpeakers: number;
    routeReason?: string;
  }) => void;
  onSpeakerToken?: (personaId: string, token: string, speakerIndex: number) => void;
  onSpeakerComplete?: (turn: StoredTurn, speakerIndex: number) => void | Promise<void>;
  signal?: AbortSignal;
  attachments?: Attachment[];
  /** When set (e.g. "Invite & chime in now"), only these exact persona IDs speak in this round. */
  onlyPersonaIds?: string[];
  embedQueryFn?: (text: string) => Promise<Float32Array>;
  loadRouterFn?: () => Promise<RouterData>;
  loadLibraryFn?: (id: string) => Promise<Library>;
  availablePersonas?: Persona[];
}

export interface RoomRoundResult {
  participants: string[];
  newlyInvited: string[];
  turns: StoredTurn[];
  aborted: boolean;
}

async function computeQueryVector(
  text: string,
  backendId: LLMBackend['id'],
  embedQueryFn?: (text: string) => Promise<Float32Array>,
): Promise<Float32Array> {
  const embedFn = embedQueryFn ?? embedQuery;
  if (backendId === 'library' && !embedQueryFn) {
    return new Float32Array(384);
  }
  if (embedQueryFn) {
    try {
      return await embedFn(text);
    } catch {
      return new Float32Array(384);
    }
  }
  try {
    return await Promise.race([
      embedFn(text),
      new Promise<Float32Array>((resolve) =>
        setTimeout(() => resolve(new Float32Array(384)), 1500),
      ),
    ]);
  } catch {
    return new Float32Array(384);
  }
}

/**
 * Runs one sequential live roundtable round in a Discussion Room.
 * - Embeds the topic once per round.
 * - Dynamically gathers all thinkers clearing the relevance bar when auto-selecting (no 3-person cap).
 * - Honors `@Name` addressing (including Turn 1 `@Name` precedence and auto-inviting unseated `@Name`).
 * - Supports `"Another round"` (`userText === null`) and `"Invite & chime in now"` (`onlyPersonaIds`).
 * - Each speaker reads strictly from their own primary-source library (`k = 4`) and responds to earlier speakers by name.
 * - Stopping mid-round preserves every completed reply plus any partial reply > 20 chars.
 */
export async function generateRoomRound(
  c: Conversation,
  userText: string | null,
  deps: GenerateRoomRoundDeps,
): Promise<RoomRoundResult> {
  const initialSeated = [...(c.participants ?? [])].filter((id) => Boolean(getPersona(id)));
  if (deps.signal?.aborted) {
    return { participants: initialSeated, newlyInvited: [], turns: [], aborted: true };
  }

  const routerFn = deps.loadRouterFn ?? (() => loadRouter());
  const libraryFn = deps.loadLibraryFn ?? ((id: string) => loadLibrary(id));

  // Choose retrieval text: explicit user message, or latest user turn / title for autonomous rounds
  let retrievalText = (userText ?? '').trim();
  if (!retrievalText) {
    for (let i = c.turns.length - 1; i >= 0; i--) {
      if (c.turns[i].role === 'user' && c.turns[i].content.trim()) {
        retrievalText = c.turns[i].content.trim();
        break;
      }
    }
    if (!retrievalText) {
      retrievalText = c.title || 'roundtable discussion';
    }
  }

  const qvec = await computeQueryVector(retrievalText, deps.backend.id, deps.embedQueryFn);
  if (deps.signal?.aborted) {
    return { participants: initialSeated, newlyInvited: [], turns: [], aborted: true };
  }

  const allPool = deps.availablePersonas ?? visiblePersonas();
  const validPool = allPool.length > 0 ? allPool : personas;

  let seatedIds = [...initialSeated];
  let speakingOrder: string[] = [];
  let newlyInvited: string[] = [];
  const reasons: Record<string, string> = {};
  let fieldLabel: string | undefined;

  async function runAutoSelect(promptForSelection: string) {
    let routerData: RouterData;
    try {
      routerData = await routerFn();
    } catch {
      routerData = { model: 'bge-small-en-v1.5', dim: 384, personas: {} };
    }
    const routerIds = new Set(Object.keys(routerData.personas));
    const routerPool =
      deps.availablePersonas ??
      (routerIds.size > 0
        ? visiblePersonas(routerIds).filter((p) => routerIds.has(p.id))
        : visiblePersonas());
    const finalPool = routerPool.length > 0 ? routerPool : personas;
    const panel = selectRoomPanel(qvec, promptForSelection, routerData, finalPool);
    seatedIds = [...panel.personaIds];
    speakingOrder = [...panel.personaIds];
    fieldLabel = panel.fieldLabel;
    Object.assign(reasons, panel.reasons);
  }

  const explicitOnly = (deps.onlyPersonaIds ?? []).filter((id) => Boolean(getPersona(id)));
  if (explicitOnly.length > 0) {
    for (const id of explicitOnly) {
      if (!seatedIds.includes(id)) {
        seatedIds.push(id);
        newlyInvited.push(id);
      }
      reasons[id] = 'Invited to chime in';
    }
    speakingOrder = Array.from(new Set(explicitOnly));
  } else if (userText === null) {
    if (seatedIds.length === 0) {
      await runAutoSelect(retrievalText);
    } else {
      speakingOrder = [...seatedIds];
      for (const id of speakingOrder) {
        reasons[id] = 'Continuing roundtable debate';
      }
    }
  } else {
    const seatedPersonas = seatedIds
      .map((id) => getPersona(id))
      .filter((p): p is Persona => Boolean(p));
    const { addressed, newlyInvited: invitedViaMention } = parseAddressedParticipants(
      userText,
      seatedPersonas,
      validPool,
    );

    if (c.turns.length === 0 && seatedIds.length === 0 && addressed.length > 0) {
      // Turn 1 @Name precedence: seat and speak ONLY with the explicitly tagged minds
      seatedIds = addressed.map((p) => p.id);
      speakingOrder = [...seatedIds];
      newlyInvited = [...seatedIds];
      for (const id of seatedIds) {
        reasons[id] = 'Addressed via @mention';
      }
    } else if (seatedIds.length === 0) {
      await runAutoSelect(userText);
    } else if (addressed.length > 0) {
      for (const p of invitedViaMention) {
        if (!seatedIds.includes(p.id)) {
          seatedIds.push(p.id);
          newlyInvited.push(p.id);
        }
      }
      speakingOrder = addressed.map((p) => p.id);
      const invitedSet = new Set(newlyInvited);
      for (const id of speakingOrder) {
        reasons[id] = invitedSet.has(id) ? 'Invited via @mention' : 'Addressed via @mention';
      }
    } else {
      speakingOrder = [...seatedIds];
    }
  }

  deps.onPanelResolved?.({
    participants: [...seatedIds],
    speakingOrder: [...speakingOrder],
    newlyInvited: [...newlyInvited],
    fieldLabel,
  });

  const seatedPersonas = seatedIds
    .map((id) => getPersona(id))
    .filter((p): p is Persona => Boolean(p));

  const promptUserText =
    userText !== null ? composePromptWithAttachments(userText, deps.attachments) : null;

  // Normalize prior history (avoid duplicating the current userText if the caller already appended it)
  const rawPrior = [...c.turns];
  if (
    userText !== null &&
    rawPrior.length > 0 &&
    rawPrior[rawPrior.length - 1].role === 'user' &&
    rawPrior[rawPrior.length - 1].content === userText
  ) {
    rawPrior.pop();
  }
  const priorTurns: ChatTurn[] = rawPrior.map((t) => ({
    ...t,
    content: t.role === 'user' ? composePromptWithAttachments(t.content, t.attachments) : t.content,
  }));

  const producedTurns: StoredTurn[] = [];
  const roundReplies: ChatTurn[] = [];
  let aborted = false;

  for (let i = 0; i < speakingOrder.length; i++) {
    if (deps.signal?.aborted) {
      aborted = true;
      break;
    }

    const persona = getPersona(speakingOrder[i]);
    if (!persona) continue;

    deps.onSpeakerStart?.({
      personaId: persona.id,
      speakerIndex: i,
      totalSpeakers: speakingOrder.length,
      routeReason: reasons[persona.id],
    });

    // Strict isolated primary-source retrieval for this speaker (k = 4)
    let passages: Passage[] = [];
    let libraryMissing = false;
    try {
      const lib = await libraryFn(persona.id);
      passages = retrieve(lib, qvec, retrievalText, 4);
    } catch {
      libraryMissing = true;
      passages = [];
    }

    if (deps.signal?.aborted) {
      aborted = true;
      break;
    }

    let historyForSpeaker: ChatTurn[];
    let promptForSpeaker: string;
    if (promptUserText !== null && explicitOnly.length === 0) {
      if (i === 0) {
        historyForSpeaker = priorTurns;
        promptForSpeaker = promptUserText;
      } else {
        historyForSpeaker = [
          ...priorTurns,
          { role: 'user', content: promptUserText },
          ...roundReplies,
        ];
        promptForSpeaker = `Now it is your turn to speak at the roundtable, ${persona.shortName}. Respond to the user's question above and directly engage with what the earlier speakers just said.`;
      }
    } else if (explicitOnly.length > 0) {
      historyForSpeaker = [...priorTurns, ...roundReplies];
      promptForSpeaker = `You have just been invited to join this roundtable, ${persona.shortName}. Weigh in directly on the discussion above in your own voice.`;
    } else {
      historyForSpeaker = [...priorTurns, ...roundReplies];
      promptForSpeaker = `Continue the roundtable debate, ${persona.shortName}. Respond directly to the arguments and disagreements raised by the other thinkers above.`;
    }

    const messages = buildMessages(persona, passages, historyForSpeaker, promptForSpeaker, {
      budgetTokens: 8192,
      voice: false,
      thinkFirst: false,
      room: {
        participants: seatedPersonas,
        speakerIndex: i,
        totalSpeakers: speakingOrder.length,
        isAutonomousRound: userText === null && explicitOnly.length === 0,
      },
    });

    let partial = '';
    try {
      const content = await deps.backend.generate(messages, {
        maxTokens: roomMaxTokens(speakingOrder.length),
        temperature: 0.75,
        disableThinking: true,
        signal: deps.signal,
        onToken: (tok) => {
          partial += tok;
          deps.onSpeakerToken?.(persona.id, tok, i);
        },
      });

      const turn: StoredTurn = {
        role: 'assistant',
        personaId: persona.id,
        content,
        sources: passages,
        routeReason: reasons[persona.id],
        libraryMissing: libraryMissing || undefined,
      };
      producedTurns.push(turn);
      roundReplies.push({ role: 'assistant', personaId: persona.id, content });
      await deps.onSpeakerComplete?.(turn, i);
    } catch (err) {
      const isAbort =
        Boolean(deps.signal?.aborted) || (err instanceof Error && /abort/i.test(err.message));
      if (isAbort) {
        aborted = true;
        const trimmedPartial = partial.trim();
        if (trimmedPartial.length > 20) {
          const partialTurn: StoredTurn = {
            role: 'assistant',
            personaId: persona.id,
            content: trimmedPartial,
            sources: passages,
            routeReason: reasons[persona.id],
            libraryMissing: libraryMissing || undefined,
          };
          producedTurns.push(partialTurn);
          await deps.onSpeakerComplete?.(partialTurn, i);
        }
        break;
      }
      throw err;
    }
  }

  return {
    participants: seatedIds,
    newlyInvited,
    turns: producedTurns,
    aborted,
  };
}
