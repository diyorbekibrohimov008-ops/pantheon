'use client';

import React, { useState } from 'react';
import { formatFileSize, type Attachment } from '@/lib/chat/attachments';
import type { StoredTurn } from '@/lib/chat/orchestrate';
import { getPersona, visiblePersonas } from '@/lib/personas/registry';

interface MessageViewProps {
  turn: StoredTurn;
  selected: boolean;
  loadingStatus?: string | null;
  disabled?: boolean;
  inRoom?: boolean;
  onSelectSources: () => void;
  onEditUserTurn?: (newText: string, attachments?: Attachment[]) => void;
  onAskAnother?: (personaId: string) => void;
  onReplyMention?: (shortName: string) => void;
}

export function MessageView({
  turn,
  selected,
  loadingStatus,
  disabled = false,
  inRoom = false,
  onSelectSources,
  onEditUserTurn,
  onAskAnother,
  onReplyMention,
}: MessageViewProps) {
  const [showPicker, setShowPicker] = useState(false);
  const [showReasoning, setShowReasoning] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(turn.content);

  if (turn.role === 'user') {
    function startEditing() {
      setDraft(turn.content);
      setEditing(true);
    }

    function submitEdit() {
      const trimmed = draft.trim();
      if (!trimmed) return;
      setEditing(false);
      onEditUserTurn?.(trimmed, turn.attachments);
    }

    return (
      <article
        data-testid="user-message"
        className="group border-l-2 border-rule pl-4 py-1"
      >
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="text-xs text-muted">You</div>
          {onEditUserTurn && !editing && (
            <button
              type="button"
              disabled={disabled}
              data-testid="edit-question-btn"
              onClick={startEditing}
              title="Edit this question and restart the conversation from here"
              className="inline-flex items-center gap-1 text-xs text-muted opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 hover:text-brass disabled:opacity-30 transition-all"
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
              <span>Edit</span>
            </button>
          )}
        </div>

        {editing ? (
          <div className="space-y-2 mt-1">
            <textarea
              rows={3}
              autoFocus
              data-testid="edit-question-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  submitEdit();
                } else if (e.key === 'Escape') {
                  setEditing(false);
                }
              }}
              className="w-full bg-elevated border border-brass/70 px-3 py-2 text-[15px] text-ink focus:outline-none focus:border-brass resize-y"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="save-edit-question-btn"
                disabled={!draft.trim()}
                onClick={submitEdit}
                className="px-3 py-1 text-xs bg-brass text-brass-fg font-medium hover:bg-brass-hover disabled:opacity-40 transition-colors"
              >
                Save &amp; restart from here
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-3 py-1 text-xs border border-rule text-muted hover:text-ink transition-colors"
              >
                Cancel
              </button>
              <span className="text-[11px] text-muted">
                Replies after this point will regenerate.
              </span>
            </div>
          </div>
        ) : (
          <>
            <div className="text-[15px] text-ink leading-relaxed whitespace-pre-wrap">
              {turn.content}
            </div>
            {turn.attachments && turn.attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {turn.attachments.map((att) => (
                  <span
                    key={att.id}
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] border border-rule bg-surface text-muted"
                  >
                    <span className="text-ink font-medium">{att.name}</span>
                    <span className="tabular-nums">{formatFileSize(att.size)}</span>
                  </span>
                ))}
              </div>
            )}
          </>
        )}
      </article>
    );
  }

  const persona = turn.personaId ? getPersona(turn.personaId) : undefined;
  const sourceCount = turn.sources?.length ?? 0;

  return (
    <article
      data-testid="assistant-message"
      onClick={onSelectSources}
      className={`border-t border-rule pt-6 pb-2 transition-colors ${
        selected ? 'bg-surface/60 -mx-3 px-3' : ''
      }`}
    >
      <header className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <div>
          <span className="font-serif text-xl text-brass">
            {persona?.name ?? turn.personaId ?? 'Thinker'}
          </span>
          {turn.routeReason && (
            <span className="ml-3 text-xs text-muted">
              {turn.routeReason}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs">
          {sourceCount > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectSources();
              }}
              className="text-slate-ink hover:text-brass transition-colors"
            >
              {sourceCount} {sourceCount === 1 ? 'citation' : 'citations'}
            </button>
          )}
          {inRoom && onReplyMention && persona && (
            <button
              type="button"
              data-testid={`reply-mention-${persona.id}`}
              onClick={(e) => {
                e.stopPropagation();
                onReplyMention(persona.shortName);
              }}
              className="text-muted hover:text-brass transition-colors"
            >
              Reply to @{persona.shortName}
            </button>
          )}
          {!inRoom && onAskAnother && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowPicker((v) => !v);
              }}
              className="text-muted hover:text-ink transition-colors"
            >
              Ask someone else
            </button>
          )}
        </div>
      </header>

      {turn.libraryMissing && (
        <p className="text-xs text-brass mb-2">
          Library unavailable — answering from persona profile only.
        </p>
      )}

      {turn.reasoning && (
        <div className="mb-3">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowReasoning((v) => !v);
            }}
            className="text-xs text-muted hover:text-ink transition-colors"
          >
            {showReasoning ? 'Hide private reasoning' : 'Show private reasoning'}
          </button>
          {showReasoning && (
            <div className="mt-2 border-l border-rule pl-3 text-xs text-muted whitespace-pre-wrap leading-relaxed">
              {turn.reasoning}
            </div>
          )}
        </div>
      )}

      <div className="reading-folio text-[17px] text-ink whitespace-pre-wrap">
        {turn.content || (
          <span className="text-sm text-muted italic">
            {loadingStatus || 'Consulting primary sources…'}
          </span>
        )}
      </div>

      {showPicker && onAskAnother && (
        <div
          className="mt-4 p-3 border border-rule bg-surface space-y-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="text-xs text-muted">
            Re-answer this question as another thinker:
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
            {visiblePersonas()
              .filter((p) => p.id !== turn.personaId)
              .map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setShowPicker(false);
                    onAskAnother(p.id);
                  }}
                  className="px-2.5 py-1 text-xs border border-rule text-ink hover:border-brass hover:text-brass transition-colors"
                >
                  {p.shortName}
                </button>
              ))}
          </div>
        </div>
      )}

      {/* Compact inline citations on smaller viewports where right margin hides */}
      {sourceCount > 0 && selected && (
        <details className="mt-4 lg:hidden border-t border-rule pt-2">
          <summary className="text-xs text-slate-ink cursor-pointer">
            View {sourceCount} source {sourceCount === 1 ? 'passage' : 'passages'}
          </summary>
          <div className="mt-2 space-y-2">
            {turn.sources?.map((s, idx) => (
              <div key={idx} className="text-xs text-muted border-l border-slate-ink pl-2">
                <div className="text-brass">
                  {s.work}
                  {s.section ? ` — ${s.section}` : ''}
                </div>
                <p className="font-serif text-ink/85 mt-0.5">
                  “{s.text.slice(0, 240)}…”
                </p>
              </div>
            ))}
          </div>
        </details>
      )}
    </article>
  );
}
