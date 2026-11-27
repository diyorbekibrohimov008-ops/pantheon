import { openDB, type IDBPDatabase } from 'idb';
import type { ArchiveSummary } from '../archive/vault';
import type { Conversation } from './orchestrate';

const DB_NAME = 'pantheon-chats';
const STORE_NAME = 'conversations';

const memoryFallback = new Map<string, Conversation>();
let dbPromise: Promise<IDBPDatabase> | null = null;
let reconciledOnce = false;

async function getDb(): Promise<IDBPDatabase | null> {
  if (typeof indexedDB === 'undefined') return null;
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

function mirrorToVault(payload: unknown): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  void fetch('/api/archive', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {
    // Offline or non-local host: IndexedDB still holds the local copy
  });
}

async function deleteLocalOnly(id: string): Promise<void> {
  const db = await getDb();
  if (!db) {
    memoryFallback.delete(id);
  } else {
    await db.delete(STORE_NAME, id);
  }
}

export const store = {
  async list(): Promise<Conversation[]> {
    const db = await getDb();
    const rows: Conversation[] = db
      ? ((await db.getAll(STORE_NAME)) as Conversation[])
      : Array.from(memoryFallback.values());
    return rows.sort((a, b) => b.updatedAt - a.updatedAt);
  },

  async get(id: string): Promise<Conversation | undefined> {
    const db = await getDb();
    if (!db) return memoryFallback.get(id);
    return (await db.get(STORE_NAME, id)) as Conversation | undefined;
  },

  async put(c: Conversation, opts?: { skipArchive?: boolean }): Promise<void> {
    const db = await getDb();
    if (!db) {
      memoryFallback.set(c.id, c);
    } else {
      await db.put(STORE_NAME, c);
    }
    if (!opts?.skipArchive) {
      mirrorToVault({ action: 'upsert', conversation: c });
    }
  },

  async remove(id: string): Promise<void> {
    await deleteLocalOnly(id);
    // Permanently preserves the chat in the local disk vault while marking it removed from the app UI
    mirrorToVault({ action: 'markDeleted', id });
  },

  /**
   * Reconciles browser IndexedDB against the permanent laptop disk vault:
   * 1. Pulls `/api/archive` first so chats deleted on Android stay removed (never resurrected).
   * 2. Hydrates newer or Android-created active chats into local IndexedDB.
   * 3. Uploads only active local-only (or strictly newer) chats to disk.
   */
  async reconcileWithArchive(force = false): Promise<boolean> {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return false;
    if (reconciledOnce && !force) return false;
    reconciledOnce = true;

    let items: ArchiveSummary[] = [];
    try {
      const res = await fetch('/api/archive', { cache: 'no-store' });
      if (!res.ok) return false;
      const data = (await res.json()) as { items?: ArchiveSummary[] };
      items = Array.isArray(data.items) ? data.items : [];
    } catch {
      return false;
    }

    const localAll = await this.list();
    const localById = new Map(localAll.map((c) => [c.id, c]));
    const remoteById = new Map(items.map((r) => [r.id, r]));
    let changed = false;

    for (const remote of items) {
      const local = localById.get(remote.id);
      if (remote.deletedFromApp) {
        const deletedTs = remote.deletedAt ? Date.parse(remote.deletedAt) : remote.updatedAt;
        const cutoff = Number.isFinite(deletedTs) ? Math.max(deletedTs, remote.updatedAt) : remote.updatedAt;
        if (local && local.updatedAt <= cutoff) {
          await deleteLocalOnly(local.id);
          localById.delete(local.id);
          changed = true;
        }
        continue;
      }

      const needsHydrate =
        !local ||
        remote.updatedAt > local.updatedAt ||
        remote.turnCount !== local.turns.length ||
        remote.title !== local.title ||
        remote.mode !== local.mode ||
        JSON.stringify(remote.participants ?? []) !== JSON.stringify(local.participants ?? []);

      if (needsHydrate) {
        try {
          const fullRes = await fetch(`/api/archive?id=${encodeURIComponent(remote.id)}`, {
            cache: 'no-store',
          });
          if (fullRes.ok) {
            const full = (await fullRes.json()) as Conversation;
            if (full && full.id === remote.id) {
              const clean: Conversation = {
                id: full.id,
                title: full.title,
                titleCustomized: full.titleCustomized,
                mode: full.mode,
                fixedPersonaId: full.fixedPersonaId,
                participants: full.participants,
                roomAutoSelect: full.roomAutoSelect,
                turns: full.turns ?? [],
                updatedAt: full.updatedAt ?? Date.now(),
              };
              await this.put(clean, { skipArchive: true });
              localById.set(clean.id, clean);
              changed = true;
            }
          }
        } catch {
          // Skip transient read error
        }
      }
    }

    for (const local of localById.values()) {
      const remote = remoteById.get(local.id);
      const shouldUpload =
        !remote || (!remote.deletedFromApp && local.updatedAt > remote.updatedAt);
      if (shouldUpload) {
        try {
          await fetch('/api/archive', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'upsert', conversation: local }),
          });
        } catch {
          break;
        }
      }
    }

    return changed;
  },

  async syncAllToArchive(force = false): Promise<number> {
    if (typeof window === 'undefined') return 0;
    await this.reconcileWithArchive(force);
    const all = await this.list();
    let count = 0;
    for (const conv of all) {
      try {
        const res = await fetch('/api/archive', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'upsert', conversation: conv }),
        });
        if (res.ok) count++;
      } catch {
        break;
      }
    }
    return count;
  },

  async restoreFromArchive(id: string): Promise<Conversation | null> {
    if (typeof window === 'undefined') return null;
    try {
      const res = await fetch('/api/archive', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'restore', id }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { conversation?: Conversation };
      if (!data.conversation) return null;
      const clean: Conversation = {
        id: data.conversation.id,
        title: data.conversation.title,
        titleCustomized: data.conversation.titleCustomized,
        mode: data.conversation.mode,
        fixedPersonaId: data.conversation.fixedPersonaId,
        participants: data.conversation.participants,
        roomAutoSelect: data.conversation.roomAutoSelect,
        turns: data.conversation.turns ?? [],
        updatedAt: data.conversation.updatedAt ?? Date.now(),
      };
      await this.put(clean, { skipArchive: true });
      return clean;
    } catch {
      return null;
    }
  },
};
