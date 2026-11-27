import fs from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { CURATED_QUOTES, type PersonaQuote } from '@/lib/personas/quotes';

export const runtime = 'nodejs';

let cachedPool: PersonaQuote[] | null = null;

async function readPool(): Promise<readonly PersonaQuote[]> {
  if (cachedPool) return cachedPool;
  const localFile = path.join(process.cwd(), 'library-data', 'quotes-pool.json');
  try {
    const raw = await fs.readFile(/*turbopackIgnore: true*/ localFile, 'utf-8');
    const parsed = JSON.parse(raw) as PersonaQuote[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      cachedPool = parsed;
      return cachedPool;
    }
  } catch {
    // Fallback to embedded curated pool
  }
  return CURATED_QUOTES;
}

export async function GET() {
  const pool = await readPool();
  return NextResponse.json(pool, {
    headers: {
      'cache-control': 'private, max-age=3600',
    },
  });
}
