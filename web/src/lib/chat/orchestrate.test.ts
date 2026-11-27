import { describe, it, expect } from 'vitest';
import {
  composePromptWithAttachments,
  generateReply,
  generateRoomRound,
  generateSmartTitle,
  makeConversationTitle,
  renameConversation,
  sanitizeGeneratedTitle,
  truncateConversationAt,
  type Conversation,
} from './orchestrate';
import { getPersona } from '../personas/registry';
import { LibraryUnavailableError, type Library } from '../library/loader';
import type { LLMBackend, LLMSettings } from '../llm/types';
import type { RouterData } from '../router/route';

const fakeSettings: LLMSettings = {
  backend: 'direct',
  webllmModel: 'Qwen3-8B-q4f16_1-MLC',
  directUrl: 'http://localhost:11434/v1',
  directModel: 'qwen3:8b',
  thinkFirst: false,
};

function makeFakeBackend(replyText = 'From The Prince: keep your own arms.'): LLMBackend {
  return {
    id: 'direct',
    async init() {},
    async generate(_msgs, opts) {
      if (opts.signal?.aborted) throw new Error('Aborted');
      opts.onToken(replyText);
      return replyText;
    },
  };
}

function makeFakeLib(): Library {
  const vectors = new Int8Array(384);
  vectors[0] = 127;
  return {
    meta: {
      id: 'machiavelli',
      model: 'bge-small-en-v1.5',
      dim: 384,
      count: 1,
      words: 12,
      works: [{ idx: 0, title: 'The Prince', type: 'book', translator: 'Marriott', year: 1908, source: 'gutenberg' }],
      builtAt: '',
    },
    chunks: [{ w: 0, s: 'Chapter XIII', t: 'Without its own arms, no principality is safe.' }],
    vectors,
  };
}

const fakeRouter: RouterData = {
  model: 'bge-small-en-v1.5',
  dim: 384,
  personas: {
    machiavelli: {
      profile: [1, ...Array(383).fill(0)],
      samples: Buffer.from(new Int8Array([127, ...Array(383).fill(0)]).buffer).toString('base64'),
      n: 1,
    },
    seneca: {
      profile: [0, 1, ...Array(382).fill(0)],
      samples: Buffer.from(new Int8Array([0, 127, ...Array(382).fill(0)]).buffer).toString('base64'),
      n: 1,
    },
  },
};

describe('chat orchestration', () => {
  it('auto mode uses router and attaches sources', async () => {
    const conv: Conversation = { id: 'c1', title: 'New', mode: 'auto', turns: [], updatedAt: 0 };
    const qvec = new Float32Array(384);
    qvec[0] = 1;
    let routedTo = '';

    const turn = await generateReply(conv, 'How do I hold power?', {
      backend: makeFakeBackend(),
      settings: fakeSettings,
      voice: false,
      onToken: () => {},
      onRoute: (r) => {
        routedTo = r.personaId;
      },
      embedQueryFn: async () => qvec,
      loadRouterFn: async () => fakeRouter,
      loadLibraryFn: async () => makeFakeLib(),
    });

    expect(routedTo).toBe('machiavelli');
    expect(turn.personaId).toBe('machiavelli');
    expect(turn.sources?.length).toBeGreaterThan(0);
    expect(turn.libraryMissing).toBeFalsy();
  });

  it('fixed mode skips router and uses fixedPersonaId', async () => {
    const conv: Conversation = {
      id: 'c2',
      title: 'Fixed',
      mode: 'fixed',
      fixedPersonaId: 'seneca',
      turns: [],
      updatedAt: 0,
    };
    const qvec = new Float32Array(384);
    qvec[0] = 1;
    let routerCalled = false;

    const turn = await generateReply(conv, 'Tell me about time.', {
      backend: makeFakeBackend('Guard your hours.'),
      settings: fakeSettings,
      voice: false,
      onToken: () => {},
      onRoute: () => {},
      embedQueryFn: async () => qvec,
      loadRouterFn: async () => {
        routerCalled = true;
        return fakeRouter;
      },
      loadLibraryFn: async () => makeFakeLib(),
    });

    expect(routerCalled).toBe(false);
    expect(turn.personaId).toBe('seneca');
  });

  it('sets libraryMissing=true and still replies when library fails to load', async () => {
    const conv: Conversation = {
      id: 'c3',
      title: 'Offline missing lib',
      mode: 'fixed',
      fixedPersonaId: 'machiavelli',
      turns: [],
      updatedAt: 0,
    };
    const turn = await generateReply(conv, 'Speak from principles.', {
      backend: makeFakeBackend('Even without my books, judge men by results.'),
      settings: fakeSettings,
      voice: false,
      onToken: () => {},
      onRoute: () => {},
      embedQueryFn: async () => new Float32Array(384),
      loadRouterFn: async () => fakeRouter,
      loadLibraryFn: async () => {
        throw new LibraryUnavailableError('machiavelli');
      },
    });

    expect(turn.libraryMissing).toBe(true);
    expect(turn.sources).toEqual([]);
    expect(turn.content).toContain('judge men by results');
  });

  it('abort signal stops generation', async () => {
    const conv: Conversation = {
      id: 'c4',
      title: 'Abort',
      mode: 'fixed',
      fixedPersonaId: 'machiavelli',
      turns: [],
      updatedAt: 0,
    };
    const ctrl = new AbortController();
    ctrl.abort();

    await expect(
      generateReply(conv, 'Stop right away', {
        backend: makeFakeBackend(),
        settings: fakeSettings,
        voice: false,
        onToken: () => {},
        onRoute: () => {},
        signal: ctrl.signal,
        embedQueryFn: async () => new Float32Array(384),
        loadRouterFn: async () => fakeRouter,
        loadLibraryFn: async () => makeFakeLib(),
      }),
    ).rejects.toThrow(/Abort/i);
  });

  it('renameConversation updates title cleanly and preserves existing title on blank input', () => {
    const conv: Conversation = {
      id: 'c5',
      title: 'Original title',
      mode: 'fixed',
      fixedPersonaId: 'machiavelli',
      turns: [],
      updatedAt: 100,
    };
    const renamed = renameConversation(conv, '  Notes on Renaissance Power  ');
    expect(renamed.title).toBe('Notes on Renaissance Power');
    expect(renamed.updatedAt).toBeGreaterThan(100);

    const blank = renameConversation(renamed, '   ');
    expect(blank.title).toBe('Notes on Renaissance Power');
  });

  it('truncateConversationAt drops the edited turn and all subsequent turns so conversation restarts cleanly', () => {
    const conv: Conversation = {
      id: 'c6',
      title: 'Long chat',
      mode: 'fixed',
      fixedPersonaId: 'machiavelli',
      turns: [
        { role: 'user', content: 'Q1' },
        { role: 'assistant', personaId: 'machiavelli', content: 'A1' },
        { role: 'user', content: 'Q2 old' },
        { role: 'assistant', personaId: 'machiavelli', content: 'A2 old' },
        { role: 'user', content: 'Q3 old' },
        { role: 'assistant', personaId: 'machiavelli', content: 'A3 old' },
      ],
      updatedAt: 100,
    };
    const truncated = truncateConversationAt(conv, 2);
    expect(truncated.turns).toHaveLength(2);
    expect(truncated.turns.map((t) => t.content)).toEqual(['Q1', 'A1']);
  });

  it('composePromptWithAttachments appends local file text cleanly while preserving original question', () => {
    const combined = composePromptWithAttachments('Critique my strategy.', [
      { id: 'f1', name: 'plan.md', size: 42, text: 'We will expand into three markets at once.' },
    ]);
    expect(combined).toContain('Critique my strategy.');
    expect(combined).toContain('plan.md');
    expect(combined).toContain('three markets at once');
    expect(composePromptWithAttachments('No files here.', [])).toBe('No files here.');
  });

  it('makeConversationTitle creates concise 2-3 word topic summaries instead of raw questions', () => {
    expect(makeConversationTitle('What would Machiavelli say about hiring mercenaries?')).toBe(
      'Hiring Mercenaries',
    );
    expect(makeConversationTitle('How does Warren Buffett spot a durable business moat?')).toBe(
      'Durable Business Moat',
    );
    expect(makeConversationTitle('Ask Seneca how to stay steady when everything feels urgent')).toBe(
      'Stay Steady Urgent',
    );
    expect(makeConversationTitle('Can you explain compound interest?')).toBe('Compound Interest');
    expect(makeConversationTitle('   ')).toBe('New Chat');
  });

  it('sanitizeGeneratedTitle strips thinking blocks, quotes, markdown, and prefixes', () => {
    expect(sanitizeGeneratedTitle('<think>hmm</think>\nTitle: "Mercenary Risk Analysis."')).toBe(
      'Mercenary Risk Analysis',
    );
    expect(sanitizeGeneratedTitle('**Durable Business Moats**!')).toBe('Durable Business Moats');
    expect(sanitizeGeneratedTitle('   ')).toBeNull();
  });

  it('generateSmartTitle calls active LLM with disableThinking=true and skips library/fake backends', async () => {
    let passedDisableThink: boolean | undefined;
    const mockBackend: LLMBackend = {
      id: 'direct',
      async init() {},
      async generate(_msgs, opts) {
        passedDisableThink = opts.disableThinking;
        return '"Mercenary Risks"';
      },
    };
    const title = await generateSmartTitle(
      'What would Machiavelli say about hiring mercenaries?',
      'Mercenaries are dangerous and disloyal.',
      mockBackend,
    );
    expect(passedDisableThink).toBe(true);
    expect(title).toBe('Mercenary Risks');

    const fakeSkipped = await generateSmartTitle('Q', 'A', { ...mockBackend, id: 'fake' });
    expect(fakeSkipped).toBeNull();
  });

  it('generateRoomRound runs a sequential multi-speaker round with isolated libraries, single embedding, and disableThinking=true', async () => {
    const conv: Conversation = {
      id: 'room-1',
      title: 'Debate on Power',
      mode: 'room',
      participants: ['machiavelli', 'seneca', 'sun-tzu'],
      turns: [],
      updatedAt: 0,
    };
    let embedCalls = 0;
    const loadedLibs: string[] = [];
    const seenHistoryCounts: number[] = [];
    const seenDisableThink: boolean[] = [];

    const mockBackend: LLMBackend = {
      id: 'direct',
      async init() {},
      async generate(msgs, opts) {
        seenDisableThink.push(Boolean(opts.disableThinking));
        seenHistoryCounts.push(msgs.length);
        const sys = msgs[0].content;
        const name = sys.match(/^You are ([^(\n]+)/)?.[1]?.trim() ?? 'Speaker';
        const reply = `Point from ${name}: strategy demands clarity and discipline.`;
        opts.onToken(reply);
        return reply;
      },
    };

    const result = await generateRoomRound(conv, 'Should leaders be feared or loved?', {
      backend: mockBackend,
      settings: fakeSettings,
      embedQueryFn: async () => {
        embedCalls++;
        return new Float32Array(384);
      },
      loadRouterFn: async () => fakeRouter,
      loadLibraryFn: async (id) => {
        loadedLibs.push(id);
        return makeFakeLib();
      },
    });

    expect(result.aborted).toBe(false);
    expect(embedCalls).toBe(1);
    expect(loadedLibs).toEqual(['machiavelli', 'seneca', 'sun-tzu']);
    expect(result.turns.map((t) => t.personaId)).toEqual(['machiavelli', 'seneca', 'sun-tzu']);
    expect(seenDisableThink).toEqual([true, true, true]);
    // Each subsequent speaker sees the previous speaker's reply in chronological order
    expect(seenHistoryCounts[1]).toBeGreaterThan(seenHistoryCounts[0]);
    expect(seenHistoryCounts[2]).toBeGreaterThan(seenHistoryCounts[1]);
  });

  it('generateRoomRound honors Turn 1 @Name precedence and auto-invites unseated @Name on follow-ups', async () => {
    const pool = ['machiavelli', 'seneca', 'sun-tzu', 'aristotle']
      .map((id) => getPersona(id)!)
      .filter(Boolean);

    // Turn 1 with empty participants + @Seneca @Machiavelli -> ONLY those two seated & speak
    const turn1Conv: Conversation = {
      id: 'room-2',
      title: 'Direct @Mention',
      mode: 'room',
      participants: [],
      roomAutoSelect: true,
      turns: [],
      updatedAt: 0,
    };
    const res1 = await generateRoomRound(turn1Conv, '@Seneca @Machiavelli debate fear vs virtue', {
      backend: makeFakeBackend('Focused response.'),
      settings: fakeSettings,
      availablePersonas: pool,
      embedQueryFn: async () => new Float32Array(384),
      loadRouterFn: async () => fakeRouter,
      loadLibraryFn: async () => makeFakeLib(),
    });
    expect(res1.participants).toEqual(['seneca', 'machiavelli']);
    expect(res1.turns.map((t) => t.personaId)).toEqual(['seneca', 'machiavelli']);

    // Follow-up @Aristotle (unseated) -> auto-invites Aristotle & only Aristotle replies
    const turn2Conv: Conversation = {
      ...turn1Conv,
      participants: res1.participants,
      turns: [{ role: 'user', content: '@Seneca @Machiavelli debate fear vs virtue' }, ...res1.turns],
    };
    const res2 = await generateRoomRound(turn2Conv, '@Aristotle what do you think of both?', {
      backend: makeFakeBackend('Virtue is a mean between extremes.'),
      settings: fakeSettings,
      availablePersonas: pool,
      embedQueryFn: async () => new Float32Array(384),
      loadRouterFn: async () => fakeRouter,
      loadLibraryFn: async () => makeFakeLib(),
    });
    expect(res2.newlyInvited).toEqual(['aristotle']);
    expect(res2.participants).toEqual(['seneca', 'machiavelli', 'aristotle']);
    expect(res2.turns.map((t) => t.personaId)).toEqual(['aristotle']);
  });

  it('generateRoomRound supports autonomous Another round (userText=null) and preserves completed turns on mid-round Stop', async () => {
    const conv: Conversation = {
      id: 'room-3',
      title: 'Roundtable',
      mode: 'room',
      participants: ['machiavelli', 'seneca', 'sun-tzu'],
      turns: [
        { role: 'user', content: 'What makes an empire endure?' },
        { role: 'assistant', personaId: 'machiavelli', content: 'Own arms and realistic laws.' },
      ],
      updatedAt: 0,
    };

    const ctrl = new AbortController();
    let speakerCalls = 0;
    const abortingBackend: LLMBackend = {
      id: 'direct',
      async init() {},
      async generate(_msgs, opts) {
        speakerCalls++;
        if (speakerCalls === 1) {
          const text = 'First speaker finishes cleanly before user clicks Stop.';
          opts.onToken(text);
          return text;
        }
        // Second speaker streams > 20 chars then user clicks Stop
        opts.onToken('Second speaker begins a thoughtful rebuttal about civic virtue');
        ctrl.abort();
        throw new Error('Generation aborted');
      },
    };

    const res = await generateRoomRound(conv, null, {
      backend: abortingBackend,
      settings: fakeSettings,
      signal: ctrl.signal,
      embedQueryFn: async () => new Float32Array(384),
      loadRouterFn: async () => fakeRouter,
      loadLibraryFn: async () => makeFakeLib(),
    });

    expect(res.aborted).toBe(true);
    expect(res.turns).toHaveLength(2);
    expect(res.turns[0].personaId).toBe('machiavelli');
    expect(res.turns[1].personaId).toBe('seneca');
    expect(res.turns[1].content).toContain('thoughtful rebuttal');
  });
});
