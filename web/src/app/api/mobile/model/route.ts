import { NextResponse, type NextRequest } from 'next/server';
import { unloadOllamaModel } from '@/lib/llm/openai-compat';

export const runtime = 'nodejs';

const OLLAMA_ORIGIN = 'http://127.0.0.1:11434';
const OLLAMA_V1 = `${OLLAMA_ORIGIN}/v1`;

async function getLoadedOllamaModels(): Promise<string[]> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1500);
    const res = await fetch(`${OLLAMA_ORIGIN}/api/ps`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return [];
    const json = (await res.json()) as { models?: { name?: string }[] };
    return (json.models ?? []).map((m) => m.name ?? '').filter(Boolean);
  } catch {
    return [];
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      model?: string;
      prewarm?: boolean;
    };
    const targetModel = (body.model ?? '').trim();
    const loaded = await getLoadedOllamaModels();

    // Evict any currently resident model that differs from targetModel (strictly 1 in VRAM)
    const evicted: string[] = [];
    for (const m of loaded) {
      if (!targetModel || m !== targetModel) {
        await unloadOllamaModel(OLLAMA_V1, m);
        evicted.push(m);
      }
    }

    if (targetModel && body.prewarm) {
      void fetch(`${OLLAMA_ORIGIN}/api/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: targetModel, keep_alive: '15m' }),
      }).catch(() => {});
    }

    return NextResponse.json({
      ok: true,
      model: targetModel || null,
      evicted,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Model switch failed' },
      { status: 500 },
    );
  }
}
