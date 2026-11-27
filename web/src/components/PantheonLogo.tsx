'use client';

import React from 'react';

interface PantheonLogoProps {
  size?: number;
  className?: string;
}

export function PantheonLogo({ size = 24, className = '' }: PantheonLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="3"
        y="3"
        width="58"
        height="58"
        rx="12"
        fill="var(--p-elevated)"
        stroke="var(--p-brass)"
        strokeWidth="2.5"
        strokeOpacity="0.8"
      />
      <path
        d="M14 25 L32 14 L50 25 Z"
        stroke="var(--p-brass)"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <line x1="16" y1="29" x2="48" y2="29" stroke="var(--p-brass)" strokeWidth="2.2" />
      <line x1="21" y1="29" x2="21" y2="47" stroke="var(--p-ink)" strokeWidth="3.2" strokeLinecap="round" />
      <line x1="32" y1="29" x2="32" y2="47" stroke="var(--p-ink)" strokeWidth="3.2" strokeLinecap="round" />
      <line x1="43" y1="29" x2="43" y2="47" stroke="var(--p-ink)" strokeWidth="3.2" strokeLinecap="round" />
      <line x1="15" y1="49" x2="49" y2="49" stroke="var(--p-brass)" strokeWidth="2.8" strokeLinecap="round" />
    </svg>
  );
}
