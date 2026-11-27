'use client';

import React from 'react';

interface ModelLoaderProps {
  progress: number;
  label: string;
}

export function ModelLoader({ progress, label }: ModelLoaderProps) {
  const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));
  return (
    <div className="border border-rule bg-surface px-4 py-3 space-y-2">
      <div className="flex items-center justify-between text-xs text-muted">
        <span className="truncate pr-4">{label}</span>
        <span className="tabular-nums text-brass">{pct}%</span>
      </div>
      <div className="h-1 bg-canvas overflow-hidden">
        <div
          className="h-full bg-brass transition-[width] duration-200"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
