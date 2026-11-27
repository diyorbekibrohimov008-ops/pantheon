import {
  downloadLibrary,
  downloadRouter,
  removeLibrary,
  type LibraryIndex,
} from '../library/loader';

export interface SyncPlan {
  download: string[];
  update: string[];
  remove: string[];
  bytes: number;
}

export function planSync(
  index: LibraryIndex,
  device: Record<string, { version: string }>,
  wanted: 'all' | 'all-downloaded' | string[],
): SyncPlan {
  const indexIds = new Set(Object.keys(index.personas));
  const wantedIds =
    wanted === 'all'
      ? Object.keys(index.personas)
      : wanted === 'all-downloaded'
        ? Object.keys(device).filter((id) => indexIds.has(id))
        : wanted.filter((id) => indexIds.has(id));

  const download: string[] = [];
  const update: string[] = [];
  let bytes = 0;

  for (const id of [...new Set(wantedIds)].sort()) {
    const remote = index.personas[id];
    if (!remote) continue;
    const local = device[id];
    if (!local) {
      download.push(id);
      bytes += remote.bytes;
    } else if (local.version !== remote.version) {
      update.push(id);
      bytes += remote.bytes;
    }
  }

  const remove = Object.keys(device)
    .filter((id) => !indexIds.has(id))
    .sort();

  return { download, update, remove, bytes };
}

export interface RunSyncDeps {
  downloadFn?: (id: string, version: string) => Promise<void>;
  removeFn?: (id: string) => Promise<void>;
  downloadRouterFn?: () => Promise<unknown>;
}

export async function runSync(
  plan: SyncPlan,
  index: LibraryIndex,
  onProgress: (id: string, done: number, total: number) => void,
  signal?: AbortSignal,
  deps?: RunSyncDeps,
): Promise<{ failed: string[] }> {
  const dl = deps?.downloadFn ?? ((id: string, ver: string) => downloadLibrary(id, ver));
  const rm = deps?.removeFn ?? ((id: string) => removeLibrary(id));
  const dlRouter = deps?.downloadRouterFn;

  const toFetch = [...plan.download, ...plan.update];
  const total = toFetch.length + plan.remove.length;
  let done = 0;
  const failed: string[] = [];

  if (dlRouter) {
    try {
      await dlRouter();
    } catch {
      // Router download best-effort
    }
  }

  for (const id of toFetch) {
    if (signal?.aborted) break;
    const version = index.personas[id]?.version ?? 'v1';
    try {
      await dl(id, version);
    } catch {
      failed.push(id);
    }
    done++;
    onProgress(id, done, total);
  }

  for (const id of plan.remove) {
    if (signal?.aborted) break;
    try {
      await rm(id);
    } catch {
      failed.push(id);
    }
    done++;
    onProgress(id, done, total);
  }

  return { failed };
}

export async function syncAllFromIndex(
  index: LibraryIndex,
  device: Record<string, { version: string }>,
  onProgress: (id: string, done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<{ failed: string[]; plan: SyncPlan }> {
  const plan = planSync(index, device, 'all');
  const res = await runSync(plan, index, onProgress, signal, {
    downloadRouterFn: () => downloadRouter(),
  });
  return { failed: res.failed, plan };
}
