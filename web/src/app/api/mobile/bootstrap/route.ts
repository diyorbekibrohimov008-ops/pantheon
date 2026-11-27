import { NextResponse } from 'next/server';
import { resolveArchiveRoot } from '@/lib/archive/vault';
import { loadServerIndex } from '@/lib/library/server-loader';
import { DEFAULT_LLM_SETTINGS, LOCAL_OLLAMA_MODELS } from '@/lib/llm/types';
import { fields, personas } from '@/lib/personas/registry';
import { parseYearToInt } from '@/lib/personas/schema';

export const runtime = 'nodejs';

async function probeOllama(): Promise<{
  reachable: boolean;
  loadedModels: string[];
  installedModels: string[];
}> {
  const base = 'http://127.0.0.1:11434';
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1500);
    const [psRes, tagsRes] = await Promise.all([
      fetch(`${base}/api/ps`, { signal: ctrl.signal }).catch(() => null),
      fetch(`${base}/api/tags`, { signal: ctrl.signal }).catch(() => null),
    ]);
    clearTimeout(timer);

    const reachable = Boolean((psRes && psRes.ok) || (tagsRes && tagsRes.ok));
    let loadedModels: string[] = [];
    let installedModels: string[] = [];

    if (psRes && psRes.ok) {
      const psJson = (await psRes.json()) as { models?: { name?: string }[] };
      loadedModels = (psJson.models ?? []).map((m) => m.name ?? '').filter(Boolean);
    }
    if (tagsRes && tagsRes.ok) {
      const tagsJson = (await tagsRes.json()) as { models?: { name?: string }[] };
      installedModels = (tagsJson.models ?? []).map((m) => m.name ?? '').filter(Boolean);
    }
    return { reachable, loadedModels, installedModels };
  } catch {
    return { reachable: false, loadedModels: [], installedModels: [] };
  }
}

export async function GET() {
  const [ollama, libIndex] = await Promise.all([
    probeOllama(),
    loadServerIndex().catch(() => null),
  ]);

  const builtSet = new Set(Object.keys(libIndex?.personas ?? {}));

  return NextResponse.json(
    {
      ok: true,
      version: '1.0',
      archiveDir: resolveArchiveRoot(),
      ollama,
      defaultModel: DEFAULT_LLM_SETTINGS.directModel,
      models: LOCAL_OLLAMA_MODELS.map((m) => ({
        id: m.id,
        shortLabel: m.shortLabel,
        label: m.label,
        sizeGb: m.sizeGb,
      })),
      fields,
      personas: personas.map((p) => ({
        id: p.id,
        name: p.name,
        shortName: p.shortName,
        born: parseYearToInt(p.born) ?? 0,
        died: parseYearToInt(p.died),
        fields: p.fields,
        essence: p.essence,
        libraryNote: p.libraryNote,
        byo: p.byo,
        hasLibrary: builtSet.has(p.id),
      })),
    },
    { headers: { 'cache-control': 'no-store' } },
  );
}
