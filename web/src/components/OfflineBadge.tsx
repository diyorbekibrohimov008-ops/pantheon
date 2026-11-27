'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { deviceStatus, loadIndex } from '@/lib/library/loader';
import { autoSyncDownloaded, registerServiceWorker } from '@/lib/offline/manager';

export function OfflineBadge() {
  const [online, setOnline] = useState(true);
  const [onDevice, setOnDevice] = useState(0);
  const [total, setTotal] = useState<number | null>(null);

  useEffect(() => {
    registerServiceWorker();
    setOnline(navigator.onLine);

    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    void (async () => {
      const dev = await deviceStatus();
      setOnDevice(Object.keys(dev).length);
      const sync = await autoSyncDownloaded();
      if (sync.index) {
        setTotal(Object.keys(sync.index.personas).length);
      } else {
        try {
          const idx = await loadIndex();
          setTotal(Object.keys(idx.personas).length);
        } catch {
          // offline
        }
      }
      const updatedDev = await deviceStatus();
      setOnDevice(Object.keys(updatedDev).length);
    })();

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return (
    <Link
      href="/offline"
      className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs border border-rule bg-surface text-muted hover:text-ink hover:border-brass/70 transition-colors"
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          online ? 'bg-emerald-500' : 'bg-brass'
        }`}
      />
      <span>
        {online ? 'Online' : 'Offline'} — {onDevice}
        {total !== null ? ` / ${total}` : ''} libraries local
      </span>
    </Link>
  );
}
