'use client';

import React from 'react';
import Link from 'next/link';

interface BackendBannerProps {
  message: string;
  onUseDirectLibrary?: () => void;
  onUseSmallerModel?: () => void;
  onUseOllama?: () => void;
  onDismiss?: () => void;
}

export function BackendBanner({
  message,
  onUseDirectLibrary,
  onUseSmallerModel,
  onUseOllama,
  onDismiss,
}: BackendBannerProps) {
  return (
    <div
      role="alert"
      className="border border-brass/60 bg-surface px-4 py-3 text-sm space-y-2"
    >
      <p className="text-ink">{message}</p>
      <div className="flex flex-wrap items-center gap-2">
        {onUseDirectLibrary && (
          <button
            type="button"
            onClick={onUseDirectLibrary}
            className="px-3 py-1 text-xs border border-brass text-brass hover:bg-brass/10 transition-colors"
          >
            Use Direct Library (no AI)
          </button>
        )}
        {onUseSmallerModel && (
          <button
            type="button"
            onClick={onUseSmallerModel}
            className="px-3 py-1 text-xs border border-rule text-ink hover:border-brass transition-colors"
          >
            Try smaller 1.7B model
          </button>
        )}
        {onUseOllama && (
          <button
            type="button"
            onClick={onUseOllama}
            className="px-3 py-1 text-xs border border-rule text-ink hover:border-brass transition-colors"
          >
            Switch to Local Ollama
          </button>
        )}
        <Link
          href="/settings"
          className="px-3 py-1 text-xs border border-rule text-muted hover:text-ink transition-colors"
        >
          Open settings
        </Link>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="ml-auto text-xs text-muted hover:text-ink transition-colors"
          >
            Dismiss
          </button>
        )}
      </div>
    </div>
  );
}
