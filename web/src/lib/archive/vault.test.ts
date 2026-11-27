import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Conversation } from '@/lib/chat/orchestrate';
import {
  exportFullArchive,
  isValidArchiveId,
  listArchivedConversations,
  markArchivedDeleted,
  readArchivedConversation,
  restoreArchivedConversation,
  upsertArchivedConversation,
} from './vault';

let tmpDir = '';

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pantheon-vault-test-'));
});

afterEach(async () => {
  if (tmpDir) {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

describe('permanent local chat vault', () => {
  it('rejects path-traversal IDs', () => {
    expect(isValidArchiveId('abc-123_XYZ')).toBe(true);
    expect(isValidArchiveId('../escape')).toBe(false);
    expect(isValidArchiveId('a/b')).toBe(false);
    expect(isValidArchiveId('')).toBe(false);
  });

  it('archives JSON + Markdown, preserves edit revisions, and keeps deleted chats permanently', async () => {
    const conv: Conversation = {
      id: 'chat-seneca-1',
      title: 'Stoic Study',
      mode: 'fixed',
      fixedPersonaId: 'seneca',
      updatedAt: 1000,
      turns: [
        { role: 'user', content: 'First question about time' },
        { role: 'assistant', personaId: 'seneca', content: 'Time is our scarcest possession.' },
        { role: 'user', content: 'Second question about anger' },
        { role: 'assistant', personaId: 'seneca', content: 'Anger is temporary madness.' },
      ],
    };

    await upsertArchivedConversation(conv, tmpDir);

    // Edit question 1 (truncates turns from 4 -> 2): previous 4-turn branch must be preserved in revisions
    const edited: Conversation = {
      ...conv,
      updatedAt: 2000,
      turns: [
        { role: 'user', content: 'Edited first question' },
        { role: 'assistant', personaId: 'seneca', content: 'Fresh answer.' },
      ],
    };
    await upsertArchivedConversation(edited, tmpDir);

    const afterEdit = await readArchivedConversation('chat-seneca-1', tmpDir);
    expect(afterEdit?.turns).toHaveLength(2);
    expect(afterEdit?.revisions).toHaveLength(1);
    expect(afterEdit?.revisions?.[0].turns).toHaveLength(4);

    // Delete from app sidebar: file must STILL exist on disk with deletedFromApp: true
    const deleted = await markArchivedDeleted('chat-seneca-1', tmpDir);
    expect(deleted?.deletedFromApp).toBe(true);
    expect(deleted?.deletedAt).toBeTruthy();

    const listing = await listArchivedConversations(tmpDir);
    expect(listing.items).toHaveLength(1);
    expect(listing.items[0].deletedFromApp).toBe(true);

    // Verify human-readable Markdown file exists
    const mdFiles = await fs.readdir(path.join(tmpDir, 'readable'));
    expect(mdFiles.some((f) => f.endsWith('__chat-seneca-.md'))).toBe(true);
    const mdContent = await fs.readFile(path.join(tmpDir, 'readable', mdFiles[0]), 'utf-8');
    expect(mdContent).toContain('Stoic Study');
    expect(mdContent).toContain('Earlier Branches Preserved Before Edits');

    // Restore flips deletedFromApp back to false while keeping full history
    const restored = await restoreArchivedConversation('chat-seneca-1', tmpDir);
    expect(restored?.deletedFromApp).toBe(false);
    expect(restored?.turns).toHaveLength(2);

    const full = await exportFullArchive(tmpDir);
    expect(full.chats).toHaveLength(1);
  });

  it('archives Discussion Room metadata, participants, and readable display names cleanly', async () => {
    const roomConv: Conversation = {
      id: 'room-debate-1',
      title: 'Nature of Power',
      mode: 'room',
      participants: ['machiavelli', 'seneca', 'sun-tzu'],
      roomAutoSelect: false,
      updatedAt: 3000,
      turns: [
        { role: 'user', content: 'Should rulers seek fear or respect?' },
        { role: 'assistant', personaId: 'machiavelli', content: 'Fear is steadier than fickle affection.' },
        { role: 'assistant', personaId: 'seneca', content: 'Niccolò confuses terror with authority.' },
      ],
    };

    await upsertArchivedConversation(roomConv, tmpDir);
    const restored = await readArchivedConversation('room-debate-1', tmpDir);
    expect(restored?.mode).toBe('room');
    expect(restored?.participants).toEqual(['machiavelli', 'seneca', 'sun-tzu']);

    const listing = await listArchivedConversations(tmpDir);
    expect(listing.items[0].mode).toBe('room');
    expect(listing.items[0].participants).toEqual(['machiavelli', 'seneca', 'sun-tzu']);

    const mdFiles = await fs.readdir(path.join(tmpDir, 'readable'));
    const mdContent = await fs.readFile(path.join(tmpDir, 'readable', mdFiles[0]), 'utf-8');
    expect(mdContent).toContain('Discussion Room (Machiavelli, Seneca, Sun Tzu)');
    expect(mdContent).toContain('## Niccolò Machiavelli');
    expect(mdContent).toContain('## Lucius Annaeus Seneca');
  });
});
