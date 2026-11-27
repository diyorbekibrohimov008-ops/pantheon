import { describe, expect, it } from 'vitest';
import type { RouterData } from '../library/loader';
import type { Persona } from '../personas/schema';
import { parseAddressedParticipants, selectRoomPanel } from './room';

function makePersona(
  id: string,
  shortName: string,
  aliases: string[],
  fields: Persona['fields'],
  displayOrder?: number,
): Persona {
  return {
    id,
    name: aliases[0] ?? shortName,
    shortName,
    aliases,
    born: '1400',
    died: '1470',
    fields,
    modern: false,
    byo: false,
    essence: `${shortName} essence on ${fields.join(' ')}`,
    bio: `${shortName} bio`,
    style: ['s1', 's2', 's3', 's4', 's5'],
    beliefs: ['b1', 'b2', 'b3', 'b4', 'b5'],
    eraNote: 'era',
    libraryNote: 'lib',
    voice: 'bm_george',
    examples: [
      { user: 'u1', reply: 'r1' },
      { user: 'u2', reply: 'r2' },
      { user: 'u3', reply: 'r3' },
    ],
    ...(displayOrder !== undefined ? { displayOrder } : {}),
  };
}

function makeVec(weights: Record<number, number>): Float32Array {
  const v = new Float32Array(384);
  for (const [k, val] of Object.entries(weights)) {
    v[Number(k)] = val;
  }
  const norm = Math.hypot(...Object.values(weights));
  if (norm > 0) {
    for (const k of Object.keys(weights)) {
      v[Number(k)] /= norm;
    }
  }
  return v;
}

function encodeVec(v: Float32Array): string {
  const arr = new Int8Array(384);
  for (let i = 0; i < 384; i++) {
    arr[i] = Math.round(v[i] * 127);
  }
  return Buffer.from(arr.buffer).toString('base64');
}

describe('discussion room panel selector & mention parser', () => {
  const pool = [
    makePersona('amir-temur', 'Amir Temur', ['Amir Temur', 'Timur', 'Tamerlane'], ['strategy', 'power'], 2),
    makePersona('machiavelli', 'Machiavelli', ['Niccolò Machiavelli', 'Machiavelli'], ['power', 'politics']),
    makePersona('nizomulmulk', 'Nizomulmulk', ['Nizomulmulk', 'Nizam al-Mulk'], ['power', 'politics'], 10),
    makePersona('han-fei', 'Han Fei', ['Han Fei', 'Han Feizi'], ['power', 'politics']),
    makePersona('sun-tzu', 'Sun Tzu', ['Sun Tzu', 'Sunzi'], ['strategy', 'power']),
    makePersona('seneca', 'Seneca', ['Lucius Annaeus Seneca', 'Seneca'], ['philosophy']),
    makePersona('paul-graham', 'Paul Graham', ['Paul Graham', 'PG'], ['startups', 'technology']),
  ];

  // Five strong power/strategy thinkers clustered closely on dim 0, two unrelated on dims 1 and 2
  const v0 = makeVec({ 0: 1 });
  const v0b = makeVec({ 0: 0.99, 3: 0.14 });
  const v0c = makeVec({ 0: 0.98, 4: 0.19 });
  const v0d = makeVec({ 0: 0.97, 5: 0.24 });
  const v0e = makeVec({ 0: 0.96, 6: 0.28 });
  const v1 = makeVec({ 1: 1 });
  const v2 = makeVec({ 2: 1 });

  const router: RouterData = {
    model: 'bge-small-en-v1.5',
    dim: 384,
    personas: {
      'amir-temur': { profile: Array.from(v0), samples: encodeVec(v0), n: 1 },
      machiavelli: { profile: Array.from(v0b), samples: encodeVec(v0b), n: 1 },
      nizomulmulk: { profile: Array.from(v0c), samples: encodeVec(v0c), n: 1 },
      'han-fei': { profile: Array.from(v0d), samples: encodeVec(v0d), n: 1 },
      'sun-tzu': { profile: Array.from(v0e), samples: encodeVec(v0e), n: 1 },
      seneca: { profile: Array.from(v1), samples: encodeVec(v1), n: 1 },
      'paul-graham': { profile: Array.from(v2), samples: encodeVec(v2), n: 1 },
    },
  };

  it('dynamically selects all thinkers clearing the relevance bar (>3, no artificial 3-person cap)', () => {
    const res = selectRoomPanel(v0, 'How should a ruler maintain authority and prevent power rivalries?', router, pool);
    expect(res.personaIds.length).toBe(5);
    expect(res.personaIds).toContain('amir-temur');
    expect(res.personaIds).toContain('machiavelli');
    expect(res.personaIds).toContain('nizomulmulk');
    expect(res.personaIds).toContain('han-fei');
    expect(res.personaIds).toContain('sun-tzu');
    expect(res.personaIds).not.toContain('paul-graham');
    expect(res.personaIds).not.toContain('seneca');
  });

  it('anchors explicitly named thinkers first and never biases panel order toward displayOrder', () => {
    const res = selectRoomPanel(v2, 'How should startup founders build an MVP with Paul Graham?', router, pool);
    expect(res.personaIds[0]).toBe('paul-graham');
    expect(res.reasons['paul-graham']).toContain('Named directly');
    expect(res.personaIds.length).toBeGreaterThanOrEqual(3);
  });

  it('parseAddressedParticipants targets seated @mentions and auto-invites unseated @mentions', () => {
    const seated = pool.slice(0, 3); // amir-temur, machiavelli, nizomulmulk
    const seatedOnly = parseAddressedParticipants('@Machiavelli and @Amir Temur, do you agree?', seated, pool);
    expect(seatedOnly.addressed.map((p) => p.id)).toEqual(['machiavelli', 'amir-temur']);
    expect(seatedOnly.newlyInvited).toEqual([]);

    const withUnseated = parseAddressedParticipants('@Seneca what do you say to @Machiavelli?', seated, pool);
    expect(withUnseated.addressed.map((p) => p.id)).toEqual(['seneca', 'machiavelli']);
    expect(withUnseated.newlyInvited.map((p) => p.id)).toEqual(['seneca']);

    const none = parseAddressedParticipants('What do you all think about justice?', seated, pool);
    expect(none.addressed).toEqual([]);
    expect(none.newlyInvited).toEqual([]);
  });
});
