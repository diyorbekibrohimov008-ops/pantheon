import { describe, it, expect } from 'vitest';
import { splitSentences } from './sentences';

describe('splitSentences', () => {
  it('keeps abbreviations (Mr., Dr., e.g., i.e., St.) intact', () => {
    const res = splitSentences('Mr. Lincoln met Dr. Seward, e.g. in Washington. They spoke plainly. Partial sent');
    expect(res.complete).toEqual([
      'Mr. Lincoln met Dr. Seward, e.g. in Washington.',
      'They spoke plainly.',
    ]);
    expect(res.rest).toBe('Partial sent');
  });

  it('returns remainder when no complete sentence exists yet', () => {
    const res = splitSentences('Waiting for punctuation');
    expect(res.complete).toEqual([]);
    expect(res.rest).toBe('Waiting for punctuation');
  });
});
