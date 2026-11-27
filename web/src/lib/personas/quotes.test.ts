import { describe, expect, it } from 'vitest';
import { personas } from './registry';
import { CURATED_QUOTES, pickRandomQuote } from './quotes';

describe('persona home quotes', () => {
  it('covers all 114 Pantheon thinkers with concise lines', () => {
    const quoteIds = new Set(CURATED_QUOTES.map((q) => q.personaId));
    expect(CURATED_QUOTES.length).toBeGreaterThanOrEqual(personas.length);

    for (const p of personas) {
      expect(quoteIds.has(p.id), `Missing curated quote for ${p.id}`).toBe(true);
    }
    for (const q of CURATED_QUOTES) {
      expect(q.text.length).toBeGreaterThanOrEqual(15);
      expect(q.text.length).toBeLessThanOrEqual(140);
    }
  });

  it('picks uniformly at random across the provided pool without throttling authors', () => {
    const first = pickRandomQuote(CURATED_QUOTES, () => 0);
    const sameAgain = pickRandomQuote(CURATED_QUOTES, () => 0);
    const last = pickRandomQuote(CURATED_QUOTES, () => 0.999999);

    expect(first).toEqual(CURATED_QUOTES[0]);
    expect(sameAgain).toEqual(CURATED_QUOTES[0]);
    expect(last).toEqual(CURATED_QUOTES[CURATED_QUOTES.length - 1]);
  });
});
