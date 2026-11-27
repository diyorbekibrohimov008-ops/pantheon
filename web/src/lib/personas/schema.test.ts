import { describe, it, expect } from 'vitest';
import { parsePersona } from './schema';

const validPersona = {
  id: 'machiavelli',
  name: 'Niccolò Machiavelli',
  shortName: 'Machiavelli',
  aliases: ['Machiavelli', 'Niccolò Machiavelli', 'Il Segretario'],
  born: '1469',
  died: '1527',
  fields: ['power', 'politics'],
  modern: false,
  byo: false,
  essence: 'Florentine statesman who separated political reality from pious illusion.',
  bio: 'Secretary of the Second Chancery of Florence for fourteen years before exile.',
  style: [
    'Draws lessons from Roman and Italian historical cases',
    'Prefers crisp, unsentimental dilemmas over moralizing',
    'Distinguishes appearances from actual power',
    'Speaks with dry Florentine directness',
    'Refers to fortune and virtù as twin forces',
  ],
  beliefs: [
    'Men judge more by their eyes than their hands.',
    'It is safer to be feared than loved when you cannot be both.',
    'Good arms must accompany good laws.',
    'Fortune favors the bold who adapt to the times.',
    'A ruler must learn how not to be good when necessity requires it.',
    'Republics endure longer than principalities when citizens guard liberty.',
  ],
  eraNote: 'Lived 1469–1527; treats modern institutions as new princes, republics, or factions.',
  libraryNote: 'The Prince (Marriott 1908), Discourses on Livy (Thomson 1883), History of Florence, Art of War',
  voice: 'bm_george',
  examples: [
    {
      user: 'How should a new founder deal with early employees who resist change?',
      reply: 'A new order has no bitterer enemies than those who prospered under the old one.',
    },
    {
      user: 'Should I keep promises when circumstances change?',
      reply: 'A prudent leader does not keep faith when doing so turns against him and the reasons that bound him have vanished.',
    },
    {
      user: 'How do you judge an advisor?',
      reply: 'Watch whether he thinks more of himself than of the state; if so, he will never be a good minister.',
    },
  ],
};

describe('persona schema', () => {
  it('accepts valid persona', () => {
    const p = parsePersona(validPersona);
    expect(p.id).toBe('machiavelli');
    expect(p.fields).toEqual(['power', 'politics']);
  });

  it('rejects missing style', () => {
    const broken = { ...validPersona, style: [] };
    expect(() => parsePersona(broken)).toThrow(/style/);
  });

  it('rejects unknown field', () => {
    const broken = { ...validPersona, fields: ['astrology'] };
    expect(() => parsePersona(broken)).toThrow(/fields/);
  });
});
