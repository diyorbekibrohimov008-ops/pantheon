'use client';

import React, { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ThemeToggle } from '@/components/ThemeToggle';

function LoginForm() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const router = useRouter();
  const params = useSearchParams();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'Incorrect password.');
        setSubmitting(false);
        return;
      }
      const next = params.get('next') || '/';
      router.push(next);
      router.refresh();
    } catch {
      setError('Could not reach the server. Check your connection.');
      setSubmitting(false);
    }
  }

  return (
    <form method="post" action="/api/login" onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label
          htmlFor="pantheon-password"
          className="block text-sm text-muted mb-1.5"
        >
          Reading room password
        </label>
        <input
          id="pantheon-password"
          name="password"
          type="password"
          autoFocus
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full bg-elevated border border-rule px-3.5 py-2.5 text-ink focus:outline-none focus:border-brass"
          placeholder="Enter password"
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-brass">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={submitting}
        className="w-full bg-brass text-brass-fg font-medium py-2.5 px-4 hover:bg-brass-hover disabled:opacity-50 transition-colors"
      >
        {submitting ? 'Unlocking archive…' : 'Unlock archive'}
      </button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="min-h-screen bg-canvas text-ink flex items-center justify-center px-6">
      <div className="folio-card w-full max-w-md bg-surface border border-rule p-8">
        <div className="flex items-start justify-between gap-3 mb-2">
          <h1 className="font-serif text-3xl text-ink">Pantheon</h1>
          <ThemeToggle />
        </div>
        <p className="text-sm text-muted mb-6">
          Private reading room and archive. Enter your key to unlock the libraries.
        </p>
        <Suspense fallback={<div className="text-sm text-muted">Loading…</div>}>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
