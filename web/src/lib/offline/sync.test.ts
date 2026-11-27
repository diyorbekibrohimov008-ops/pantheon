import { describe, it, expect } from 'vitest';
import { planSync, runSync } from './sync';
import type { LibraryIndex } from '../library/loader';

const sampleIndex: LibraryIndex = {
  builtAt: '2026-11-19T00:00:00Z',
  router: { version: 'r1' },
  personas: {
    machiavelli: { version: 'v1', bytes: 1000, words: 50000, status: 'ok' },
    seneca: { version: 'v2', bytes: 2000, words: 75000, status: 'ok' },
    lincoln: { version: 'v1', bytes: 3000, words: 90000, status: 'ok' },
  },
};

describe('offline sync', () => {
  it('planSync marks missing personas for download', () => {
    const plan = planSync(sampleIndex, {}, 'all');
    expect(plan.download).toEqual(['lincoln', 'machiavelli', 'seneca']);
    expect(plan.update).toEqual([]);
    expect(plan.remove).toEqual([]);
    expect(plan.bytes).toBe(6000);
  });

  it('planSync marks version differences for update and same version as no-op', () => {
    const plan = planSync(
      sampleIndex,
      {
        machiavelli: { version: 'v1' },
        seneca: { version: 'v1' }, // outdated
      },
      'all',
    );
    expect(plan.download).toEqual(['lincoln']);
    expect(plan.update).toEqual(['seneca']);
    expect(plan.bytes).toBe(5000);
  });

  it('planSync marks personas removed from index for removal', () => {
    const plan = planSync(
      sampleIndex,
      {
        machiavelli: { version: 'v1' },
        seneca: { version: 'v2' },
        lincoln: { version: 'v1' },
        retired: { version: 'v9' },
      },
      'all',
    );
    expect(plan.download).toEqual([]);
    expect(plan.update).toEqual([]);
    expect(plan.remove).toEqual(['retired']);
    expect(plan.bytes).toBe(0);
  });

  it('runSync continues after one failure and reports failed ids', async () => {
    const plan = {
      download: ['machiavelli', 'seneca', 'lincoln'],
      update: [],
      remove: [],
      bytes: 6000,
    };
    const progressCalls: string[] = [];
    const result = await runSync(
      plan,
      sampleIndex,
      (id) => progressCalls.push(id),
      undefined,
      {
        downloadFn: async (id) => {
          if (id === 'seneca') throw new Error('disk glitch');
        },
        removeFn: async () => {},
      },
    );
    expect(result.failed).toEqual(['seneca']);
    expect(progressCalls).toEqual(['machiavelli', 'seneca', 'lincoln']);
  });
});
