import { gunzipSync } from 'fflate';
import { openDB, type IDBPDatabase } from 'idb';

export interface LibraryWorkMeta {
  idx: number;
  title: string;
  type: string;
  translator: string | null;
  year: number | null;
  source: string;
  lang?: string;
  originalTitle?: string;
}

export interface LibraryMeta {
  id: string;
  model: string;
  dim: number;
  count: number;
  words: number;
  works: LibraryWorkMeta[];
  builtAt: string;
}

export interface LibraryChunk {
  w: number;
  s: string;
  t: string;
  orig?: string;
}

export interface Library {
  meta: LibraryMeta;
  chunks: LibraryChunk[];
  vectors: Int8Array;
}

export interface RouterPersonaEntry {
  profile: number[];
  samples: string; // base64(Int8Array(n * 384))
  n: number;
}

export interface RouterData {
  model: string;
  dim: number;
  personas: Record<string, RouterPersonaEntry>;
}

export interface LibraryIndexEntry {
  version: string;
  bytes: number;
  words: number;
  status: 'ok' | 'small';
}

export interface LibraryIndex {
  builtAt: string;
  router: { version: string };
  personas: Record<string, LibraryIndexEntry>;
}

export class LibraryUnavailableError extends Error {
  constructor(id: string, reason?: string) {
    super(`Library '${id}' unavailable${reason ? `: ${reason}` : ''}`);
    this.name = 'LibraryUnavailableError';
  }
}

export interface DeviceLibraryRecord {
  version: string;
  bytes: number;
  updatedAt: number;
}

export interface DeviceLibraryDb {
  getAll(): Promise<Record<string, DeviceLibraryRecord>>;
  put(id: string, entry: DeviceLibraryRecord): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface LoaderOptions {
  fetchImpl?: typeof fetch;
  cachesImpl?: CacheStorage;
  db?: DeviceLibraryDb;
  baseUrl?: string;
}

const OFFLINE_DB_NAME = 'pantheon-offline';
const OFFLINE_STORE = 'libraries';
const ROUTER_CACHE = 'pantheon-router';

function cacheNameFor(id: string): string {
  return `pantheon-lib-${id}`;
}

class IndexedDbDeviceStore implements DeviceLibraryDb {
  private dbPromise: Promise<IDBPDatabase> | null = null;

  private async open(): Promise<IDBPDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDB(OFFLINE_DB_NAME, 1, {
        upgrade(db) {
          if (!db.objectStoreNames.contains(OFFLINE_STORE)) {
            db.createObjectStore(OFFLINE_STORE);
          }
        },
      });
    }
    return this.dbPromise;
  }

  async getAll(): Promise<Record<string, DeviceLibraryRecord>> {
    if (typeof indexedDB === 'undefined') return {};
    const db = await this.open();
    const keys = await db.getAllKeys(OFFLINE_STORE);
    const out: Record<string, DeviceLibraryRecord> = {};
    for (const k of keys) {
      const val = await db.get(OFFLINE_STORE, k);
      if (val) out[String(k)] = val as DeviceLibraryRecord;
    }
    return out;
  }

  async put(id: string, entry: DeviceLibraryRecord): Promise<void> {
    if (typeof indexedDB === 'undefined') return;
    const db = await this.open();
    await db.put(OFFLINE_STORE, entry, id);
  }

  async remove(id: string): Promise<void> {
    if (typeof indexedDB === 'undefined') return;
    const db = await this.open();
    await db.delete(OFFLINE_STORE, id);
  }
}

const defaultDb = new IndexedDbDeviceStore();

function resolveCaches(opts?: LoaderOptions): CacheStorage | undefined {
  if (opts?.cachesImpl) return opts.cachesImpl;
  if (typeof globalThis !== 'undefined' && 'caches' in globalThis) {
    return globalThis.caches;
  }
  return undefined;
}

function resolveFetch(opts?: LoaderOptions): typeof fetch {
  return opts?.fetchImpl ?? fetch;
}

function resolveBase(opts?: LoaderOptions): string {
  return opts?.baseUrl ?? '/library';
}

function decodeLibraryBuffers(
  id: string,
  metaBytes: Uint8Array,
  chunksGzBytes: Uint8Array,
  vecBytes: Uint8Array,
): Library {
  const meta = JSON.parse(new TextDecoder().decode(metaBytes)) as LibraryMeta;
  const chunksJson = new TextDecoder().decode(gunzipSync(chunksGzBytes));
  const chunks = JSON.parse(chunksJson) as LibraryChunk[];
  const vectors = new Int8Array(
    vecBytes.buffer.slice(vecBytes.byteOffset, vecBytes.byteOffset + vecBytes.byteLength),
  );
  const expectedLen = meta.count * (meta.dim || 384);
  if (vectors.length !== expectedLen) {
    throw new LibraryUnavailableError(
      id,
      `vector length mismatch (${vectors.length} !== ${expectedLen})`,
    );
  }
  return { meta, chunks, vectors };
}

async function fetchThreeFiles(
  id: string,
  fetchImpl: typeof fetch,
  baseUrl: string,
): Promise<{
  metaUrl: string;
  chunksUrl: string;
  vecUrl: string;
  metaBytes: Uint8Array;
  chunksGzBytes: Uint8Array;
  vecBytes: Uint8Array;
}> {
  const metaUrl = `${baseUrl}/${id}/meta.json`;
  const chunksUrl = `${baseUrl}/${id}/chunks.json.gz`;
  const vecUrl = `${baseUrl}/${id}/vectors.bin`;

  const [metaRes, chunksRes, vecRes] = await Promise.all([
    fetchImpl(metaUrl),
    fetchImpl(chunksUrl),
    fetchImpl(vecUrl),
  ]);

  if (!metaRes.ok || !chunksRes.ok || !vecRes.ok) {
    throw new LibraryUnavailableError(
      id,
      `HTTP ${metaRes.status}/${chunksRes.status}/${vecRes.status}`,
    );
  }

  const [metaBuf, chunksBuf, vecBuf] = await Promise.all([
    metaRes.arrayBuffer(),
    chunksRes.arrayBuffer(),
    vecRes.arrayBuffer(),
  ]);

  return {
    metaUrl,
    chunksUrl,
    vecUrl,
    metaBytes: new Uint8Array(metaBuf),
    chunksGzBytes: new Uint8Array(chunksBuf),
    vecBytes: new Uint8Array(vecBuf),
  };
}

function toBody(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function downloadLibrary(
  id: string,
  version: string,
  opts?: LoaderOptions,
): Promise<void> {
  const fetchImpl = resolveFetch(opts);
  const cacheStorage = resolveCaches(opts);
  const db = opts?.db ?? defaultDb;
  const baseUrl = resolveBase(opts);

  // Fetch and validate all 3 files in memory BEFORE touching device cache or DB
  const files = await fetchThreeFiles(id, fetchImpl, baseUrl);
  // Sanity-decode to ensure not corrupted
  decodeLibraryBuffers(id, files.metaBytes, files.chunksGzBytes, files.vecBytes);

  const totalBytes =
    files.metaBytes.byteLength +
    files.chunksGzBytes.byteLength +
    files.vecBytes.byteLength;

  if (cacheStorage) {
    const cache = await cacheStorage.open(cacheNameFor(id));
    await cache.put(
      files.metaUrl,
      new Response(toBody(files.metaBytes), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    await cache.put(
      files.chunksUrl,
      new Response(toBody(files.chunksGzBytes), {
        status: 200,
        headers: { 'content-type': 'application/gzip' },
      }),
    );
    await cache.put(
      files.vecUrl,
      new Response(toBody(files.vecBytes), {
        status: 200,
        headers: { 'content-type': 'application/octet-stream' },
      }),
    );
  }

  await db.put(id, {
    version,
    bytes: totalBytes,
    updatedAt: Date.now(),
  });
}

export async function removeLibrary(
  id: string,
  opts?: LoaderOptions,
): Promise<void> {
  const cacheStorage = resolveCaches(opts);
  const db = opts?.db ?? defaultDb;
  if (cacheStorage) {
    await cacheStorage.delete(cacheNameFor(id));
  }
  await db.remove(id);
}

export async function deviceStatus(
  opts?: LoaderOptions,
): Promise<Record<string, DeviceLibraryRecord>> {
  const db = opts?.db ?? defaultDb;
  return db.getAll();
}

export async function loadLibrary(
  id: string,
  opts?: LoaderOptions,
): Promise<Library> {
  const cacheStorage = resolveCaches(opts);
  const baseUrl = resolveBase(opts);
  const metaUrl = `${baseUrl}/${id}/meta.json`;
  const chunksUrl = `${baseUrl}/${id}/chunks.json.gz`;
  const vecUrl = `${baseUrl}/${id}/vectors.bin`;

  // 1. Device copy first (offline-native)
  if (cacheStorage) {
    try {
      const cache = await cacheStorage.open(cacheNameFor(id));
      const [mRes, cRes, vRes] = await Promise.all([
        cache.match(metaUrl),
        cache.match(chunksUrl),
        cache.match(vecUrl),
      ]);
      if (mRes && cRes && vRes) {
        const [mBuf, cBuf, vBuf] = await Promise.all([
          mRes.arrayBuffer(),
          cRes.arrayBuffer(),
          vRes.arrayBuffer(),
        ]);
        return decodeLibraryBuffers(
          id,
          new Uint8Array(mBuf),
          new Uint8Array(cBuf),
          new Uint8Array(vBuf),
        );
      }
    } catch {
      // Fall through to network
    }
  }

  // 2. Network fetch and save to device cache
  const fetchImpl = resolveFetch(opts);
  try {
    const files = await fetchThreeFiles(id, fetchImpl, baseUrl);
    const lib = decodeLibraryBuffers(
      id,
      files.metaBytes,
      files.chunksGzBytes,
      files.vecBytes,
    );
    if (cacheStorage) {
      const cache = await cacheStorage.open(cacheNameFor(id));
      await Promise.all([
        cache.put(
          metaUrl,
          new Response(toBody(files.metaBytes), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        ),
        cache.put(
          chunksUrl,
          new Response(toBody(files.chunksGzBytes), {
            status: 200,
            headers: { 'content-type': 'application/gzip' },
          }),
        ),
        cache.put(
          vecUrl,
          new Response(toBody(files.vecBytes), {
            status: 200,
            headers: { 'content-type': 'application/octet-stream' },
          }),
        ),
      ]);
    }
    return lib;
  } catch (err) {
    if (err instanceof LibraryUnavailableError) throw err;
    throw new LibraryUnavailableError(
      id,
      err instanceof Error ? err.message : String(err),
    );
  }
}

export async function downloadRouter(opts?: LoaderOptions): Promise<RouterData> {
  const fetchImpl = resolveFetch(opts);
  const cacheStorage = resolveCaches(opts);
  const url = `${resolveBase(opts)}/router.json`;
  const res = await fetchImpl(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch router.json (${res.status})`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  const data = JSON.parse(new TextDecoder().decode(bytes)) as RouterData;
  if (cacheStorage) {
    const cache = await cacheStorage.open(ROUTER_CACHE);
    await cache.put(
      url,
      new Response(toBody(bytes), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }
  return data;
}

export async function loadRouter(opts?: LoaderOptions): Promise<RouterData> {
  const cacheStorage = resolveCaches(opts);
  const url = `${resolveBase(opts)}/router.json`;
  if (cacheStorage) {
    try {
      const cache = await cacheStorage.open(ROUTER_CACHE);
      const hit = await cache.match(url);
      if (hit) {
        return (await hit.json()) as RouterData;
      }
    } catch {
      // Fall through to network
    }
  }
  return downloadRouter(opts);
}

export async function loadIndex(opts?: LoaderOptions): Promise<LibraryIndex> {
  const fetchImpl = resolveFetch(opts);
  const url = `${resolveBase(opts)}/index.json`;
  const res = await fetchImpl(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Failed to fetch index.json (${res.status})`);
  }
  return (await res.json()) as LibraryIndex;
}
