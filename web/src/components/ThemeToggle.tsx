'use client';

import React, { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

export type PantheonTheme = 'dark' | 'light';

const THEME_KEY = 'pantheon_theme_v1';
let isTransitioning = false;

function readStoredTheme(): PantheonTheme {
  if (typeof window === 'undefined') return 'dark';
  try {
    return window.localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function triggerHorizonSweep() {
  if (typeof document === 'undefined') return;
  const bar = document.createElement('div');
  bar.className = 'pantheon-horizon-bar';
  bar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(bar);
  window.setTimeout(() => bar.remove(), 560);
}

interface ThemeToggleProps {
  compact?: boolean;
  testId?: string;
}

export function ThemeToggle({ compact = false, testId = 'theme-toggle' }: ThemeToggleProps) {
  const [theme, setTheme] = useState<PantheonTheme>('dark');

  useEffect(() => {
    const initial =
      document.documentElement.dataset.theme === 'light' ? 'light' : readStoredTheme();
    document.documentElement.dataset.theme = initial;
    setTheme(initial);

    const onSync = (ev: Event) => {
      const next = (ev as CustomEvent<PantheonTheme>).detail;
      if (next === 'dark' || next === 'light') {
        setTheme(next);
      }
    };
    window.addEventListener('pantheon-theme-change', onSync);
    return () => window.removeEventListener('pantheon-theme-change', onSync);
  }, []);

  function applyTheme(next: PantheonTheme) {
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      // Ignore storage errors
    }
    setTheme(next);
    window.dispatchEvent(new CustomEvent('pantheon-theme-change', { detail: next }));
  }

  function handleToggle() {
    if (isTransitioning) return;
    const next: PantheonTheme = theme === 'dark' ? 'light' : 'dark';
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (typeof document.startViewTransition !== 'function' || prefersReduced) {
      document.documentElement.classList.add('theme-fallback-transition');
      applyTheme(next);
      window.setTimeout(() => {
        document.documentElement.classList.remove('theme-fallback-transition');
      }, 400);
      return;
    }

    isTransitioning = true;
    try {
      const transition = document.startViewTransition(() => {
        flushSync(() => {
          applyTheme(next);
        });
      });

      void transition.ready.then(() => {
        triggerHorizonSweep();
      });

      void transition.finished.finally(() => {
        isTransitioning = false;
      });
    } catch {
      isTransitioning = false;
      applyTheme(next);
    }
  }

  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={handleToggle}
      data-testid={testId}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Dark mode — switch to light mode' : 'Light mode — switch to dark mode'}
      className={`group inline-flex items-center justify-center rounded-full text-muted hover:text-brass hover:bg-elevated transition-colors duration-200 focus:outline-none focus-visible:ring-1 focus-visible:ring-brass/60 ${
        compact ? 'w-8 h-8' : 'w-9 h-9'
      }`}
    >
      {isDark ? (
        /* Crescent Moon + North Star (shown in dark mode) */
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="transition-transform duration-300 group-hover:-rotate-12"
        >
          <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" />
          <circle cx="17.5" cy="5.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      ) : (
        /* Radiant Sun (shown in light mode) */
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="transition-transform duration-500 group-hover:rotate-45"
        >
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
        </svg>
      )}
    </button>
  );
}
