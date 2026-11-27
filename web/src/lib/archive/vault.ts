import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Conversation, StoredTurn } from '@/lib/chat/orchestrate';
import { getPersona } from '@/lib/personas/registry';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;

export interface ArchivedRevision {
  savedAt: string;
  reason: 'edited-or-truncated';
  turns: StoredTurn[];
}

export interface ArchivedConversation extends Conversation {
  archivedAt: string;
  deletedFromApp: boolean;
  deletedAt: string | null;
  revisions?: ArchivedRevision[];
}

export interface ArchiveSummary {
  id: string;
  title: string;
  mode: 'auto' | 'fixed' | 'room';
  fixedPersonaId?: string;
  participants?: string[];
  turnCount: number;
  updatedAt: number;
  archivedAt: string;
  deletedFromApp: boolean;
  deletedAt: string | null;
}

export function resolveArchiveRoot(overrideDir?: string): string {
  const raw = (overrideDir ?? process.env.PANTHEON_ARCHIVE_DIR ?? '').trim();
  if (raw) return path.resolve(raw);
  return path.join(os.homedir(), 'Documents', 'Pantheon-Archive');
}

export function isValidArchiveId(id: string): boolean {
  return SAFE_ID_RE.test(id);
}

function safeResolveChild(parentDir: string, filename: string): string {
  const base = path.resolve(parentDir);
  const full = path.resolve(base, filename);
  if (!full.startsWith(base + path.sep)) {
    throw new Error('Invalid archive file path');
  }
  return full;
}

function slugifyTitle(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'chat';
}

export function formatConversationMarkdown(record: ArchivedConversation): string {
  const lines: string[] = [];
  lines.push(`# ${record.title}`);
  lines.push('');
  lines.push(`- **ID:** \`${record.id}\``);
  const modeLabel =
    record.mode === 'fixed'
      ? `Fixed (${getPersona(record.fixedPersonaId ?? '')?.name ?? record.fixedPersonaId ?? 'unknown'})`
      : record.mode === 'room'
        ? `Discussion Room (${
            (record.participants ?? [])
              .map((id) => getPersona(id)?.shortName ?? id)
              .join(', ') || 'Auto-selected panel'
          })`
        : 'Auto-routed';
  lines.push(`- **Mode:** ${modeLabel}`);
  lines.push(`- **Last updated:** ${new Date(record.updatedAt).toISOString()}`);
  lines.push(`- **Status:** ${record.deletedFromApp ? `Removed from app sidebar on ${record.deletedAt ?? 'unknown'} (preserved permanently)` : 'Active in app'}`);
  lines.push('');
  lines.push('---');
  lines.push('');

  for (const turn of record.turns) {
    if (turn.role === 'user') {
      lines.push('## You');
      lines.push('');
      lines.push(turn.content);
      if (turn.attachments?.length) {
        lines.push('');
        lines.push(`*Attachments:* ${turn.attachments.map((a) => a.name).join(', ')}`);
      }
      lines.push('');
    } else {
      const speakerLabel = turn.personaId
        ? (getPersona(turn.personaId)?.name ?? turn.personaId)
        : 'Thinker';
      lines.push(`## ${speakerLabel}`);
      if (turn.routeReason) {
        lines.push(`*${turn.routeReason}*`);
      }
      lines.push('');
      lines.push(turn.content);
      if (turn.sources?.length) {
        lines.push('');
        lines.push('**Cited sources:**');
        for (const s of turn.sources) {
          lines.push(`- ${s.work}${s.section ? ` (${s.section})` : ''}`);
        }
      }
      lines.push('');
    }
  }

  if (record.revisions && record.revisions.length > 0) {
    lines.push('---');
    lines.push('');
    lines.push('## Earlier Branches Preserved Before Edits');
    lines.push('');
    record.revisions.forEach((rev, i) => {
      lines.push(`### Revision ${i + 1} (${rev.savedAt})`);
      lines.push('');
      for (const turn of rev.turns) {
        const who =
          turn.role === 'user'
            ? 'You'
            : turn.personaId
              ? (getPersona(turn.personaId)?.name ?? turn.personaId)
              : 'Thinker';
        lines.push(`**${who}:** ${turn.content}`);
        lines.push('');
      }
    });
  }

  return lines.join('\n');
}

async function ensureDirs(root: string) {
  const chatsDir = path.join(root, 'chats');
  const readableDir = path.join(root, 'readable');
  await fs.mkdir(chatsDir, { recursive: true });
  await fs.mkdir(readableDir, { recursive: true });
  return { chatsDir, readableDir };
}

async function writeReadableCopy(readableDir: string, record: ArchivedConversation) {
  const shortId = record.id.slice(0, 12);
  const suffix = `__${shortId}.md`;
  const targetName = `${slugifyTitle(record.title)}${suffix}`;
  const targetPath = safeResolveChild(readableDir, targetName);

  // Clean up older renamed .md slug for the exact same chat ID (JSON record is never deleted)
  try {
    const entries = await fs.readdir(readableDir);
    for (const name of entries) {
      if (name.endsWith(suffix) && name !== targetName) {
        const oldPath = safeResolveChild(readableDir, name);
        await fs.unlink(oldPath).catch(() => {});
      }
    }
  } catch {
    // Ignore readdir failure
  }

  await fs.writeFile(targetPath, formatConversationMarkdown(record), 'utf-8');
}

export async function readArchivedConversation(
  id: string,
  overrideDir?: string,
): Promise<ArchivedConversation | null> {
  if (!isValidArchiveId(id)) return null;
  const root = resolveArchiveRoot(overrideDir);
  const chatsDir = path.join(root, 'chats');
  const filePath = safeResolveChild(chatsDir, `${id}.json`);
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(raw) as ArchivedConversation;
  } catch {
    return null;
  }
}

/**
 * Permanently writes or updates a conversation in the local disk archive.
 * If an edit shortened an earlier thread, the previous branch is preserved inside `revisions`.
 */
export async function upsertArchivedConversation(
  conv: Conversation,
  overrideDir?: string,
): Promise<ArchivedConversation> {
  if (!isValidArchiveId(conv.id)) {
    throw new Error('Invalid conversation ID');
  }
  const root = resolveArchiveRoot(overrideDir);
  const { chatsDir, readableDir } = await ensureDirs(root);
  const filePath = safeResolveChild(chatsDir, `${conv.id}.json`);

  const existing = await readArchivedConversation(conv.id, overrideDir);
  const nowIso = new Date().toISOString();
  const revisions: ArchivedRevision[] = [...(existing?.revisions ?? [])];

  // Preserve previous branch if the user edited an earlier question and pruned later turns
  if (
    existing &&
    existing.turns.length > 0 &&
    conv.turns.length < existing.turns.length
  ) {
    revisions.push({
      savedAt: nowIso,
      reason: 'edited-or-truncated',
      turns: existing.turns,
    });
  }

  const record: ArchivedConversation = {
    ...conv,
    archivedAt: nowIso,
    deletedFromApp: false,
    deletedAt: null,
    revisions: revisions.length > 0 ? revisions.slice(-25) : undefined,
  };

  await fs.writeFile(filePath, JSON.stringify(record, null, 2), 'utf-8');
  await writeReadableCopy(readableDir, record);
  return record;
}

/**
 * Marks a conversation as deleted from the app UI while permanently keeping
 * both its JSON and Markdown files on disk. Never deletes files.
 */
export async function markArchivedDeleted(
  id: string,
  overrideDir?: string,
): Promise<ArchivedConversation | null> {
  if (!isValidArchiveId(id)) {
    throw new Error('Invalid conversation ID');
  }
  const existing = await readArchivedConversation(id, overrideDir);
  if (!existing) return null;

  const root = resolveArchiveRoot(overrideDir);
  const { chatsDir, readableDir } = await ensureDirs(root);
  const filePath = safeResolveChild(chatsDir, `${id}.json`);
  const nowIso = new Date().toISOString();

  const updated: ArchivedConversation = {
    ...existing,
    archivedAt: nowIso,
    deletedFromApp: true,
    deletedAt: nowIso,
  };

  await fs.writeFile(filePath, JSON.stringify(updated, null, 2), 'utf-8');
  await writeReadableCopy(readableDir, updated);
  return updated;
}

export async function restoreArchivedConversation(
  id: string,
  overrideDir?: string,
): Promise<ArchivedConversation | null> {
  if (!isValidArchiveId(id)) {
    throw new Error('Invalid conversation ID');
  }
  const existing = await readArchivedConversation(id, overrideDir);
  if (!existing) return null;

  const root = resolveArchiveRoot(overrideDir);
  const { chatsDir, readableDir } = await ensureDirs(root);
  const filePath = safeResolveChild(chatsDir, `${id}.json`);
  const nowIso = new Date().toISOString();

  const updated: ArchivedConversation = {
    ...existing,
    updatedAt: Date.now(),
    archivedAt: nowIso,
    deletedFromApp: false,
    deletedAt: null,
  };

  await fs.writeFile(filePath, JSON.stringify(updated, null, 2), 'utf-8');
  await writeReadableCopy(readableDir, updated);
  return updated;
}

export async function listArchivedConversations(
  overrideDir?: string,
): Promise<{ archiveDir: string; items: ArchiveSummary[] }> {
  const root = resolveArchiveRoot(overrideDir);
  const chatsDir = path.join(root, 'chats');
  let files: string[] = [];
  try {
    files = (await fs.readdir(chatsDir)).filter((f) => f.endsWith('.json'));
  } catch {
    return { archiveDir: root, items: [] };
  }

  const items: ArchiveSummary[] = [];
  for (const file of files) {
    try {
      const raw = await fs.readFile(safeResolveChild(chatsDir, file), 'utf-8');
      const rec = JSON.parse(raw) as ArchivedConversation;
      items.push({
        id: rec.id,
        title: rec.title,
        mode: rec.mode,
        fixedPersonaId: rec.fixedPersonaId,
        participants: rec.participants,
        turnCount: rec.turns?.length ?? 0,
        updatedAt: rec.updatedAt ?? 0,
        archivedAt: rec.archivedAt,
        deletedFromApp: Boolean(rec.deletedFromApp),
        deletedAt: rec.deletedAt ?? null,
      });
    } catch {
      // Skip unreadable file
    }
  }

  items.sort((a, b) => b.updatedAt - a.updatedAt);
  return { archiveDir: root, items };
}

export async function exportFullArchive(
  overrideDir?: string,
): Promise<{ archiveDir: string; exportedAt: string; chats: ArchivedConversation[] }> {
  const root = resolveArchiveRoot(overrideDir);
  const chatsDir = path.join(root, 'chats');
  let files: string[] = [];
  try {
    files = (await fs.readdir(chatsDir)).filter((f) => f.endsWith('.json'));
  } catch {
    return { archiveDir: root, exportedAt: new Date().toISOString(), chats: [] };
  }

  const chats: ArchivedConversation[] = [];
  for (const file of files) {
    try {
      const raw = await fs.readFile(safeResolveChild(chatsDir, file), 'utf-8');
      chats.push(JSON.parse(raw) as ArchivedConversation);
    } catch {
      // Skip malformed
    }
  }
  chats.sort((a, b) => b.updatedAt - a.updatedAt);
  return { archiveDir: root, exportedAt: new Date().toISOString(), chats };
}
