import { NextResponse, type NextRequest } from 'next/server';
import type { Conversation } from '@/lib/chat/orchestrate';
import {
  exportFullArchive,
  isValidArchiveId,
  listArchivedConversations,
  markArchivedDeleted,
  readArchivedConversation,
  restoreArchivedConversation,
  upsertArchivedConversation,
} from '@/lib/archive/vault';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  if (process.env.VERCEL === '1') {
    return NextResponse.json(
      { archiveDir: '', items: [], cloudReadOnly: true },
      { headers: { 'cache-control': 'no-store' } },
    );
  }
  try {
    const id = req.nextUrl.searchParams.get('id');
    const isExport = req.nextUrl.searchParams.get('export') === '1';

    if (isExport) {
      const payload = await exportFullArchive();
      const dateStr = new Date().toISOString().slice(0, 10);
      return new NextResponse(JSON.stringify(payload, null, 2), {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'content-disposition': `attachment; filename="pantheon-permanent-archive-${dateStr}.json"`,
          'cache-control': 'no-store',
        },
      });
    }

    if (id) {
      if (!isValidArchiveId(id)) {
        return NextResponse.json({ error: 'Invalid chat ID' }, { status: 400 });
      }
      const record = await readArchivedConversation(id);
      if (!record) {
        return NextResponse.json({ error: 'Not found in archive' }, { status: 404 });
      }
      return NextResponse.json(record, { headers: { 'cache-control': 'no-store' } });
    }

    const summary = await listArchivedConversations();
    return NextResponse.json(summary, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Archive read failed' },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  if (process.env.VERCEL === '1') {
    return NextResponse.json({ ok: true, localOnly: true });
  }
  try {
    const body = (await req.json()) as {
      action?: 'upsert' | 'markDeleted' | 'restore';
      conversation?: Conversation;
      id?: string;
    };

    if (body.action === 'upsert') {
      const conv = body.conversation;
      if (!conv || typeof conv.id !== 'string' || !isValidArchiveId(conv.id)) {
        return NextResponse.json({ error: 'Invalid conversation payload' }, { status: 400 });
      }
      const saved = await upsertArchivedConversation(conv);
      return NextResponse.json({ ok: true, id: saved.id, archivedAt: saved.archivedAt });
    }

    if (body.action === 'markDeleted') {
      if (!body.id || !isValidArchiveId(body.id)) {
        return NextResponse.json({ error: 'Invalid chat ID' }, { status: 400 });
      }
      const updated = await markArchivedDeleted(body.id);
      return NextResponse.json({ ok: true, preserved: Boolean(updated) });
    }

    if (body.action === 'restore') {
      if (!body.id || !isValidArchiveId(body.id)) {
        return NextResponse.json({ error: 'Invalid chat ID' }, { status: 400 });
      }
      const restored = await restoreArchivedConversation(body.id);
      if (!restored) {
        return NextResponse.json({ error: 'Not found in archive' }, { status: 404 });
      }
      return NextResponse.json({ ok: true, conversation: restored });
    }

    return NextResponse.json({ error: 'Unknown archive action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Archive write failed' },
      { status: 500 },
    );
  }
}
