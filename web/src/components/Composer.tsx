'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  formatFileSize,
  parseLocalFile,
  type Attachment,
} from '@/lib/chat/attachments';

interface ComposerProps {
  variant?: 'hero' | 'dock';
  placeholder?: string;
  disabled?: boolean;
  generating?: boolean;
  onSubmit: (text: string, attachments?: Attachment[]) => void;
  onStop?: () => void;
  submitLabel?: string;
  leftExtras?: React.ReactNode;
  rightExtras?: React.ReactNode;
  insertMention?: { text: string; seq: number } | null;
}

const ACCEPTED_FILES =
  '.txt,.md,.markdown,.csv,.tsv,.json,.pdf,.py,.ts,.tsx,.js,.jsx,.html,.css,.xml,.yaml,.yml,.log';

export function Composer({
  variant = 'dock',
  placeholder = 'Ask Pantheon…',
  disabled = false,
  generating = false,
  onSubmit,
  onStop,
  submitLabel = 'Ask',
  leftExtras,
  rightExtras,
  insertMention,
}: ComposerProps) {
  const [value, setValue] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [readingFiles, setReadingFiles] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const isHero = variant === 'hero';

  useEffect(() => {
    if (!insertMention?.text) return;
    setValue((prev) => {
      const prefix = prev.length > 0 && !/\s$/.test(prev) ? `${prev} ` : prev;
      return `${prefix}${insertMention.text} `;
    });
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
        el.style.height = 'auto';
        const maxHeight = isHero ? 200 : 160;
        el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
      }
    });
  }, [insertMention?.seq, insertMention?.text, isHero]);

  function resizeTextarea(el: HTMLTextAreaElement | null) {
    if (!el) return;
    el.style.height = 'auto';
    const maxHeight = isHero ? 200 : 160;
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
  }

  async function addFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setFileError(null);
    setReadingFiles(true);
    try {
      const parsed: Attachment[] = [];
      for (const f of files.slice(0, 6)) {
        if (f.size > 15 * 1024 * 1024) {
          setFileError(`${f.name} is larger than 15 MB and was skipped.`);
          continue;
        }
        parsed.push(await parseLocalFile(f));
      }
      if (parsed.length > 0) {
        setAttachments((prev) => [...prev, ...parsed].slice(0, 8));
      }
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Could not read attached file.');
    } finally {
      setReadingFiles(false);
    }
  }

  function removeAttachment(id: string) {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }

  function submitCurrent() {
    if (disabled || generating || readingFiles) return;
    const trimmed = value.trim();
    if (!trimmed && attachments.length === 0) return;
    const finalText = trimmed || 'Please read the attached file and share your perspective.';
    const filesToSend = attachments.length > 0 ? [...attachments] : undefined;
    setValue('');
    setAttachments([]);
    setFileError(null);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    onSubmit(finalText, filesToSend);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    submitCurrent();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitCurrent();
    }
  }

  const canSend = Boolean((value.trim() || attachments.length > 0) && !disabled && !readingFiles);

  return (
    <form
      onSubmit={handleSubmit}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files?.length) {
          void addFiles(e.dataTransfer.files);
        }
      }}
      className={`composer-elevated border bg-elevated transition-colors ${
        isHero ? 'rounded-[28px] px-4 pt-3.5 pb-3' : 'rounded-2xl px-3.5 pt-2.5 pb-2.5'
      } ${dragging ? 'border-brass ring-1 ring-brass/40' : 'border-rule'}`}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPTED_FILES}
        data-testid="composer-file-input"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void addFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {attachments.length > 0 && (
        <div
          data-testid="composer-attachments"
          className="flex flex-wrap gap-2 px-1.5 pb-2.5 mb-1 border-b border-rule/60"
        >
          {attachments.map((att) => (
            <span
              key={att.id}
              title={att.note || (att.truncated ? 'Trimmed to fit local context window' : att.name)}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs border border-rule bg-surface text-ink"
            >
              <span className="max-w-[180px] truncate font-medium">{att.name}</span>
              <span className="text-muted tabular-nums">{formatFileSize(att.size)}</span>
              {att.note && <span className="text-brass">!</span>}
              <button
                type="button"
                aria-label={`Remove ${att.name}`}
                onClick={() => removeAttachment(att.id)}
                className="ml-0.5 text-muted hover:text-ink transition-colors"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {fileError && (
        <div className="px-2 pb-1.5 text-xs text-brass" role="alert">
          {fileError}
        </div>
      )}

      <textarea
        ref={textareaRef}
        rows={isHero ? 2 : 1}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          setValue(e.target.value);
          resizeTextarea(e.target);
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className={`w-full bg-transparent px-2 text-ink placeholder:text-muted/75 resize-none focus:outline-none leading-relaxed ${
          isHero ? 'py-1 text-[16px] min-h-[48px]' : 'py-1.5 text-[15px] min-h-[38px]'
        }`}
      />

      <div className="flex items-center justify-between pt-2 gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <button
            type="button"
            disabled={disabled || generating || readingFiles}
            data-testid="attach-file-btn"
            aria-label="Attach local files"
            title="Attach local files (.txt, .md, .pdf, .csv, .json, code) — processed 100% locally"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center justify-center w-9 h-9 rounded-full text-ink/80 hover:bg-surface hover:text-brass disabled:opacity-40 transition-colors shrink-0"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>

          {leftExtras}

          {!isHero && !leftExtras && (
            <span className="text-xs text-muted truncate hidden sm:inline">
              {readingFiles
                ? 'Reading local file…'
                : 'Enter to send · Shift+Enter for new line'}
            </span>
          )}
          {isHero && readingFiles && (
            <span className="text-xs text-muted">Reading local file…</span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {rightExtras}

          {generating && onStop ? (
            <button
              key="stop-btn"
              type="button"
              onClick={onStop}
              aria-label="Stop response"
              title="Stop response"
              className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3.5 py-1.5 text-xs font-medium border border-brass text-brass hover:bg-brass/10 transition-colors shrink-0"
            >
              <span className="w-2 h-2 rounded-[2px] bg-brass" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              key="submit-btn"
              type="submit"
              disabled={!canSend}
              data-testid="composer-submit-btn"
              aria-label={submitLabel}
              title={submitLabel}
              className={`inline-flex items-center justify-center rounded-full bg-brass text-brass-fg font-medium hover:bg-brass-hover disabled:opacity-35 transition-colors shrink-0 ${
                isHero ? 'w-9 h-9' : 'px-4 py-1.5 text-sm gap-1.5'
              }`}
            >
              {isHero ? (
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 19V5" />
                  <path d="m6 11 6-6 6 6" />
                </svg>
              ) : (
                submitLabel
              )}
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
