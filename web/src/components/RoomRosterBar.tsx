'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { fields, getFieldLabel, getPersona, visiblePersonas } from '@/lib/personas/registry';
import type { FieldId, Persona } from '@/lib/personas/schema';

export interface RoomRosterBarProps {
  participantIds: string[];
  activeSpeakerId?: string | null;
  speakerIndex?: number;
  totalSpeakers?: number;
  upNextIds?: string[];
  generating: boolean;
  canAnotherRound: boolean;
  onMention: (shortName: string) => void;
  onRemove: (personaId: string) => void;
  onInvite: (personaIds: string[], chimeInNow: boolean) => void;
  onAnotherRound: () => void;
}

export function RoomRosterBar({
  participantIds,
  activeSpeakerId,
  speakerIndex = 0,
  totalSpeakers = 0,
  upNextIds = [],
  generating,
  canAnotherRound,
  onMention,
  onRemove,
  onInvite,
  onAnotherRound,
}: RoomRosterBarProps) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [fieldFilter, setFieldFilter] = useState<'all' | FieldId>('all');
  const [selectedToAdd, setSelectedToAdd] = useState<string[]>([]);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!inviteOpen) return;
    function onDocClick(e: MouseEvent) {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setInviteOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setInviteOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [inviteOpen]);

  const seatedPersonas = useMemo(
    () =>
      participantIds
        .map((id) => getPersona(id))
        .filter((p): p is Persona => Boolean(p)),
    [participantIds],
  );

  const seatedSet = useMemo(() => new Set(participantIds), [participantIds]);

  const allUnseated = useMemo(
    () => visiblePersonas().filter((p) => !seatedSet.has(p.id)),
    [seatedSet],
  );

  const filteredCandidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allUnseated.filter((p) => {
      if (fieldFilter !== 'all' && !p.fields.includes(fieldFilter)) return false;
      if (!q) return true;
      return `${p.name} ${p.shortName} ${p.essence} ${p.aliases.join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [allUnseated, fieldFilter, search]);

  const primaryInActiveField = useMemo(() => {
    if (fieldFilter === 'all') return [];
    return allUnseated.filter((p) => p.fields[0] === fieldFilter);
  }, [allUnseated, fieldFilter]);

  function togglePick(id: string) {
    setSelectedToAdd((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function handleSelectPrimaryField() {
    if (primaryInActiveField.length === 0) return;
    setSelectedToAdd((prev) => {
      const next = new Set(prev);
      for (const p of primaryInActiveField) next.add(p.id);
      return Array.from(next);
    });
  }

  function commitInvite(chimeInNow: boolean) {
    if (selectedToAdd.length === 0) return;
    const batch = [...selectedToAdd];
    setSelectedToAdd([]);
    setSearch('');
    setFieldFilter('all');
    setInviteOpen(false);
    onInvite(batch, chimeInNow);
  }

  const activePersona = activeSpeakerId ? getPersona(activeSpeakerId) : undefined;
  const upNextNames = upNextIds
    .slice(0, 3)
    .map((id) => getPersona(id)?.shortName ?? id)
    .join(', ');
  const upNextMore = upNextIds.length > 3 ? ` +${upNextIds.length - 3}` : '';
  const projectedTotal = participantIds.length + selectedToAdd.length;

  return (
    <section
      data-testid="room-roster-bar"
      aria-label="Discussion Room Table"
      className="border-b border-rule/80 pb-4 mb-6 space-y-2.5"
    >
      {/* Top status bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-muted">
          <span className="font-medium text-ink">
            Discussion Table
          </span>
          <span className="tabular-nums text-muted">
            {seatedPersonas.length > 0
              ? `${seatedPersonas.length} ${seatedPersonas.length === 1 ? 'mind' : 'minds'} seated`
              : 'Auto-selecting panel…'}
          </span>
        </div>

        {generating && activePersona ? (
          <div
            data-testid="room-live-status"
            className="inline-flex items-center gap-2 text-xs text-brass"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-brass animate-pulse" />
            <span>
              Speaking {speakerIndex + 1} of {Math.max(totalSpeakers, 1)} · {activePersona.shortName}
              {upNextNames ? ` · Up next: ${upNextNames}${upNextMore}` : ''}
            </span>
          </div>
        ) : (
          <span className="text-[11px] text-muted/85">
            Click a mind to @mention · One live round, then your turn
          </span>
        )}
      </div>

      {/* Seated thinker chips + Invite + Another round */}
      <div className="flex flex-wrap items-center gap-1.5">
        {seatedPersonas.map((p) => {
          const isSpeaking = generating && activeSpeakerId === p.id;
          return (
            <div
              key={p.id}
              data-testid={`roster-chip-${p.id}`}
              className={`inline-flex items-center rounded-full border text-xs transition-colors ${
                isSpeaking
                  ? 'border-brass bg-brass/15 text-ink ring-1 ring-brass/30 font-medium'
                  : 'border-rule bg-surface text-ink hover:border-brass/60'
              }`}
            >
              <button
                type="button"
                onClick={() => onMention(p.shortName)}
                title={`Address @${p.shortName} in the composer`}
                className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 focus:outline-none"
              >
                {isSpeaking && (
                  <span className="w-1.5 h-1.5 rounded-full bg-brass animate-pulse shrink-0" />
                )}
                <span>{p.shortName}</span>
              </button>
              <button
                type="button"
                data-testid={`roster-remove-${p.id}`}
                disabled={generating || seatedPersonas.length <= 1}
                aria-label={`Remove ${p.shortName} from room`}
                title={
                  seatedPersonas.length <= 1
                    ? 'At least one thinker must remain seated'
                    : `Remove ${p.shortName}`
                }
                onClick={() => onRemove(p.id)}
                className="pr-2 pl-0.5 py-1 text-muted hover:text-ink disabled:opacity-30 transition-colors"
              >
                ×
              </button>
            </div>
          );
        })}

        {/* + Invite Popover */}
        <div ref={popoverRef} className="relative">
          <button
            type="button"
            data-testid="room-invite-btn"
            onClick={() => setInviteOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full border border-dashed border-rule px-2.5 py-1 text-xs text-muted hover:text-ink hover:border-brass transition-colors"
          >
            <span>+ Invite</span>
          </button>

          {inviteOpen && (
            <div
              data-testid="room-invite-popover"
              className="absolute left-0 top-full mt-2 z-50 w-80 sm:w-96 rounded-2xl border border-rule bg-elevated composer-elevated p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-ink">
                  Invite thinkers to the table
                </span>
                {selectedToAdd.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedToAdd([])}
                    className="text-[11px] text-muted hover:text-ink"
                  >
                    Clear ({selectedToAdd.length})
                  </button>
                )}
              </div>

              <input
                type="search"
                autoFocus
                data-testid="room-invite-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search any of 130 minds…"
                className="w-full rounded-full bg-surface border border-rule px-3 py-1.5 text-xs text-ink placeholder:text-muted/70 focus:outline-none focus:border-brass"
              />

              {/* Field filter strip */}
              <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                <button
                  type="button"
                  onClick={() => setFieldFilter('all')}
                  className={`rounded-full px-2 py-0.5 text-[11px] border transition-colors ${
                    fieldFilter === 'all'
                      ? 'border-brass bg-brass/15 text-ink'
                      : 'border-rule text-muted hover:text-ink'
                  }`}
                >
                  All
                </button>
                {fields.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFieldFilter(f.id)}
                    className={`rounded-full px-2 py-0.5 text-[11px] border transition-colors ${
                      fieldFilter === f.id
                        ? 'border-brass bg-brass/15 text-ink'
                        : 'border-rule text-muted hover:text-ink'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {fieldFilter !== 'all' && primaryInActiveField.length > 0 && (
                <button
                  type="button"
                  onClick={handleSelectPrimaryField}
                  className="w-full text-left rounded-xl border border-brass/40 bg-brass/10 px-3 py-1.5 text-[11px] text-brass hover:bg-brass/15 transition-colors"
                >
                  + Select all primary {getFieldLabel(fieldFilter)} ({primaryInActiveField.length})
                </button>
              )}

              {/* Candidate checkboxes */}
              <div className="max-h-52 overflow-y-auto space-y-0.5 pr-0.5">
                {filteredCandidates.length === 0 ? (
                  <p className="px-2 py-3 text-xs text-muted text-center">
                    No unseated thinkers match.
                  </p>
                ) : (
                  filteredCandidates.map((p) => {
                    const checked = selectedToAdd.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        data-testid={`invite-option-${p.id}`}
                        className={`flex items-start gap-2.5 rounded-xl px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                          checked ? 'bg-surface text-ink' : 'text-ink/90 hover:bg-surface/60'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePick(p.id)}
                          className="mt-0.5 accent-[var(--brass)]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{p.name}</div>
                          <div className="text-[11px] text-muted truncate">{p.essence}</div>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>

              {projectedTotal > 10 && (
                <p className="text-[11px] text-brass leading-snug">
                  Large table ({projectedTotal} minds): speakers stream sequentially; click Stop anytime to jump in.
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1 border-t border-rule/70">
                <button
                  type="button"
                  data-testid="room-invite-add-only"
                  disabled={selectedToAdd.length === 0}
                  onClick={() => commitInvite(false)}
                  className="rounded-full px-3 py-1.5 text-xs border border-rule text-ink hover:border-brass disabled:opacity-35 transition-colors"
                >
                  Add to table
                </button>
                <button
                  type="button"
                  data-testid="room-invite-chime-in"
                  disabled={selectedToAdd.length === 0 || generating}
                  onClick={() => commitInvite(true)}
                  className="rounded-full px-3 py-1.5 text-xs bg-brass text-brass-fg font-medium hover:bg-brass-hover disabled:opacity-35 transition-colors"
                >
                  Invite &amp; chime in now
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Autonomous Another round trigger */}
        {canAnotherRound && (
          <button
            type="button"
            data-testid="room-another-round-btn"
            disabled={generating}
            onClick={onAnotherRound}
            title="Let the seated minds continue debating each other for another live round"
            className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-brass/60 bg-brass/10 px-3 py-1 text-xs font-medium text-brass hover:bg-brass/20 disabled:opacity-40 transition-colors"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
              <path d="M16 16h5v5" />
            </svg>
            <span>Another round</span>
          </button>
        )}
      </div>
    </section>
  );
}
