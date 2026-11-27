import { describe, it, expect } from 'vitest';
import { routeQuery, type RouterData } from './route';
import type { Persona } from '../personas/schema';

function makePersona(id: string, shortName: string, aliases: string[], fields: Persona['fields']): Persona {
  return {
    id,
    name: shortName,
    shortName,
    aliases,
    born: '1900',
    died: null,
    fields,
    modern: false,
    byo: false,
    essence: `${shortName} essence`,
    bio: `${shortName} bio`,
    style: ['s1', 's2', 's3', 's4', 's5'],
    beliefs: ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'],
    eraNote: 'era',
    libraryNote: 'lib',
    voice: 'bm_george',
    examples: [
      { user: 'u1', reply: 'r1' },
      { user: 'u2', reply: 'r2' },
      { user: 'u3', reply: 'r3' },
    ],
  };
}

function unitVec(dim: number): Float32Array {
  const v = new Float32Array(384);
  v[dim] = 1.0;
  return v;
}

function encodeSample(dim: number): string {
  const arr = new Int8Array(384);
  arr[dim] = 127;
  return Buffer.from(arr.buffer).toString('base64');
}

describe('auto-router', () => {
  const available = [
    makePersona('machiavelli', 'Machiavelli', ['Machiavelli', 'Niccolo Machiavelli'], ['power', 'politics']),
    makePersona('seneca', 'Seneca', ['Seneca'], ['philosophy']),
    makePersona('paul-graham', 'Paul Graham', ['Paul Graham', 'PG'], ['startups', 'technology']),
  ];

  const router: RouterData = {
    model: 'bge-small-en-v1.5',
    dim: 384,
    personas: {
      machiavelli: { profile: Array.from(unitVec(0)), samples: encodeSample(0), n: 1 },
      seneca: { profile: Array.from(unitVec(1)), samples: encodeSample(1), n: 1 },
      'paul-graham': { profile: Array.from(unitVec(2)), samples: encodeSample(2), n: 1 },
      unavailable: { profile: Array.from(unitVec(0)), samples: encodeSample(0), n: 1 },
    },
  };

  it('explicit name override selects matching persona outright', () => {
    const res = routeQuery(unitVec(0), 'What would Seneca say about losing money?', router, 'machiavelli', available);
    expect(res.personaId).toBe('seneca');
  });

  it('stickiness keeps current speaker within 0.03 margin', () => {
    // Query slightly closer to seneca (dim 1) than machiavelli (dim 0) by < 0.03
    const q = new Float32Array(384);
    q[0] = 0.70;
    q[1] = 0.715;
    const norm = Math.hypot(q[0], q[1]);
    q[0] /= norm;
    q[1] /= norm;

    const res = routeQuery(q, 'How should one face exile?', router, 'machiavelli', available);
    expect(res.personaId).toBe('machiavelli');
  });

  it('switches when competitor exceeds current by more than margin', () => {
    const res = routeQuery(unitVec(2), 'How do startups avoid running out of runway?', router, 'machiavelli', available);
    expect(res.personaId).toBe('paul-graham');
  });

  it('handles gibberish or small talk without throwing and returns a valid persona', () => {
    const zero = new Float32Array(384);
    const res = routeQuery(zero, 'asdf hi', router, null, available);
    expect(available.some((p) => p.id === res.personaId)).toBe(true);
  });

  it('ignores personas not in available list', () => {
    const res = routeQuery(unitVec(2), 'startups', router, null, available.slice(0, 2));
    expect(['machiavelli', 'seneca']).toContain(res.personaId);
  });

  it('routes via lexical profile and field keywords when query vector is all zeros (zero-AI mode)', () => {
    const zero = new Float32Array(384);
    const res = routeQuery(zero, 'How should startup founders build an MVP before seed round?', router, null, available);
    expect(res.personaId).toBe('paul-graham');
  });

  it('never biases auto-routing toward personas with lower displayOrder', () => {
    const ordered = [
      { ...makePersona('machiavelli', 'Machiavelli', ['Machiavelli'], ['power', 'politics']), displayOrder: 1 },
      { ...makePersona('seneca', 'Seneca', ['Seneca'], ['philosophy']), displayOrder: 2 },
      makePersona('paul-graham', 'Paul Graham', ['Paul Graham'], ['startups', 'technology']),
    ];
    const res = routeQuery(unitVec(2), 'How do startups avoid running out of runway?', router, null, ordered);
    expect(res.personaId).toBe('paul-graham');
  });
});
