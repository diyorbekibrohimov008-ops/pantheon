import { describe, it, expect } from 'vitest';
import { LibraryOnlyBackend } from './library-only';

describe('LibraryOnlyBackend', () => {
  it('streams grounded verbatim passages directly without any LLM or network call', async () => {
    const backend = new LibraryOnlyBackend();
    let progressCalled = false;
    await backend.init((frac) => {
      if (frac === 1) progressCalled = true;
    });
    expect(progressCalled).toBe(true);

    const sys = [
      'You are Lucius Annaeus Seneca (4 BC–AD 65).',
      'RELEVANT PASSAGES FROM YOUR OWN WORKS (your sole factual ground):',
      '[SOURCE 1] Moral Letters to Lucilius — LETTER XIII',
      'We suffer more often in imagination than in reality. Set aside your fears and measure what actually confronts you.',
      '',
      '[SOURCE 2] On the Shortness of Life — CHAPTER I',
      'It is not that we have a short time to live, but that we waste a lot of it.',
    ].join('\n');

    const tokens: string[] = [];
    const out = await backend.generate(
      [
        { role: 'system', content: sys },
        { role: 'user', content: 'How do I stay calm under pressure?' },
      ],
      {
        maxTokens: 500,
        temperature: 0.7,
        onToken: (t) => tokens.push(t),
      },
    );

    expect(out).toContain('Moral Letters to Lucilius');
    expect(out).toContain('suffer more often in imagination');
    expect(out).toContain('On the Shortness of Life');
    expect(tokens.join('')).toBe(out);
  });

  it('gives a clean fallback message when no library passages are attached', async () => {
    const backend = new LibraryOnlyBackend();
    const out = await backend.generate(
      [
        { role: 'system', content: 'You are Charlie Munger (1924–2023).' },
        { role: 'user', content: 'Explain latticework of mental models' },
      ],
      { maxTokens: 300, temperature: 0.7, onToken: () => {} },
    );
    expect(out).toContain('Charlie Munger');
    expect(out).toContain('corpus/private');
  });
});
