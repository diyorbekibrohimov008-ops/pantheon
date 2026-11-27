import fs from 'node:fs/promises';
import path from 'node:path';
import { NextResponse, type NextRequest } from 'next/server';

export const runtime = 'nodejs';

const SAFE_SEGMENT = /^[a-zA-Z0-9._-]+$/;

function contentTypeFor(fileName: string): string {
  if (fileName.endsWith('.json')) return 'application/json; charset=utf-8';
  if (fileName.endsWith('.json.gz') || fileName.endsWith('.gz')) {
    return 'application/gzip';
  }
  if (fileName.endsWith('.bin')) return 'application/octet-stream';
  if (fileName.endsWith('.md')) return 'text/markdown; charset=utf-8';
  return 'application/octet-stream';
}

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> },
) {
  const { path: segments } = await ctx.params;
  if (
    !segments ||
    segments.length === 0 ||
    segments.length > 3 ||
    segments.some((s) => !SAFE_SEGMENT.test(s) || s === '.' || s === '..')
  ) {
    return NextResponse.json({ error: 'Invalid library path' }, { status: 400 });
  }

  const relPath = segments.join('/');
  const source = process.env.LIBRARY_SOURCE || 'local';

  if (source === 'blob') {
    const baseUrl = process.env.LIBRARY_BLOB_BASE_URL || '';
    const prefix = process.env.LIBRARY_BLOB_PREFIX || 'pantheon-library';
    if (!baseUrl) {
      return NextResponse.json(
        { error: 'LIBRARY_BLOB_BASE_URL not configured' },
        { status: 503 },
      );
    }
    const target = `${baseUrl.replace(/\/$/, '')}/${prefix}/${relPath}`;
    const headers: Record<string, string> = {};
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      headers.Authorization = `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}`;
    }
    const upstream = await fetch(target, { headers });
    if (!upstream.ok) {
      return NextResponse.json({ error: 'Library file not found' }, { status: upstream.status });
    }
    const body = await upstream.arrayBuffer();
    return new NextResponse(body, {
      status: 200,
      headers: {
        'content-type': contentTypeFor(relPath),
        'cache-control': relPath === 'index.json' ? 'no-store' : 'private, max-age=3600',
      },
    });
  }

  // Local filesystem: check web/library-data first (Docker/self-host), then ../library (monorepo dev)
  const candidates = [
    path.resolve(process.cwd(), 'library-data', ...segments),
    path.resolve(process.cwd(), '..', 'library', ...segments),
  ];

  for (const fullPath of candidates) {
    try {
      const data = await fs.readFile(fullPath);
      return new NextResponse(data, {
        status: 200,
        headers: {
          'content-type': contentTypeFor(relPath),
          'cache-control': relPath === 'index.json' ? 'no-store' : 'private, max-age=3600',
        },
      });
    } catch {
      // try next candidate
    }
  }

  return NextResponse.json({ error: 'Library file not found' }, { status: 404 });
}
