import { describe, it, expect } from 'vitest';
import { retrieve } from './retrieve';
import type { Library } from '../library/loader';

function makeLib(): Library {
  const vectors = new Int8Array(5 * 384);
  // Chunk 0: aligned with dim 0
  vectors[0 * 384 + 0] = 127;
  // Chunk 1: aligned with dim 1
  vectors[1 * 384 + 1] = 127;
  // Chunk 2: aligned with dim 2
  vectors[2 * 384 + 2] = 127;
  // Chunk 3: aligned with dim 3
  vectors[3 * 384 + 3] = 127;
  // Chunk 4: aligned with dim 4, unique keyword "florentine fortification"
  vectors[4 * 384 + 4] = 127;

  return {
    meta: {
      id: 'machiavelli',
      model: 'bge-small-en-v1.5',
      dim: 384,
      count: 5,
      words: 100,
      works: [
        { idx: 0, title: 'The Prince', type: 'book', translator: 'Marriott', year: 1908, source: 'gutenberg' },
      ],
      builtAt: '2026-11-19T00:00:00Z',
    },
    chunks: [
      { w: 0, s: 'Chapter I', t: 'All dominions that hold sway over men are either republics or principalities.' },
      { w: 0, s: 'Chapter II', t: 'Hereditary states are much easier to preserve than new acquisitions.' },
      { w: 0, s: 'Chapter III', t: 'Mixed principalities meet difficulties when men willingly change their masters.' },
      { w: 0, s: 'Chapter XV', t: 'It is necessary for a prince to learn how not to be good.' },
      { w: 0, s: 'Chapter XX', t: 'Citadels and florentine fortification can prove dangerous if hated by subjects.' },
    ],
    vectors,
  };
}

describe('hybrid retrieve', () => {
  it('ranks vector-only match first', () => {
    const lib = makeLib();
    const q = new Float32Array(384);
    q[3] = 1.0; // matches chunk 3 strongly
    const res = retrieve(lib, q, 'unrelated phrasing', 3);
    expect(res).toHaveLength(3);
    expect(res[0].section).toBe('Chapter XV');
    expect(res[0].work).toBe('The Prince');
  });

  it('includes keyword-only match when query vector points elsewhere', () => {
    const lib = makeLib();
    const q = new Float32Array(384);
    q[0] = 1.0;
    const res = retrieve(lib, q, 'florentine fortification', 3);
    expect(res.some((p) => p.section === 'Chapter XX')).toBe(true);
  });

  it('returns empty array for empty library', () => {
    const empty: Library = {
      meta: { id: 'empty', model: 'bge-small-en-v1.5', dim: 384, count: 0, words: 0, works: [], builtAt: '' },
      chunks: [],
      vectors: new Int8Array(0),
    };
    const q = new Float32Array(384);
    expect(retrieve(empty, q, 'test', 6)).toEqual([]);
  });

  it('ranks BM25 keyword match first when query vector is zero (zero-AI mode)', () => {
    const lib = makeLib();
    const zero = new Float32Array(384);
    const res = retrieve(lib, zero, 'florentine fortification', 3);
    expect(res[0].section).toBe('Chapter XX');
  });

  it('filters out table-of-contents Roman-numeral listing chunks', () => {
    const lib = makeLib();
    lib.chunks[0] = {
      w: 0,
      s: 'CHAPTER',
      t: 'IV. That the dissensions made Rome powerful V. Whether power belongs to Nobles VI. Whether Rome could govern power VII. How power is kept VIII. Why power falls.',
    };
    const zero = new Float32Array(384);
    const res = retrieve(lib, zero, 'power', 3);
    expect(res.every((p) => !p.text.includes('V. Whether power belongs to Nobles'))).toBe(true);
  });
});
