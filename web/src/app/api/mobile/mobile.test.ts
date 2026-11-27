import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as bootstrapGet } from './bootstrap/route';
import { POST as chatPost } from './chat/route';
import { readArchivedConversation, upsertArchivedConversation } from '@/lib/archive/vault';
import { parseYearToInt } from '@/lib/personas/schema';

let tmpArchive = '';
let prevArchiveEnv: string | undefined;

beforeEach(async () => {
  tmpArchive = await fs.mkdtemp(path.join(os.tmpdir(), 'pantheon-mobile-api-'));
  prevArchiveEnv = process.env.PANTHEON_ARCHIVE_DIR;
  process.env.PANTHEON_ARCHIVE_DIR = tmpArchive;
});

afterEach(async () => {
  if (prevArchiveEnv === undefined) {
    delete process.env.PANTHEON_ARCHIVE_DIR;
  } else {
    process.env.PANTHEON_ARCHIVE_DIR = prevArchiveEnv;
  }
  if (tmpArchive) {
    await fs.rm(tmpArchive, { recursive: true, force: true });
  }
});

describe('mobile backend API', () => {
  it('GET /api/mobile/bootstrap returns all 11 fields, 114 personas, and models', async () => {
    const res = await bootstrapGet();
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      ok: boolean;
      fields: unknown[];
      personas: { id: string; born: number; died: number | null; hasLibrary: boolean }[];
      models: { id: string }[];
    };
    expect(data.ok).toBe(true);
    expect(data.fields).toHaveLength(11);
    expect(data.personas.length).toBeGreaterThanOrEqual(114);
    expect(data.models.length).toBeGreaterThanOrEqual(2);
    expect(data.personas.some((p) => p.id === 'machiavelli' && p.hasLibrary)).toBe(true);
    const aristotle = data.personas.find((p) => p.id === 'aristotle');
    expect(typeof aristotle?.born).toBe('number');
    expect(aristotle?.born).toBe(-384);
    const machiavelli = data.personas.find((p) => p.id === 'machiavelli');
    expect(machiavelli?.born).toBe(1469);
    expect(machiavelli?.died).toBe(1527);
  });

  it('parseYearToInt parses BC, circa, AD, and null years cleanly for Android JSON contract', () => {
    expect(parseYearToInt('384 BC')).toBe(-384);
    expect(parseYearToInt('c. 872')).toBe(872);
    expect(parseYearToInt('c. 551 BC')).toBe(-551);
    expect(parseYearToInt('1441')).toBe(1441);
    expect(parseYearToInt(null)).toBeNull();
    expect(parseYearToInt('')).toBeNull();
  });

  it('POST /api/mobile/chat streams SSE route/token/sources/done in library mode and vaults to archive', async () => {
    const req = new NextRequest('http://localhost:3456/api/mobile/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        conversationId: 'mob-test-1',
        mode: 'auto',
        message: 'What would Machiavelli say about hiring mercenaries?',
        backend: 'library',
      }),
    });

    const res = await chatPost(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');

    const rawSse = await res.text();
    expect(rawSse).toContain('event: route');
    expect(rawSse).toContain('"personaId":"machiavelli"');
    expect(rawSse).toContain('event: token');
    expect(rawSse).toContain('event: sources');
    expect(rawSse).toContain('event: done');
    expect(rawSse).toContain('"title":"Hiring Mercenaries"');

    // Verify permanent vault file was written on disk
    const saved = await fs.readFile(path.join(tmpArchive, 'chats', 'mob-test-1.json'), 'utf-8');
    expect(saved).toContain('Hiring Mercenaries');
  });

  it('POST /api/mobile/chat rejects invalid conversationId with 400', async () => {
    const req = new NextRequest('http://localhost:3456/api/mobile/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        conversationId: '../evil',
        message: 'hello',
        backend: 'library',
      }),
    });
    const res = await chatPost(req);
    expect(res.status).toBe(400);
  });

  it('POST /api/mobile/chat preserves existing Discussion Room metadata when syncing from Android', async () => {
    await upsertArchivedConversation(
      {
        id: 'room-sync-keep',
        title: 'Power Roundtable',
        mode: 'room',
        participants: ['machiavelli', 'seneca', 'sun-tzu'],
        roomAutoSelect: false,
        turns: [{ role: 'user', content: 'Discuss fear vs virtue' }],
        updatedAt: 1000,
      },
      tmpArchive,
    );

    const req = new NextRequest('http://localhost:3456/api/mobile/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        conversationId: 'room-sync-keep',
        mode: 'auto',
        title: 'Power Roundtable',
        turns: [{ role: 'user', content: 'Discuss fear vs virtue' }],
        message: 'What does Seneca add?',
        backend: 'library',
      }),
    });

    const res = await chatPost(req);
    expect(res.status).toBe(200);
    await res.text();

    const after = await readArchivedConversation('room-sync-keep', tmpArchive);
    expect(after?.mode).toBe('room');
    expect(after?.participants).toEqual(['machiavelli', 'seneca', 'sun-tzu']);
    expect(after?.roomAutoSelect).toBe(false);
  });
});
