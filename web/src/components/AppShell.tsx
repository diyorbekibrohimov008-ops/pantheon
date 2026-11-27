'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { renameConversation, type Conversation } from '@/lib/chat/orchestrate';
import { store } from '@/lib/chat/store';
import { PantheonLogo } from './PantheonLogo';
import { ThemeToggle } from './ThemeToggle';

const SIDEBAR_KEY = 'pantheon_sidebar_open_v1';

export function notifyChatsChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('pantheon-chats-changed'));
  }
}

interface AppShellProps {
  children: React.ReactNode;
  activeConvId?: string;
  backendQuery?: string;
  onActiveRenamed?: (updated: Conversation) => void;
}

export function AppShell({
  children,
  activeConvId,
  backendQuery = '',
  onActiveRenamed,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  const [open, setOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [chats, setChats] = useState<Conversation[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [pendingDelete, setPendingDelete] = useState<Conversation | null>(null);

  const refreshChats = useCallback(async () => {
    const list = await store.list();
    setChats(list);
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SIDEBAR_KEY);
      if (saved === '0') setOpen(false);
    } catch {
      // Ignore storage error
    }
    void refreshChats();
    void store.reconcileWithArchive().then((changed) => {
      if (changed) void refreshChats();
    });

    const onChanged = () => void refreshChats();
    window.addEventListener('pantheon-chats-changed', onChanged);
    return () => window.removeEventListener('pantheon-chats-changed', onChanged);
  }, [refreshChats, pathname]);

  useEffect(() => {
    if (!pendingDelete) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setPendingDelete(null);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingDelete]);

  function toggleSidebar() {
    setOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_KEY, next ? '1' : '0');
      } catch {
        // Ignore
      }
      if (!next) setSearchOpen(false);
      return next;
    });
  }

  function handleSearchToggle() {
    if (!open) {
      setOpen(true);
      try {
        window.localStorage.setItem(SIDEBAR_KEY, '1');
      } catch {
        // Ignore
      }
      setSearchOpen(true);
      return;
    }
    setSearchOpen((v) => {
      if (v) setSearchTerm('');
      return !v;
    });
  }

  async function handleCommitRename(conv: Conversation) {
    const trimmed = renameDraft.trim();
    setRenamingId(null);
    if (!trimmed) return;
    const updated = renameConversation(conv, trimmed);
    await store.put(updated);
    if (conv.id === activeConvId) {
      onActiveRenamed?.(updated);
    }
    await refreshChats();
    notifyChatsChanged();
  }

  async function handleConfirmDeleteChat() {
    if (!pendingDelete) return;
    const id = pendingDelete.id;
    setPendingDelete(null);
    await store.remove(id);
    await refreshChats();
    notifyChatsChanged();
    if (id === activeConvId || pathname === `/c/${id}`) {
      router.push(`/${backendQuery}`);
    }
  }

  const filteredChats = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter((c) => {
      if (c.title.toLowerCase().includes(q)) return true;
      if (c.fixedPersonaId?.toLowerCase().includes(q)) return true;
      if (c.participants?.some((pid) => pid.toLowerCase().includes(q))) return true;
      return c.turns.some((t) => t.content.toLowerCase().includes(q));
    });
  }, [chats, searchTerm]);

  const roomChats = useMemo(
    () => filteredChats.filter((c) => c.mode === 'room'),
    [filteredChats],
  );
  const soloChats = useMemo(
    () => filteredChats.filter((c) => c.mode !== 'room'),
    [filteredChats],
  );

  const isHome = pathname === '/';
  const isLibrary = pathname === '/library' || pathname === '/offline';
  const isSettings = pathname === '/settings';

  const navItemClass = (active: boolean) =>
    `flex items-center gap-3 rounded-full px-3 py-2 text-sm transition-colors ${
      active
        ? 'bg-elevated text-ink font-medium'
        : 'text-muted hover:text-ink hover:bg-elevated/70'
    }`;

  const railIconClass = (active: boolean) =>
    `w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
      active
        ? 'bg-elevated text-brass'
        : 'text-muted hover:text-ink hover:bg-elevated/70'
    }`;

  return (
    <div className="min-h-screen bg-canvas text-ink flex">
      {/* Mobile drawer backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Collapsible Left Sidebar (Expanded panel OR slim icon rail — click Pantheon logo to toggle) */}
      <aside
        data-testid="pantheon-sidebar"
        data-state={open ? 'expanded' : 'collapsed'}
        className={`fixed md:sticky top-0 left-0 z-40 h-screen shrink-0 bg-surface border-r border-rule/80 flex flex-col transition-[width,transform] duration-250 ease-out ${
          open ? 'w-[272px]' : 'w-[68px]'
        } ${mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}`}
      >
        {open ? (
          /* EXPANDED SIDEBAR — exact layout from user request & Gemini reference */
          <div className="flex flex-col h-full px-3 py-3.5 overflow-hidden">
            {/* Row 1: Pantheon Logo + Name (click to collapse) | Search chats + Light/Dark toggle */}
            <div className="flex items-center justify-between gap-1 px-1 mb-4">
              <button
                type="button"
                onClick={toggleSidebar}
                data-testid="sidebar-logo-toggle"
                title="Collapse sidebar"
                className="flex items-center gap-2.5 rounded-full pr-2 py-1 hover:bg-elevated/70 transition-colors focus:outline-none"
              >
                <PantheonLogo size={28} />
                <span className="font-serif text-lg font-medium text-ink tracking-tight">
                  Pantheon
                </span>
              </button>

              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={handleSearchToggle}
                  data-testid="search-chats-btn"
                  aria-label="Search chats"
                  title="Search chats"
                  className={`w-8 h-8 rounded-full inline-flex items-center justify-center transition-colors ${
                    searchOpen
                      ? 'bg-elevated text-brass'
                      : 'text-muted hover:text-ink hover:bg-elevated'
                  }`}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="11" cy="11" r="7" />
                    <path d="m20 20-3.5-3.5" />
                  </svg>
                </button>
                <ThemeToggle compact />
              </div>
            </div>

            {/* Inline Chat Search box (toggled by Search icon) */}
            {searchOpen && (
              <div className="px-1 mb-3">
                <input
                  type="search"
                  autoFocus
                  data-testid="search-chats-input"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search chats…"
                  className="w-full rounded-full bg-elevated border border-rule px-3.5 py-1.5 text-xs text-ink placeholder:text-muted/70 focus:outline-none focus:border-brass"
                />
              </div>
            )}

            {/* Primary Navigation: New chat -> Library -> Settings */}
            <nav className="space-y-1">
              <Link
                href={`/${backendQuery}`}
                onClick={() => {
                  setMobileOpen(false);
                  window.dispatchEvent(new CustomEvent('pantheon-new-chat'));
                }}
                data-testid="nav-new-chat"
                className={navItemClass(isHome)}
              >
                <svg
                  width="17"
                  height="17"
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
                <span>New chat</span>
              </Link>

              <Link
                href={`/library${backendQuery}`}
                onClick={() => setMobileOpen(false)}
                data-testid="nav-library"
                className={navItemClass(isLibrary)}
              >
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  <rect x="14" y="14" width="7" height="7" rx="1.5" />
                </svg>
                <span>Library</span>
              </Link>

              <Link
                href="/settings"
                onClick={() => setMobileOpen(false)}
                data-testid="nav-settings"
                className={navItemClass(isSettings)}
              >
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
                </svg>
                <span>Settings</span>
              </Link>
            </nav>

            {/* Equal 50/50 Split Chats Area directly below Settings: Discussion Rooms (top 50%) & Solo Chats (bottom 50%) */}
            <div
              data-testid="sidebar-chats-list"
              className="flex-1 min-h-0 mt-3 pt-3 border-t border-rule/70 flex flex-col overflow-hidden"
            >
              {(
                [
                  {
                    key: 'rooms',
                    label: 'Discussion Rooms',
                    testId: 'sidebar-rooms-list',
                    items: roomChats,
                    emptyText: searchTerm
                      ? 'No matching rooms.'
                      : 'Multi-thinker rooms appear here.',
                    isRoomList: true,
                  },
                  {
                    key: 'solo',
                    label: 'Solo Chats',
                    testId: 'sidebar-solo-list',
                    items: soloChats,
                    emptyText: searchTerm
                      ? 'No matching chats.'
                      : 'Your solo dialogues appear here.',
                    isRoomList: false,
                  },
                ] as const
              ).map((section, sectionIdx) => (
                <section
                  key={section.key}
                  className={`flex-1 basis-0 min-h-0 flex flex-col ${
                    sectionIdx === 0 ? 'pb-2' : 'pt-2.5 border-t border-rule/70'
                  }`}
                >
                  <div className="flex items-center justify-between px-3 mb-1.5 shrink-0">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-muted">
                      {section.label}
                    </span>
                    {section.items.length > 0 && (
                      <span className="text-[11px] text-muted/70 tabular-nums">
                        {section.items.length}
                      </span>
                    )}
                  </div>

                  <div
                    data-testid={section.testId}
                    className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-0.5 pr-0.5"
                  >
                    {section.items.length === 0 ? (
                      <p className="px-3 py-2 text-xs text-muted/75">{section.emptyText}</p>
                    ) : (
                      section.items.map((c) => {
                        const isActive = c.id === activeConvId || pathname === `/c/${c.id}`;
                        const isEditing = renamingId === c.id;
                        const seatCount = c.participants?.length ?? 0;
                        return (
                          <div
                            key={c.id}
                            data-testid={`chat-item-${c.id}`}
                            onClick={() => {
                              if (isEditing) return;
                              setMobileOpen(false);
                              router.push(`/c/${c.id}${backendQuery}`);
                            }}
                            className={`group h-8 shrink-0 flex items-center gap-1 rounded-full px-3 transition-colors ${
                              isEditing ? '' : 'cursor-pointer'
                            } ${
                              isActive
                                ? 'bg-elevated text-ink font-medium'
                                : 'text-muted hover:text-ink hover:bg-elevated/60'
                            }`}
                          >
                            {isEditing ? (
                              <input
                                type="text"
                                autoFocus
                                data-testid="rename-chat-input"
                                value={renameDraft}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onBlur={() => void handleCommitRename(c)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleCommitRename(c);
                                  } else if (e.key === 'Escape') {
                                    setRenamingId(null);
                                  }
                                }}
                                className="flex-1 min-w-0 bg-canvas border border-brass rounded px-2 py-0.5 text-xs text-ink focus:outline-none"
                              />
                            ) : (
                              <>
                                <Link
                                  href={`/c/${c.id}${backendQuery}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setMobileOpen(false);
                                  }}
                                  className="flex-1 min-w-0 h-full flex items-center gap-1.5 truncate text-[13px]"
                                  title={c.title}
                                >
                                  {section.isRoomList && (
                                    <svg
                                      width="13"
                                      height="13"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="1.8"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      className="text-brass shrink-0"
                                      aria-hidden="true"
                                    >
                                      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                                      <circle cx="9" cy="7" r="3" />
                                      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                                      <path d="M16 3.13a3 3 0 0 1 0 5.75" />
                                    </svg>
                                  )}
                                  <span className="truncate">{c.title}</span>
                                  {section.isRoomList && seatCount > 0 && (
                                    <span className="text-[10px] text-muted/80 tabular-nums shrink-0 group-hover:hidden">
                                      {seatCount}
                                    </span>
                                  )}
                                </Link>

                                <div
                                  className="flex items-center gap-0.5 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto transition-opacity shrink-0"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    data-testid={`rename-chat-btn-${c.id}`}
                                    aria-label={`Rename ${c.title}`}
                                    title="Rename chat"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      setRenamingId(c.id);
                                      setRenameDraft(c.title);
                                    }}
                                    className="p-1 rounded-full text-muted hover:text-brass hover:bg-canvas/70 transition-colors"
                                  >
                                    <svg
                                      width="12"
                                      height="12"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="1.9"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      aria-hidden="true"
                                    >
                                      <path d="M12 20h9" />
                                      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                                    </svg>
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`delete-chat-btn-${c.id}`}
                                    aria-label={`Delete ${c.title}`}
                                    title="Delete chat"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      setPendingDelete(c);
                                    }}
                                    className="p-1 rounded-full text-muted hover:text-red-500 hover:bg-canvas/70 transition-colors"
                                  >
                                    <svg
                                      width="12"
                                      height="12"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="1.9"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      aria-hidden="true"
                                    >
                                      <path d="M3 6h18" />
                                      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                                      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                                    </svg>
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>
              ))}
            </div>
          </div>
        ) : (
          /* COLLAPSED ICON RAIL (Screenshot 2) — click Pantheon logo to expand */
          <div className="flex flex-col items-center h-full py-3.5 gap-2">
            <button
              type="button"
              onClick={toggleSidebar}
              data-testid="sidebar-logo-toggle"
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-elevated transition-colors mb-2 focus:outline-none"
            >
              <PantheonLogo size={28} />
            </button>

            <Link
              href={`/${backendQuery}`}
              onClick={() => window.dispatchEvent(new CustomEvent('pantheon-new-chat'))}
              title="New chat"
              aria-label="New chat"
              data-testid="nav-new-chat"
              className={railIconClass(isHome)}
            >
              <svg
                width="18"
                height="18"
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
            </Link>

            <button
              type="button"
              onClick={handleSearchToggle}
              title="Search chats"
              aria-label="Search chats"
              data-testid="search-chats-btn"
              className={railIconClass(false)}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
            </button>

            <Link
              href={`/library${backendQuery}`}
              title="Library"
              aria-label="Library"
              data-testid="nav-library"
              className={railIconClass(isLibrary)}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </svg>
            </Link>

            <div className="mt-auto flex flex-col items-center gap-2">
              <ThemeToggle />
              <Link
                href="/settings"
                title="Settings"
                aria-label="Settings"
                data-testid="nav-settings"
                className={railIconClass(isSettings)}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
                </svg>
              </Link>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content Canvas */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Mobile-only compact top button to open sidebar */}
        <div className="md:hidden sticky top-0 z-20 header-glass backdrop-blur border-b border-rule px-4 py-2.5 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              setOpen(true);
              setMobileOpen(true);
            }}
            aria-label="Open Pantheon menu"
            className="flex items-center gap-2 text-ink"
          >
            <PantheonLogo size={24} />
            <span className="font-serif text-base">Pantheon</span>
          </button>
          <ThemeToggle compact testId="mobile-theme-toggle" />
        </div>

        {children}
      </div>

      {/* Delete confirmation dialog */}
      {pendingDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-chat-dialog-title"
          data-testid="delete-chat-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
          onClick={() => setPendingDelete(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-rule bg-elevated composer-elevated p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h2
                id="delete-chat-dialog-title"
                className="font-serif text-xl text-ink"
              >
                Delete this chat?
              </h2>
              <p className="text-sm text-ink/90 break-words">
                “{pendingDelete.title}”
              </p>
              <p className="text-xs text-muted leading-relaxed pt-1">
                This removes the chat from your Pantheon sidebar. A permanent copy stays safely stored in your local Pantheon Archive on disk (restorable anytime in Settings).
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                data-testid="cancel-delete-chat-btn"
                onClick={() => setPendingDelete(null)}
                className="rounded-full px-4 py-2 text-xs font-medium border border-rule text-muted hover:text-ink hover:bg-surface transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-delete-chat-btn"
                onClick={() => void handleConfirmDeleteChat()}
                className="rounded-full px-4 py-2 text-xs font-medium bg-red-600 text-white hover:bg-red-700 transition-colors"
              >
                Delete chat
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
