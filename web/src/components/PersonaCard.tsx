'use client';

import React from 'react';
import type { Persona } from '@/lib/personas/schema';

interface PersonaCardProps {
  persona: Persona;
  savedLocally?: boolean;
  wordCount?: number;
  smallLibrary?: boolean;
  needsPrivateBooks?: boolean;
  onSelect: (persona: Persona) => void;
}

function monogram(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function PersonaCard({
  persona,
  savedLocally,
  wordCount,
  smallLibrary,
  needsPrivateBooks,
  onSelect,
}: PersonaCardProps) {
  return (
    <button
      type="button"
      onClick={() => onSelect(persona)}
      data-testid={`persona-card-${persona.id}`}
      className="group w-full text-left border-b border-rule py-4 px-3 hover:bg-surface transition-colors flex items-start gap-4 focus:outline-none focus:bg-surface"
    >
      <div className="w-10 h-10 shrink-0 border border-rule bg-elevated flex items-center justify-center font-serif text-sm text-brass group-hover:border-brass/70 transition-colors">
        {monogram(persona.shortName)}
      </div>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-serif text-lg text-ink group-hover:text-brass transition-colors">
            {persona.name}
          </span>
          <span className="text-xs text-muted tabular-nums">
            {persona.born}–{persona.died ?? 'present'}
          </span>
        </div>

        <p className="text-sm text-muted leading-relaxed">
          {persona.essence}
        </p>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-muted/85">
          <span className="truncate max-w-md">{persona.libraryNote}</span>
          {savedLocally && (
            <span className="text-emerald-600 dark:text-emerald-400">Saved on device</span>
          )}
          {smallLibrary && (
            <span className="text-brass">Small library</span>
          )}
          {needsPrivateBooks && (
            <span className="font-mono text-[11px] text-slate-ink">
              BYO · corpus/private/{persona.id}/
            </span>
          )}
          {typeof wordCount === 'number' && wordCount > 0 && (
            <span className="tabular-nums">
              {Math.round(wordCount / 1000).toLocaleString()}k words
            </span>
          )}
        </div>
      </div>
    </button>
  );
}
