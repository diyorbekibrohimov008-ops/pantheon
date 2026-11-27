'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AppShell, notifyChatsChanged } from '@/components/AppShell';
import { FieldSection } from '@/components/FieldSection';
import { OfflineBadge } from '@/components/OfflineBadge';
import type { Conversation } from '@/lib/chat/orchestrate';
import { store } from '@/lib/chat/store';
import {
  deviceStatus,
  loadIndex,
  type LibraryIndexEntry,
} from '@/lib/library/loader';
import { fields, personas, personasByField } from '@/lib/personas/registry';
import type { Persona } from '@/lib/personas/schema';

function LibraryInner() {
  const router = useRouter();
  const params = useSearchParams();
  const backendParam = params.get('backend');
  const backendFirst = backendParam ? `?backend=${encodeURIComponent(backendParam)}` : '';

  const [query, setQuery] = useState('');
  const [activeField, setActiveField] = useState<string>('all');
  const [showByo, setShowByo] = useState(false);
  const [localIds, setLocalIds] = useState<Set<string>>(new Set());
  const [indexMeta, setIndexMeta] = useState<Record<string, LibraryIndexEntry>>({});

  useEffect(() => {
    void (async () => {
      const dev = await deviceStatus();
      setLocalIds(new Set(Object.keys(dev)));
      try {
        const idx = await loadIndex();
        setIndexMeta(idx.personas);
      } catch {
        // Offline or index not built yet
      }
    })();
  }, []);

  const availableIds = useMemo(() => {
    const set = new Set<string>([...localIds, ...Object.keys(indexMeta)]);
    return set.size > 0 ? set : undefined;
  }, [localIds, indexMeta]);

  const hiddenByoCount = useMemo(
    () => personas.filter((p) => p.byo && !(availableIds?.has(p.id) ?? false)).length,
    [availableIds],
  );

  const grouped = useMemo(
    () => personasByField(availableIds, showByo),
    [availableIds, showByo],
  );

  const filteredGrouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = { ...grouped };
    for (const f of fields) {
      out[f.id] = (grouped[f.id] ?? []).filter((p) => {
        if (!q) return true;
        return `${p.name} ${p.shortName} ${p.essence} ${p.libraryNote} ${p.aliases.join(' ')}`
          .toLowerCase()
          .includes(q);
      });
    }
    return out;
  }, [grouped, query]);

  async function handleSelectPersona(persona: Persona) {
    const id = crypto.randomUUID();
    const conv: Conversation = {
      id,
      title: `Conversation with ${persona.shortName}`,
      mode: 'fixed',
      fixedPersonaId: persona.id,
      turns: [],
      updatedAt: Date.now(),
    };
    await store.put(conv);
    notifyChatsChanged();
    router.push(`/c/${id}${backendFirst}`);
  }

  const visibleFields =
    activeField === 'all' ? fields : fields.filter((f) => f.id === activeField);

  return (
    <AppShell backendQuery={backendFirst}>
      <main className="max-w-6xl w-full mx-auto px-6 py-9 space-y-8">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-6">
          <div>
            <h1 className="font-serif text-3xl text-ink">Library</h1>
            <p className="text-sm text-muted mt-1 max-w-[68ch]">
              Choose any thinker directly to open a reading-room dialogue grounded strictly in their own primary works.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <OfflineBadge />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search thinkers or works…"
              className="rounded-full bg-elevated border border-rule px-4 py-1.5 text-sm text-ink placeholder:text-muted/70 w-60 focus:outline-none focus:border-brass"
            />
          </div>
        </header>

        <section className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setActiveField('all')}
              className={`rounded-full px-3.5 py-1.5 text-xs border transition-colors ${
                activeField === 'all'
                  ? 'border-brass bg-brass/15 text-ink font-medium'
                  : 'border-rule text-muted hover:text-ink'
              }`}
            >
              All disciplines ({fields.length})
            </button>
            {fields.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setActiveField(f.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs border transition-colors ${
                  activeField === f.id
                    ? 'border-brass bg-brass/15 text-ink font-medium'
                    : 'border-rule text-muted hover:text-ink'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {hiddenByoCount > 0 && (
            <button
              type="button"
              onClick={() => setShowByo((v) => !v)}
              className={`rounded-full px-3.5 py-1.5 text-xs border transition-colors ${
                showByo
                  ? 'border-slate-ink bg-slate-ink/15 text-ink'
                  : 'border-rule text-muted hover:text-ink'
              }`}
            >
              {showByo
                ? `Showing bring-your-own (${hiddenByoCount})`
                : `Show bring-your-own (${hiddenByoCount})`}
            </button>
          )}
        </section>

        <div className="space-y-12 pb-8">
          {visibleFields.map((f) => (
            <FieldSection
              key={f.id}
              field={f}
              personas={filteredGrouped[f.id] ?? []}
              localIds={localIds}
              indexMeta={indexMeta}
              onSelect={handleSelectPersona}
            />
          ))}
        </div>
      </main>
    </AppShell>
  );
}

export default function LibraryPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-canvas text-muted p-10 text-sm">
          Opening library…
        </div>
      }
    >
      <LibraryInner />
    </Suspense>
  );
}
