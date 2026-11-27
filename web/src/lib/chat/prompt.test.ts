import { describe, it, expect } from 'vitest';
import { buildMessages, roomMaxTokens } from './prompt';
import type { Persona } from '../personas/schema';

const machiavelli: Persona = {
  id: 'machiavelli',
  name: 'Niccolò Machiavelli',
  shortName: 'Machiavelli',
  aliases: ['Machiavelli'],
  born: '1469',
  died: '1527',
  fields: ['power', 'politics'],
  modern: false,
  byo: false,
  essence: 'Florentine statesman.',
  bio: 'Secretary of the Second Chancery.',
  style: ['Crisp dilemmas', 'Historical examples', 'No moralizing', 'Dry wit', 'Direct'],
  beliefs: ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'],
  eraNote: 'Treat modern software companies as principalities.',
  libraryNote: 'The Prince, Discourses',
  voice: 'bm_george',
  examples: [
    { user: 'Q1', reply: 'A1' },
    { user: 'Q2', reply: 'A2' },
    { user: 'Q3', reply: 'A3' },
  ],
};

describe('prompt builder', () => {
  it('includes retrieved passages with work titles', () => {
    const msgs = buildMessages(
      machiavelli,
      [{ work: 'The Prince', section: 'Chapter XVII', text: 'It is much safer to be feared than loved.', score: 0.9 }],
      [],
      'Should a founder be feared or loved?',
      { budgetTokens: 8192, voice: false, thinkFirst: false },
    );
    expect(msgs[0].role).toBe('system');
    expect(msgs[0].content).toContain('The Prince');
    expect(msgs[0].content).toContain('Chapter XVII');
    expect(msgs[0].content).toContain('safer to be feared than loved');
  });

  it('trims oldest history turns to fit budget while preserving recent turns', () => {
    const longHistory = Array.from({ length: 40 }, (_, i) => ({
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      personaId: i % 2 === 1 ? 'machiavelli' : undefined,
      content: `Turn ${i}: ` + 'word '.repeat(120),
    }));
    const msgs = buildMessages(machiavelli, [], longHistory, 'Latest question', {
      budgetTokens: 4200,
      voice: false,
      thinkFirst: false,
    });
    const combined = msgs.map((m) => m.content).join('\n');
    expect(combined).not.toContain('Turn 0:');
    expect(combined).toContain('Turn 38:');
    expect(combined).toContain('Turn 39:');
    expect(msgs[msgs.length - 1].content).toBe('Latest question');
  });

  it('voice mode adds brevity and plain-speech rule', () => {
    const msgs = buildMessages(machiavelli, [], [], 'Speak plainly.', {
      budgetTokens: 8192,
      voice: true,
      thinkFirst: false,
    });
    expect(msgs[0].content).toMatch(/120 words/i);
    expect(msgs[0].content).toMatch(/no lists|markdown/i);
  });

  it('attributes turns from other personas with readable display names', () => {
    const msgs = buildMessages(
      machiavelli,
      [],
      [
        { role: 'user', content: 'What is tranquility?' },
        { role: 'assistant', personaId: 'seneca', content: 'Value your time above gold.' },
      ],
      'And how does a statesman view time?',
      { budgetTokens: 8192, voice: false, thinkFirst: false },
    );
    const assistantMsg = msgs.find((m) => m.role === 'assistant');
    expect(assistantMsg?.content).toContain('[Lucius Annaeus Seneca]:');
  });

  it('mandates natural first-person modern conversational English without archaic prose', () => {
    const msgs = buildMessages(machiavelli, [], [], 'Explain power.', {
      budgetTokens: 8192,
      voice: false,
      thinkFirst: false,
    });
    expect(msgs[0].content).toMatch(/first person.*I.*me.*my/i);
    expect(msgs[0].content).toMatch(/modern conversational English/i);
    expect(msgs[0].content).toMatch(/archaic/i);
  });

  it('adds roundtable debate instructions, scales token caps, and preserves opening user topic on large panels', () => {
    expect(roomMaxTokens(3)).toBe(340);
    expect(roomMaxTokens(6)).toBe(260);
    expect(roomMaxTokens(10)).toBe(210);

    const senecaLike: Persona = { ...machiavelli, id: 'seneca', name: 'Lucius Annaeus Seneca', shortName: 'Seneca' };
    const longPanelHistory = [
      { role: 'user' as const, content: 'OPENING_TOPIC: Should rulers prioritize virtue or survival?' },
      ...Array.from({ length: 24 }, (_, i) => ({
        role: 'assistant' as const,
        personaId: i % 2 === 0 ? 'seneca' : 'machiavelli',
        content: `Speaker turn ${i}: ` + 'debate '.repeat(90),
      })),
    ];
    const msgs = buildMessages(
      machiavelli,
      [],
      longPanelHistory,
      'Now respond directly.',
      {
        budgetTokens: 5200,
        voice: false,
        thinkFirst: false,
        room: {
          participants: [machiavelli, senecaLike],
          speakerIndex: 1,
          totalSpeakers: 8,
          isAutonomousRound: true,
        },
      },
    );
    expect(msgs[0].content).toContain('Roundtable Discussion Room Rules');
    expect(msgs[0].content).toContain('Lucius Annaeus Seneca');
    expect(msgs[0].content).toContain('65–110 words');
    expect(msgs[0].content).toContain('go another round');
    const combined = msgs.map((m) => m.content).join('\n');
    expect(combined).toContain('OPENING_TOPIC');
    expect(combined).toContain('Speaker turn 23:');
  });
});
