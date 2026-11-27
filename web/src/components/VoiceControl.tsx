'use client';

import React from 'react';
import type { VoiceMode, VoiceState } from '@/lib/voice/session';

interface VoiceControlProps {
  active: boolean;
  state: VoiceState;
  mode: VoiceMode;
  status?: string | null;
  error: string | null;
  disabled?: boolean;
  disabledReason?: string;
  onToggle: () => void;
  onModeChange: (mode: VoiceMode) => void;
  onPttDown: () => void;
  onPttUp: () => void;
}

const STATE_LABELS: Record<VoiceState, string> = {
  idle: 'Voice off',
  listening: 'Listening on device',
  transcribing: 'Transcribing locally…',
  thinking: 'Composing reply…',
  speaking: 'Speaking (speak to interrupt)',
};

export function VoiceControl({
  active,
  state,
  mode,
  status,
  error,
  disabled = false,
  disabledReason,
  onToggle,
  onModeChange,
  onPttDown,
  onPttUp,
}: VoiceControlProps) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        disabled={disabled}
        data-testid="voice-toggle-btn"
        title={disabled ? disabledReason || 'Voice mode is unavailable here' : active ? 'End voice session' : 'Start local voice conversation'}
        onClick={onToggle}
        className={`rounded-full px-3 py-1.5 text-xs border transition-colors ${
          disabled
            ? 'border-rule/60 bg-surface/50 text-muted/55 cursor-not-allowed'
            : active
              ? 'border-brass bg-brass/15 text-ink'
              : 'border-rule bg-surface text-muted hover:text-ink hover:border-brass/60'
        }`}
      >
        {active ? 'End voice' : 'Start voice'}
      </button>

      {active && !disabled && (
        <>
          <div className="inline-flex rounded-full overflow-hidden border border-rule text-xs">
            <button
              type="button"
              onClick={() => onModeChange('handsfree')}
              className={`px-2.5 py-1 transition-colors ${
                mode === 'handsfree'
                  ? 'bg-surface text-ink font-medium'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Hands-free
            </button>
            <button
              type="button"
              onClick={() => onModeChange('ptt')}
              className={`px-2.5 py-1 transition-colors ${
                mode === 'ptt'
                  ? 'bg-surface text-ink font-medium'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Push to talk
            </button>
          </div>

          {mode === 'ptt' && (
            <button
              type="button"
              data-testid="voice-ptt-btn"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId);
                onPttDown();
              }}
              onPointerUp={onPttUp}
              onPointerCancel={onPttUp}
              className="rounded-full px-3 py-1 text-xs border border-brass text-brass hover:bg-brass/15 select-none transition-colors"
            >
              Hold to speak
            </button>
          )}

          <span className="text-xs text-brass">
            {status || STATE_LABELS[state]}
          </span>
        </>
      )}

      {error && (
        <span role="alert" className="text-xs text-brass">
          {error}
        </span>
      )}
    </div>
  );
}
