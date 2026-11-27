import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  LibraryUnavailableError,
  type Library,
  type LibraryIndex,
  type LibraryMeta,
  type RouterData,
} from './loader';

const SAFE_ID = /^[a-z0-9-]+$/;

let routerCache: RouterData | null = null;
let indexCache: LibraryIndex | null = null;
const libraryCache = new Map<string, Library>();
const MAX_CACHED_LIBRARIES = 24;

function libraryDataRoot(): string {
  return path.join(process.cwd(), 'library-data');
}

export async function loadServerIndex(): Promise<LibraryIndex> {
  if (indexCache) return indexCache;
  const file = path.join(libraryDataRoot(), 'index.json');
  const raw = await fs.readFile(/*turbopackIgnore: true*/ file, 'utf-8');
  indexCache = JSON.parse(raw) as LibraryIndex;
  return indexCache;
}

export async function loadServerRouter(): Promise<RouterData> {
  if (routerCache) return routerCache;
  const file = path.join(libraryDataRoot(), 'router.json');
  const raw = await fs.readFile(/*turbopackIgnore: true*/ file, 'utf-8');
  routerCache = JSON.parse(raw) as RouterData;
  return routerCache;
}

export async function loadServerLibrary(personaId: string): Promise<Library> {
  if (!SAFE_ID.test(personaId)) {
    throw new LibraryUnavailableError(personaId);
  }
  const hit = libraryCache.get(personaId);
  if (hit) return hit;

  const dir = path.join(libraryDataRoot(), personaId);
  try {
    const [metaRaw, chunksGz, vecBuf] = await Promise.all([
      fs.readFile(/*turbopackIgnore: true*/ path.join(dir, 'meta.json'), 'utf-8'),
      fs.readFile(/*turbopackIgnore: true*/ path.join(dir, 'chunks.json.gz')),
      fs.readFile(/*turbopackIgnore: true*/ path.join(dir, 'vectors.bin')),
    ]);
    const meta = JSON.parse(metaRaw) as LibraryMeta;
    const chunks = JSON.parse(zlib.gunzipSync(chunksGz).toString('utf-8')) as Library['chunks'];
    const vectors = new Int8Array(vecBuf.buffer, vecBuf.byteOffset, vecBuf.byteLength);
    const lib: Library = { meta, chunks, vectors };

    if (libraryCache.size >= MAX_CACHED_LIBRARIES) {
      const oldest = libraryCache.keys().next().value;
      if (oldest) libraryCache.delete(oldest);
    }
    libraryCache.set(personaId, lib);
    return lib;
  } catch {
    throw new LibraryUnavailableError(personaId);
  }
}
