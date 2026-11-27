'use client';

import React from 'react';
import type { FieldDef } from '@/lib/personas/registry';
import type { Persona } from '@/lib/personas/schema';
import type { LibraryIndexEntry } from '@/lib/library/loader';
import { PersonaCard } from './PersonaCard';

interface FieldSectionProps {
  field: FieldDef;
  personas: Persona[];
  localIds: ReadonlySet<string>;
  indexMeta: Record<string, LibraryIndexEntry>;
  onSelect: (persona: Persona) => void;
}

export function FieldSection({
  field,
  personas,
  localIds,
  indexMeta,
  onSelect,
}: FieldSectionProps) {
  return (
    <section
      id={`field-${field.id}`}
      data-testid={`field-section-${field.id}`}
      className="scroll-mt-20 space-y-2"
    >
      <div className="flex items-baseline justify-between border-b border-brass/40 pb-2">
        <h2 className="font-serif text-2xl text-ink">{field.label}</h2>
        <span className="text-xs text-muted tabular-nums">
          {personas.length} {personas.length === 1 ? 'mind' : 'minds'}
        </span>
      </div>

      {personas.length === 0 ? (
        <p className="py-4 text-sm text-muted">
          No thinkers in this field match your current search filter.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
          {personas.map((p) => {
            const meta = indexMeta[p.id];
            const isLocal = localIds.has(p.id);
            const hasLibrary = Boolean(meta) || isLocal;
            return (
              <PersonaCard
                key={`${field.id}-${p.id}`}
                persona={p}
                savedLocally={isLocal}
                wordCount={meta?.words}
                smallLibrary={meta?.status === 'small'}
                needsPrivateBooks={Boolean(p.byo && !hasLibrary)}
                onSelect={onSelect}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}
