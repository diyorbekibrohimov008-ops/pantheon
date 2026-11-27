import { describe, it, expect } from 'vitest';
import { gzipSync } from 'fflate';
import {
  loadLibrary,
  downloadLibrary,
  deviceStatus,
  removeLibrary,
  LibraryUnavailableError,
  type DeviceLibraryDb,
} from './loader';

class FakeCache {
  private map = new Map<string, { body: Uint8Array; contentType: string }>();
  async match(url: string): Promise<Response | undefined> {
    const entry = this.map.get(url);
    if (!entry) return undefined;
    const copy = new Uint8Array(entry.body.byteLength);
    copy.set(entry.body);
    return new Response(copy.buffer, {
      status: 200,
      headers: { 'content-type': entry.contentType },
    });
  }
  async put(url: string, res: Response): Promise<void> {
    const buf = new Uint8Array(await res.arrayBuffer());
    this.map.set(url, {
      body: buf,
      contentType: res.headers.get('content-type') || 'application/octet-stream',
    });
  }
}

class FakeCacheStorage {
  caches = new Map<string, FakeCache>();
  async open(name: string): Promise<FakeCache> {
    let c = this.caches.get(name);
    if (!c) {
      c = new FakeCache();
      this.caches.set(name, c);
    }
    return c;
  }
  async delete(name: string): Promise<boolean> {
    return this.caches.delete(name);
  }
}

class FakeDeviceDb implements DeviceLibraryDb {
  records = new Map<string, { version: string; bytes: number; updatedAt: number }>();
  async getAll() {
    const out: Record<string, { version: string; bytes: number; updatedAt: number }> = {};
    for (const [k, v] of this.records) out[k] = v;
    return out;
  }
  async put(id: string, entry: { version: string; bytes: number; updatedAt: number }) {
    this.records.set(id, entry);
  }
  async remove(id: string) {
    this.records.delete(id);
  }
}

function makeFixtureFiles(count = 2) {
  const meta = {
    id: 'seneca',
    model: 'bge-small-en-v1.5',
    dim: 384,
    count,
    words: 20,
    works: [{ idx: 0, title: 'Moral Letters', type: 'letters', translator: 'Gummere', year: 1917, source: 'wikisource' }],
    builtAt: '2026-11-19T00:00:00Z',
  };
  const chunks = Array.from({ length: count }, (_, i) => ({
    w: 0,
    s: `Letter ${i + 1}`,
    t: `Passage ${i + 1} from Seneca on time and tranquility.`,
  }));
  const vectors = new Int8Array(count * 384);
  vectors[0] = 127;
  if (count > 1) vectors[384 + 1] = 127;
  return {
    metaBytes: new TextEncoder().encode(JSON.stringify(meta)),
    chunksGz: gzipSync(new TextEncoder().encode(JSON.stringify(chunks))),
    vecBytes: new Uint8Array(vectors.buffer),
  };
}

describe('library loader', () => {
  it('loads and decodes vectors of length count*384 and gunzips chunks', async () => {
    const files = makeFixtureFiles(2);
    const cacheStorage = new FakeCacheStorage();
    const db = new FakeDeviceDb();
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/meta.json')) return new Response(files.metaBytes, { status: 200 });
      if (url.endsWith('/chunks.json.gz')) return new Response(files.chunksGz, { status: 200 });
      if (url.endsWith('/vectors.bin')) return new Response(files.vecBytes, { status: 200 });
      return new Response('Not found', { status: 404 });
    };

    const lib = await loadLibrary('seneca', {
      fetchImpl,
      cachesImpl: cacheStorage as unknown as CacheStorage,
      db,
    });
    expect(lib.chunks).toHaveLength(2);
    expect(lib.chunks[0].t).toContain('Seneca');
    expect(lib.vectors).toBeInstanceOf(Int8Array);
    expect(lib.vectors.length).toBe(2 * 384);
  });

  it('uses device copy when network is failing', async () => {
    const files = makeFixtureFiles(2);
    const cacheStorage = new FakeCacheStorage();
    const db = new FakeDeviceDb();
    const onlineFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/meta.json')) return new Response(files.metaBytes, { status: 200 });
      if (url.endsWith('/chunks.json.gz')) return new Response(files.chunksGz, { status: 200 });
      if (url.endsWith('/vectors.bin')) return new Response(files.vecBytes, { status: 200 });
      return new Response('Not found', { status: 404 });
    };

    await downloadLibrary('seneca', 'v1', {
      fetchImpl: onlineFetch,
      cachesImpl: cacheStorage as unknown as CacheStorage,
      db,
    });

    const failingFetch: typeof fetch = async () => {
      throw new Error('Network offline');
    };
    const lib = await loadLibrary('seneca', {
      fetchImpl: failingFetch,
      cachesImpl: cacheStorage as unknown as CacheStorage,
      db,
    });
    expect(lib.chunks).toHaveLength(2);
    expect((await deviceStatus({ db })).seneca.version).toBe('v1');
  });

  it('stores each persona in its own cache bucket', async () => {
    const files = makeFixtureFiles(1);
    const cacheStorage = new FakeCacheStorage();
    const db = new FakeDeviceDb();
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/meta.json')) return new Response(files.metaBytes, { status: 200 });
      if (url.endsWith('/chunks.json.gz')) return new Response(files.chunksGz, { status: 200 });
      if (url.endsWith('/vectors.bin')) return new Response(files.vecBytes, { status: 200 });
      return new Response('Not found', { status: 404 });
    };

    await downloadLibrary('seneca', 'v1', {
      fetchImpl,
      cachesImpl: cacheStorage as unknown as CacheStorage,
      db,
    });
    await downloadLibrary('machiavelli', 'v1', {
      fetchImpl,
      cachesImpl: cacheStorage as unknown as CacheStorage,
      db,
    });

    expect(cacheStorage.caches.has('pantheon-lib-seneca')).toBe(true);
    expect(cacheStorage.caches.has('pantheon-lib-machiavelli')).toBe(true);

    await removeLibrary('seneca', {
      cachesImpl: cacheStorage as unknown as CacheStorage,
      db,
    });
    expect(cacheStorage.caches.has('pantheon-lib-seneca')).toBe(false);
    expect(cacheStorage.caches.has('pantheon-lib-machiavelli')).toBe(true);
  });

  it('interrupted download leaves no partial library (version not recorded, files discarded)', async () => {
    const files = makeFixtureFiles(1);
    const cacheStorage = new FakeCacheStorage();
    const db = new FakeDeviceDb();
    const brokenFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/meta.json')) return new Response(files.metaBytes, { status: 200 });
      if (url.endsWith('/chunks.json.gz')) return new Response(files.chunksGz, { status: 200 });
      return new Response('Server error', { status: 500 });
    };

    await expect(
      downloadLibrary('seneca', 'v1', {
        fetchImpl: brokenFetch,
        cachesImpl: cacheStorage as unknown as CacheStorage,
        db,
      }),
    ).rejects.toThrow();

    expect(cacheStorage.caches.has('pantheon-lib-seneca')).toBe(false);
    expect((await deviceStatus({ db })).seneca).toBeUndefined();
  });

  it('throws LibraryUnavailableError on 404 when not on device', async () => {
    const cacheStorage = new FakeCacheStorage();
    const db = new FakeDeviceDb();
    const notFoundFetch: typeof fetch = async () => new Response('Not found', { status: 404 });

    await expect(
      loadLibrary('seneca', {
        fetchImpl: notFoundFetch,
        cachesImpl: cacheStorage as unknown as CacheStorage,
        db,
      }),
    ).rejects.toBeInstanceOf(LibraryUnavailableError);
  });
});
