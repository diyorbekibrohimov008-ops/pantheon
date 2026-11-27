'use client';

import React, { useState } from 'react';
import type { Passage } from '@/lib/rag/retrieve';

interface SourcesMarginProps {
  speakerName?: string;
  passages: Passage[];
  libraryMissing?: boolean;
}

export function SourcesMargin({
  speakerName,
  passages,
  libraryMissing,
}: SourcesMarginProps) {
  const [expandedOrig, setExpandedOrig] = useState<Record<string, boolean>>({});

  return (
    <aside
      aria-label="Cited passages"
      className="space-y-4 text-sm"
    >
      <div className="border-b border-rule pb-2">
        <h2 className="font-serif text-base text-ink">
          Margin citations
        </h2>
        <p className="text-xs text-muted mt-0.5">
          {speakerName
            ? `Passages drawn solely from ${speakerName}’s library`
            : 'Select a reply to inspect its source passages'}
        </p>
      </div>

      {libraryMissing && (
        <div className="border border-brass/50 bg-surface p-3 text-xs text-brass">
          Library unavailable on this device. This reply was composed from the
          persona profile alone without retrieved passages.
        </div>
      )}

      {passages.length === 0 && !libraryMissing && (
        <p className="text-xs text-muted leading-relaxed">
          When a thinker answers, the exact chapters, letters, or essays pulled
          from their dedicated library appear here.
        </p>
      )}

      <ol className="space-y-4">
        {passages.map((p, idx) => {
          const itemKey = `${p.work}-${p.section}-${idx}`;
          const showOrig = Boolean(expandedOrig[itemKey]);
          const langBadge = p.lang ? p.lang.toUpperCase() : 'ORIG';
          return (
            <li
              key={itemKey}
              className="border-l-2 border-slate-ink pl-3 space-y-1.5"
            >
              <div className="text-xs font-medium text-brass">
                [{idx + 1}] {p.work}
              </div>
              {p.section && (
                <div className="text-xs text-muted">{p.section}</div>
              )}
              <blockquote className="font-serif text-[13px] leading-relaxed text-ink/85">
                “{p.text.length > 360 ? `${p.text.slice(0, 359)}…` : p.text}”
              </blockquote>
              {p.orig && (
                <div className="pt-0.5 space-y-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedOrig((prev) => ({ ...prev, [itemKey]: !prev[itemKey] }))
                    }
                    className="text-[11px] text-brass/90 hover:text-brass underline-offset-2 hover:underline"
                  >
                    {showOrig ? `Hide original (${langBadge})` : `Show original (${langBadge})`}
                  </button>
                  {showOrig && (
                    <blockquote
                      dir="auto"
                      className="rounded-lg bg-elevated/70 border border-rule/70 px-2.5 py-2 text-[12px] leading-relaxed text-muted"
                    >
                      {p.orig.length > 420 ? `${p.orig.slice(0, 419)}…` : p.orig}
                    </blockquote>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
