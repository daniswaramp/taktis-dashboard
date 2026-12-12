'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getBrowserClient } from '@/lib/supabase-browser';
import { getAncestorIds } from '@/lib/page-tree';
import { buildMemberPresenceList, type PresencePayload } from '@/lib/presence';
import { TaktisLogo } from './ui/TaktisLogo';
import { useToast } from './ui/Toast';
import type {
  ActivityLogEntry,
  BacklinkItem,
  Block,
  FileRecord,
  Page,
  PageComment,
  ReminderContent,
  WorkspaceTask,
} from '@/lib/types';
import { NotionImportModal } from './NotionImportModal';
import { PageEditor } from './PageEditor';
import { isIconImageUrl } from './PageIconPicker';
import { TrashBanner } from './TrashBanner';
import { CommentsDrawer } from './shell/CommentsDrawer';
import { HomeView } from './shell/HomeView';
import {
  getMentionTargetEmail,
  InboxPanel,
  isMentionActivity,
  type ReminderItem,
} from './shell/InboxPanel';
import { SearchDialog } from './shell/SearchDialog';
import { SettingsModal } from './shell/SettingsModal';
import { ShortcutsModal } from './shell/ShortcutsModal';
import { Sidebar } from './shell/Sidebar';
import { TasksView } from './shell/TasksView';
import { TopBar } from './shell/TopBar';
import { useExpandedKeys, useRecentPages, useSidebarLayout } from './shell/hooks';

const LAST_PAGE_KEY = 'sb:recent-pages';

/** Page id from `?page=<id>`, used for deep links and the Copy link action. */
function readPageParam(): string | null {
  try {
    return new URLSearchParams(window.location.search).get('page');
  } catch {
    return null;
  }
}

/** Most recently visited page id from the previous session. */
function readLastVisited(): string | null {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(LAST_PAGE_KEY) ?? '[]');
    return Array.isArray(parsed) && typeof parsed[0] === 'string' ? parsed[0] : null;
  } catch {
    return null;
  }
}

export function UnauthorizedScreen({ email }: { email?: string | null }) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      const supabase = getBrowserClient();
      await supabase.auth.signOut();
    } finally {
      router.push('/login');
      router.refresh();
    }
  };

  return (
    <main className="n-surface flex min-h-screen items-center justify-center p-6">
      <div className="n-border n-surface w-full max-w-md rounded-xl border p-8 shadow-sm">
        <TaktisLogo height={28} />
        <h1 className="mt-3 text-xl font-semibold">Access denied</h1>
        <p className="n-muted mt-2 text-sm">
          Access denied: email{email ? ` (${email})` : ''} is not in the workspace allowlist.
        </p>
        <button
          type="button"
          disabled={signingOut}
          onClick={() => void handleSignOut()}
          className="btn-press mt-6 w-full rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:bg-accent-hover disabled:opacity-50"
        >
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
    </main>
  );
}

export function WorkspaceShell({ userEmail }: { userEmail: string }) {
  const router = useRouter();

  const [pages, setPages] = useState<Page[]>([]);
  /** null means the Home view. */
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [activePage, setActivePage] = useState<Page | null>(null);
  const [activeBlocks, setActiveBlocks] = useState<Block[]>([]);
  const [activePageFiles, setActivePageFiles] = useState<FileRecord[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingPage, setLoadingPage] = useState(false);

  const layout = useSidebarLayout();
  const { expanded, toggle: toggleExpanded, expand: expandKeys } = useExpandedKeys();
  const { recentIds, remember, forget } = useRecentPages();

  const [searchOpen, setSearchOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [activeView, setActiveView] = useState<'home' | 'tasks' | 'page'>('home');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [notionImportOpen, setNotionImportOpen] = useState(false);

  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [showCompletedReminders, setShowCompletedReminders] = useState(false);
  const [allFiles, setAllFiles] = useState<FileRecord[]>([]);
  const [activityLog, setActivityLog] = useState<ActivityLogEntry[]>([]);
  const [tasks, setTasks] = useState<WorkspaceTask[]>([]);
  const [members, setMembers] = useState<string[]>([userEmail]);
  const [presenceState, setPresenceState] = useState<Record<string, Record<string, unknown>[]>>({});
  const [presenceConnected, setPresenceConnected] = useState(false);
  const [comments, setComments] = useState<PageComment[]>([]);
  const [backlinks, setBacklinks] = useState<BacklinkItem[]>([]);

  const [shellError, setShellError] = useState<string | null>(null);
  const reportError = useCallback((message: string) => setShellError(message), []);
  const { toast } = useToast();
  const [trashBusy, setTrashBusy] = useState(false);

  const activePageIdRef = useRef<string | null>(null);
  activePageIdRef.current = activePageId;
  const dirtyBlockIdsRef = useRef<Set<string>>(new Set());
  const activeEditingBlockIdRef = useRef<string | null>(null);
  const dirtyPageMetaRef = useRef(false);
  const presenceChannelRef = useRef<ReturnType<ReturnType<typeof getBrowserClient>['channel']> | null>(null);
  const onlineAtRef = useRef<string>(new Date().toISOString());
  const currentPresencePayloadRef = useRef<PresencePayload>({
    email: userEmail,
    activeView: 'home',
    pageId: null,
    pageTitle: null,
    onlineAt: onlineAtRef.current,
  });
  currentPresencePayloadRef.current = {
    email: userEmail,
    activeView,
    pageId: activeView === 'page' ? activePageId : null,
    pageTitle: activeView === 'page' ? (activePage?.title || 'Untitled') : null,
    onlineAt: onlineAtRef.current,
  };

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = activePage?.title ? `${activePage.title} · Taktis` : 'Taktis Second Brain';
    let links = Array.from(document.querySelectorAll<HTMLLinkElement>("link[rel~='icon']"));
    if (links.length === 0) {
      const created = document.createElement('link');
      created.rel = 'icon';
      created.href = '/taktis-mark.svg';
      document.head.appendChild(created);
      links = [created];
    }
    const icon = activePage?.icon?.trim();
    let customHref: string | null = null;
    if (icon && isIconImageUrl(icon)) {
      customHref = icon;
    } else if (icon) {
      const safeEmoji = icon.replace(/[<>&"']/g, '');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><text y="50%" x="50%" dominant-baseline="central" text-anchor="middle" font-size="48">${safeEmoji}</text></svg>`;
      customHref = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    }
    // The layout ships light/dark mark icons (media-scoped); remember each default
    // so clearing a page icon restores it.
    for (const link of links) {
      if (!link.dataset.defaultHref) link.dataset.defaultHref = link.getAttribute('href') ?? '/taktis-mark.svg';
      link.href = customHref ?? link.dataset.defaultHref;
    }
  }, [activePage?.id, activePage?.title, activePage?.icon]);

  // Keep `?page=<id>` in the address bar so a copied link opens the same page.
  useEffect(() => {
    if (loadingInitial) return;
    const url = new URL(window.location.href);
    if (activePageId) url.searchParams.set('page', activePageId);
    else url.searchParams.delete('page');
    const next = `${url.pathname}${url.search}${url.hash}`;
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', next);
    }
  }, [activePageId, loadingInitial]);

  const templates = useMemo(
    () => pages.filter((p) => p.is_template && !p.archived).sort((a, b) => a.position - b.position),
    [pages]
  );
  const pagesById = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages]);
  const incompleteReminderCount = useMemo(
    () => reminders.filter((r) => !r.content.completed).length,
    [reminders]
  );
  const myMentionsCount = useMemo(() => {
    const norm = userEmail.trim().toLowerCase();
    return activityLog.filter(
      (entry) =>
        isMentionActivity(entry) &&
        (!norm || getMentionTargetEmail(entry) === norm)
    ).length;
  }, [activityLog, userEmail]);
  const inboxBadgeCount = incompleteReminderCount + myMentionsCount;

  const loadPages = useCallback(async (): Promise<Page[]> => {
    const res = await fetch('/api/v1/pages');
    if (res.status === 401) {
      router.push('/login');
      return [];
    }
    if (!res.ok) {
      throw new Error('Failed to load pages');
    }
    const data = (await res.json()) as { pages: Page[] };
    setPages(data.pages);
    return data.pages;
  }, [router]);

  const loadReminders = useCallback(
    async (includeCompleted = showCompletedReminders) => {
      const query = includeCompleted ? '' : '?completed=false';
      const res = await fetch(`/api/v1/reminders${query}`);
      if (!res.ok) return;
      const data = (await res.json()) as { reminders: ReminderItem[] };
      setReminders(data.reminders);
    },
    [showCompletedReminders]
  );

  const loadTasks = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/tasks');
      if (!res.ok) return;
      const data = (await res.json()) as { tasks: WorkspaceTask[] };
      setTasks(data.tasks ?? []);
    } catch {
      // Non-fatal while schema migrates.
    }
  }, []);

  const loadMembers = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/members');
      if (!res.ok) return;
      const data = (await res.json()) as { members: string[] };
      if (Array.isArray(data.members) && data.members.length > 0) {
        setMembers(data.members);
      }
    } catch {
      // Non-fatal fallback to current user.
    }
  }, []);

  const loadComments = useCallback(async (pageId: string) => {
    try {
      const res = await fetch(`/api/v1/pages/${pageId}/comments`);
      if (!res.ok) return;
      const data = (await res.json()) as { comments: PageComment[] };
      if (activePageIdRef.current === pageId) {
        setComments(data.comments ?? []);
      }
    } catch {
      // Non-fatal.
    }
  }, []);

  const loadBacklinks = useCallback(async (pageId: string) => {
    try {
      const res = await fetch(`/api/v1/pages/${pageId}/backlinks`);
      if (!res.ok) return;
      const data = (await res.json()) as { backlinks: BacklinkItem[] };
      if (activePageIdRef.current === pageId) {
        setBacklinks(data.backlinks ?? []);
      }
    } catch {
      // Non-fatal.
    }
  }, []);

  const loadAllFiles = useCallback(async () => {
    const res = await fetch('/api/v1/files');
    if (!res.ok) return;
    const data = (await res.json()) as { files: FileRecord[] };
    setAllFiles(data.files);
  }, []);

  const loadActivity = useCallback(async () => {
    const res = await fetch('/api/v1/activity?limit=50');
    if (!res.ok) return;
    const data = (await res.json()) as { entries?: ActivityLogEntry[] };
    setActivityLog(data.entries ?? []);
  }, []);

  /** Loads the open page. Resolves true when it exists, including when it is in Trash. */
  const loadPageDetail = useCallback(async (pageId: string, silent = false): Promise<boolean> => {
    if (!silent) setLoadingPage(true);
    try {
      // include_trashed: a page the other user just trashed must show the in-Trash banner, not vanish.
      const res = await fetch(`/api/v1/pages/${pageId}?include_trashed=true`);
      if (res.status === 404) {
        if (activePageIdRef.current === pageId) {
          setActivePage(null);
          setActiveBlocks([]);
          setActivePageFiles([]);
        }
        return false;
      }
      if (!res.ok) {
        throw new Error('Failed to load page');
      }
      const data = (await res.json()) as {
        page: Page;
        blocks: Block[];
        files: FileRecord[];
      };

      if (activePageIdRef.current !== pageId) return true;

      setActivePage((prev) => {
        // A pending local title/icon edit wins, except when the page was just moved to Trash.
        if (prev && prev.id === data.page.id && dirtyPageMetaRef.current && !data.page.archived) {
          return prev;
        }
        return data.page;
      });

      setActiveBlocks((prevBlocks) => {
        const localById = new Map(prevBlocks.map((b) => [b.id, b]));
        return data.blocks.map((srvBlock) => {
          const isProtected =
            dirtyBlockIdsRef.current.has(srvBlock.id) ||
            activeEditingBlockIdRef.current === srvBlock.id;
          if (isProtected) {
            const local = localById.get(srvBlock.id);
            if (local) {
              return { ...srvBlock, type: local.type, content: local.content };
            }
          }
          return srvBlock;
        });
      });

      setActivePageFiles(data.files);
      void Promise.all([loadComments(pageId), loadBacklinks(pageId)]);
      return true;
    } catch (err) {
      if (!silent) {
        setShellError(err instanceof Error ? err.message : 'Failed to load page');
      }
      return true;
    } finally {
      if (!silent) setLoadingPage(false);
    }
  }, [loadComments, loadBacklinks]);

  /** Shows the Home dashboard (no page open). */
  const goHome = useCallback(() => {
    setActiveView('home');
    setActivePageId(null);
    setActivePage(null);
    setActiveBlocks([]);
    setActivePageFiles([]);
    setComments([]);
    setBacklinks([]);
    setCommentsOpen(false);
    setInboxOpen(false);
    layout.setMobileOpen(false);
    dirtyBlockIdsRef.current.clear();
    activeEditingBlockIdRef.current = null;
    dirtyPageMetaRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.setMobileOpen]);

  /** Shows the global Kanban & Calendar Tasks view (independent of any page). */
  const openTasks = useCallback(() => {
    setActiveView('tasks');
    setActivePageId(null);
    setActivePage(null);
    setActiveBlocks([]);
    setActivePageFiles([]);
    setComments([]);
    setBacklinks([]);
    setCommentsOpen(false);
    setInboxOpen(false);
    layout.setMobileOpen(false);
    void loadTasks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.setMobileOpen, loadTasks]);

  const selectPage = useCallback(
    (pageId: string) => {
      setActiveView('page');
      setActivePageId(pageId);
      setInboxOpen(false);
      setSearchOpen(false);
      setCommentsOpen(false);
      layout.setMobileOpen(false);
      remember(pageId);
      dirtyBlockIdsRef.current.clear();
      activeEditingBlockIdRef.current = null;
      dirtyPageMetaRef.current = false;
      void loadPageDetail(pageId);
    },
    [loadPageDetail, remember, layout.setMobileOpen]
  );

  /** The open page vanished (purged or deleted elsewhere): drop it from the recent list and show Home. */
  const leavePage = useCallback(
    (pageId: string) => {
      forget(pageId);
      goHome();
    },
    [forget, goHome]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [loadedPages] = await Promise.all([
          loadPages(),
          loadReminders(false),
          loadAllFiles(),
          loadTasks(),
          loadMembers(),
          loadActivity(),
        ]);
        if (!active) return;

        // Deep link first, then the page visited last time; otherwise Home.
        const linked = readPageParam();
        const last = readLastVisited();
        const candidate =
          linked ?? (last && loadedPages.some((p) => p.id === last && !p.archived) ? last : null);
        if (candidate) {
          setActiveView('page');
          setActivePageId(candidate);
          activePageIdRef.current = candidate;
          remember(candidate);
          const found = await loadPageDetail(candidate);
          if (!found && active) leavePage(candidate);
        }
      } catch (err) {
        if (active) {
          setShellError(err instanceof Error ? err.message : 'Failed to initialize workspace');
        }
      } finally {
        if (active) setLoadingInitial(false);
      }
    })();

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadPages, loadReminders, loadAllFiles, loadPageDetail]);

  // Reveal the open page in the tree: expand every ancestor (unlimited depth).
  useEffect(() => {
    if (!activePageId || pages.length === 0) return;
    expandKeys(getAncestorIds(pages, activePageId));
  }, [activePageId, pages, expandKeys]);

  useEffect(() => {
    let supabase;
    try {
      supabase = getBrowserClient();
    } catch {
      return;
    }

    let pagesTimer: ReturnType<typeof setTimeout> | null = null;
    let activePageTimer: ReturnType<typeof setTimeout> | null = null;
    let filesTimer: ReturnType<typeof setTimeout> | null = null;
    let remindersTimer: ReturnType<typeof setTimeout> | null = null;

    const schedulePagesReload = () => {
      if (pagesTimer) clearTimeout(pagesTimer);
      pagesTimer = setTimeout(() => {
        void loadPages().then((freshPages) => {
          const currentId = activePageIdRef.current;
          if (currentId && !freshPages.some((p) => p.id === currentId)) {
            // The open page is no longer in the sidebar list: it is either in Trash (keep it
            // open read-only with the banner) or truly gone (fall back to Home).
            void loadPageDetail(currentId, true).then((found) => {
              if (found || activePageIdRef.current !== currentId) return;
              leavePage(currentId);
            });
          }
        });
      }, 250);
    };

    const scheduleActivePageReload = () => {
      const currentId = activePageIdRef.current;
      if (!currentId) return;
      if (activePageTimer) clearTimeout(activePageTimer);
      activePageTimer = setTimeout(() => {
        if (activePageIdRef.current === currentId) {
          void loadPageDetail(currentId, true);
        }
      }, 250);
    };

    const scheduleFilesReload = () => {
      if (filesTimer) clearTimeout(filesTimer);
      filesTimer = setTimeout(() => {
        void loadAllFiles();
        if (activePageIdRef.current) {
          scheduleActivePageReload();
        }
      }, 250);
    };

    const scheduleRemindersReload = () => {
      if (remindersTimer) clearTimeout(remindersTimer);
      remindersTimer = setTimeout(() => {
        void loadReminders();
      }, 250);
    };

    const channel = supabase
      .channel('workspace-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pages' }, (payload) => {
        schedulePagesReload();
        scheduleRemindersReload();
        const currentId = activePageIdRef.current;
        const newRow = payload.new as { id?: string } | null;
        const oldRow = payload.old as { id?: string } | null;
        if (currentId && (newRow?.id === currentId || oldRow?.id === currentId)) {
          scheduleActivePageReload();
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'blocks' }, (payload) => {
        const newRow = payload.new as { page_id?: string; type?: string } | null;
        if (payload.eventType === 'DELETE' || newRow?.type === 'reminder') {
          scheduleRemindersReload();
        }
        const currentId = activePageIdRef.current;
        if (!currentId) return;
        if (payload.eventType === 'DELETE') {
          scheduleActivePageReload();
          return;
        }
        if (!newRow?.page_id || newRow.page_id === currentId) {
          scheduleActivePageReload();
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'database_views' }, () => {
        scheduleActivePageReload();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'files' }, () => {
        scheduleFilesReload();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'activity_log' }, () => {
        void loadActivity();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'page_comments' }, (payload) => {
        const currentId = activePageIdRef.current;
        const rowPageId =
          (payload.new as { page_id?: string } | null)?.page_id ??
          (payload.old as { page_id?: string } | null)?.page_id;
        if (currentId && (!rowPageId || rowPageId === currentId)) {
          void loadComments(currentId);
        }
      })
      .subscribe();

    return () => {
      if (pagesTimer) clearTimeout(pagesTimer);
      if (activePageTimer) clearTimeout(activePageTimer);
      if (filesTimer) clearTimeout(filesTimer);
      if (remindersTimer) clearTimeout(remindersTimer);
      void supabase.removeChannel(channel);
    };
  }, [loadPages, loadPageDetail, loadAllFiles, loadReminders, loadActivity, loadComments, leavePage]);

  // Workspace-wide Supabase Realtime Presence (online/offline status + active page/view).
  useEffect(() => {
    if (!userEmail) return;
    let supabase;
    try {
      supabase = getBrowserClient();
    } catch {
      return;
    }

    onlineAtRef.current = new Date().toISOString();
    const channel = supabase.channel('workspace-presence', {
      config: { presence: { key: userEmail.toLowerCase() } },
    });
    presenceChannelRef.current = channel;

    const syncPresence = () => {
      const state = channel.presenceState<Record<string, unknown>>();
      setPresenceState(state as Record<string, Record<string, unknown>[]>);
    };

    channel
      .on('presence', { event: 'sync' }, syncPresence)
      .on('presence', { event: 'join' }, syncPresence)
      .on('presence', { event: 'leave' }, syncPresence)
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setPresenceConnected(true);
          void channel.track({
            ...currentPresencePayloadRef.current,
            onlineAt: onlineAtRef.current,
          });
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setPresenceConnected(false);
        }
      });

    return () => {
      presenceChannelRef.current = null;
      setPresenceConnected(false);
      void channel.untrack();
      void supabase.removeChannel(channel);
    };
  }, [userEmail]);

  const activePageTitle = activePage?.title ?? null;
  useEffect(() => {
    const channel = presenceChannelRef.current;
    if (!presenceConnected || !channel) return;
    void channel.track({
      email: userEmail,
      activeView,
      pageId: activeView === 'page' ? activePageId : null,
      pageTitle: activeView === 'page' ? (activePageTitle || 'Untitled') : null,
      onlineAt: onlineAtRef.current,
    });
  }, [activeView, activePageId, activePageTitle, presenceConnected, userEmail]);

  const memberPresence = useMemo(
    () => buildMemberPresenceList(members, presenceState, userEmail, presenceConnected),
    [members, presenceState, userEmail, presenceConnected],
  );

  const openSearch = useCallback(() => {
    void loadAllFiles();
    setSearchOpen(true);
  }, [loadAllFiles]);

  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  // Global shortcuts: Cmd/Ctrl+K or P search, Cmd/Ctrl+\ sidebar, Cmd/Ctrl+, settings, Cmd/Ctrl+/ or ? shortcuts, Cmd/Ctrl+L copy link, Cmd/Ctrl+D duplicate.
  const { toggleCollapsed } = layout;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
        const key = e.key.toLowerCase();
        if (key === 'k' || key === 'p') {
          e.preventDefault();
          setSearchOpen((prev) => {
            if (!prev) void loadAllFiles();
            return !prev;
          });
        } else if (e.key === '\\') {
          e.preventDefault();
          toggleCollapsed();
        } else if (e.key === ',') {
          e.preventDefault();
          setSettingsOpen(true);
        } else if (e.key === '/') {
          e.preventDefault();
          setShortcutsOpen((prev) => !prev);
        } else if (key === 'l' && activePageIdRef.current) {
          e.preventDefault();
          const url = new URL(window.location.href);
          url.search = '';
          url.hash = '';
          url.searchParams.set('page', activePageIdRef.current);
          void navigator.clipboard?.writeText(url.toString());
          toast({ message: 'Link copied' });
        } else if (key === 'd' && activePageIdRef.current) {
          e.preventDefault();
          const pid = activePageIdRef.current;
          void fetch(`/api/v1/pages/${pid}/duplicate`, { method: 'POST' })
            .then((res) => (res.ok ? res.json() : null))
            .then((data: { page?: Page } | null) => {
              if (data?.page) {
                void loadPages();
                toast({ message: 'Page duplicated' });
              }
            });
        }
        return;
      }

      if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
          return;
        }
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleCollapsed, loadAllFiles, loadPages, toast]);

  const handleSignOut = async () => {
    const supabase = getBrowserClient();
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  };

  const handleCreatePage = async (opts: { parentId?: string | null; isTemplate?: boolean } = {}) => {
    const parentId = opts.parentId ?? null;
    let maxPos = -1;
    for (const p of pages) {
      if ((p.parent_id ?? null) === parentId && p.position > maxPos) {
        maxPos = p.position;
      }
    }
    try {
      const res = await fetch('/api/v1/pages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: opts.isTemplate ? 'Untitled Template' : 'Untitled',
          parent_id: parentId,
          is_template: Boolean(opts.isTemplate),
          position: maxPos + 1,
        }),
      });
      if (!res.ok) {
        throw new Error('Failed to create page');
      }
      const data = (await res.json()) as { page: Page };
      setPages((prev) => [...prev, data.page]);
      if (opts.parentId) {
        expandKeys([opts.parentId]);
      }
      selectPage(data.page.id);
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to create page');
    }
  };

  /** Restores pages moved to Trash (the toast's Undo). Re-opens the page the user was on. */
  const undoTrash = async (ids: string[], reopenId: string | null = null) => {
    try {
      const results = await Promise.all(
        ids.map((id) => fetch(`/api/v1/trash/${id}/restore`, { method: 'POST' }))
      );
      // 409 means it was already restored (for example by the other user): nothing to undo.
      if (results.some((r) => !r.ok && r.status !== 409 && r.status !== 404)) {
        throw new Error('Failed to restore from Trash');
      }
      await Promise.all([loadPages(), loadReminders()]);
      if (reopenId) selectPage(reopenId);
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to restore from Trash');
    }
  };

  /** The id of the open page when it is one of `ids` or lives under one of them. */
  const openPageInside = (ids: string[]): string | null => {
    const parentById = new Map(pages.map((p) => [p.id, p.parent_id]));
    let cursor: string | null = activePageIdRef.current;
    const guard = new Set<string>();
    while (cursor && !guard.has(cursor)) {
      if (ids.includes(cursor)) return activePageIdRef.current;
      guard.add(cursor);
      cursor = parentById.get(cursor) ?? null;
    }
    return null;
  };

  /** After trashing, leave the open page when it is gone from the live list. */
  const leaveIfMissing = (freshPages: Page[]) => {
    const currentId = activePageIdRef.current;
    if (currentId && !freshPages.some((p) => p.id === currentId && !p.archived)) {
      goHome();
    }
  };

  const handleBulkTrash = async (selectedIds: string[]) => {
    try {
      const selected = new Set(selectedIds);
      const parentById = new Map(pages.map((p) => [p.id, p.parent_id]));
      const targets = selectedIds.filter((id) => {
        const pid = parentById.get(id);
        return !pid || !selected.has(pid);
      });

      const reopenId = openPageInside(targets);
      const trashedIds: string[] = [];
      for (const id of targets) {
        const res = await fetch(`/api/v1/pages/${id}`, { method: 'DELETE' });
        if (res.ok) {
          trashedIds.push(id);
        } else if (res.status !== 404 && res.status !== 409) {
          throw new Error('Failed to move selected page to Trash');
        }
      }
      if (trashedIds.length > 0) {
        toast({
          message:
            trashedIds.length === 1 ? 'Moved to Trash' : `${trashedIds.length} pages moved to Trash`,
          actionLabel: 'Undo',
          onAction: () => undoTrash(trashedIds, reopenId),
        });
      }

      const freshPages = await loadPages();
      await loadReminders();
      leaveIfMissing(freshPages);
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to move selected pages to Trash');
    }
  };

  const handleDeletePage = async (pageId: string) => {
    try {
      const reopenId = openPageInside([pageId]);
      const res = await fetch(`/api/v1/pages/${pageId}`, { method: 'DELETE' });
      if (!res.ok) {
        throw new Error('Failed to move page to Trash');
      }
      toast({
        message: 'Moved to Trash',
        actionLabel: 'Undo',
        onAction: () => undoTrash([pageId], reopenId),
      });
      const freshPages = await loadPages();
      await loadReminders();
      if (activePageIdRef.current === pageId) {
        leaveIfMissing(freshPages);
      }
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to move page to Trash');
    }
  };

  /** Restores the open (trashed) page from the banner. */
  const handleRestoreOpenPage = async () => {
    const pageId = activePageIdRef.current;
    if (!pageId || trashBusy) return;
    setTrashBusy(true);
    try {
      const res = await fetch(`/api/v1/trash/${pageId}/restore`, { method: 'POST' });
      if (!res.ok && res.status !== 409) throw new Error('Failed to restore page');
      await Promise.all([loadPages(), loadReminders()]);
      await loadPageDetail(pageId, true);
      toast({ message: 'Page restored' });
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to restore page');
    } finally {
      setTrashBusy(false);
    }
  };

  /** Permanently deletes the open (trashed) page from the banner, then shows Home. */
  const handlePurgeOpenPage = async () => {
    const pageId = activePageIdRef.current;
    if (!pageId || trashBusy) return;
    setTrashBusy(true);
    try {
      const res = await fetch(`/api/v1/trash/${pageId}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) throw new Error('Failed to delete page');
      await loadPages();
      leavePage(pageId);
      toast({ message: 'Deleted permanently' });
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to delete page');
    } finally {
      setTrashBusy(false);
    }
  };

  const handleUseTemplate = async (templateId: string) => {
    try {
      const res = await fetch(`/api/v1/templates/${templateId}/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        throw new Error('Failed to create page from template');
      }
      const data = (await res.json()) as { page: Page };
      await loadPages();
      selectPage(data.page.id);
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to apply template');
    }
  };

  const handleToggleReminder = async (item: ReminderItem) => {
    const nextContent: ReminderContent = {
      ...item.content,
      completed: !item.content.completed,
    };

    setReminders((prev) =>
      showCompletedReminders
        ? prev.map((r) => (r.block_id === item.block_id ? { ...r, content: nextContent } : r))
        : prev.filter((r) => r.block_id !== item.block_id)
    );
    setActiveBlocks((prev) =>
      prev.map((b) =>
        b.id === item.block_id
          ? { ...b, content: nextContent as unknown as Record<string, unknown> }
          : b
      )
    );

    try {
      const res = await fetch(`/api/v1/blocks/${item.block_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: nextContent }),
      });
      if (!res.ok) {
        throw new Error('Failed to update reminder');
      }
      await loadReminders();
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to update reminder');
      await loadReminders();
    }
  };

  const handleDeleteReminder = async (item: ReminderItem) => {
    setReminders((prev) => prev.filter((r) => r.block_id !== item.block_id));
    setActiveBlocks((prev) => prev.filter((b) => b.id !== item.block_id));
    try {
      const res = await fetch(`/api/v1/blocks/${item.block_id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete reminder');
      toast({ message: 'Removed from Inbox' });
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to delete reminder');
      await loadReminders();
    }
  };

  const handleClearDoneReminders = async () => {
    const done = reminders.filter((r) => r.content.completed);
    if (done.length === 0) return;
    const doneIds = new Set(done.map((d) => d.block_id));
    setReminders((prev) => prev.filter((r) => !doneIds.has(r.block_id)));
    setActiveBlocks((prev) => prev.filter((b) => !doneIds.has(b.id)));
    try {
      await Promise.all(
        done.map((d) => fetch(`/api/v1/blocks/${d.block_id}`, { method: 'DELETE' }))
      );
      toast({ message: 'Cleared completed reminders' });
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to clear completed reminders');
      await loadReminders();
    }
  };

  const handleDeleteActivity = async (id: string) => {
    setActivityLog((prev) => prev.filter((entry) => entry.id !== id));
    try {
      const res = await fetch(`/api/v1/activity/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete Inbox item');
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to delete Inbox item');
      await loadActivity();
    }
  };

  const handleClearActivityIds = async (ids: string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    setActivityLog((prev) => prev.filter((entry) => !idSet.has(entry.id)));
    try {
      const res = await fetch('/api/v1/activity', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) throw new Error('Failed to clear Inbox items');
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to clear Inbox items');
      await loadActivity();
    }
  };

  /** Applies a change to one page in the list and, when open, in the editor. */
  const patchLocalPage = (pageId: string, change: Partial<Page>) => {
    setPages((prev) => prev.map((p) => (p.id === pageId ? { ...p, ...change } : p)));
    setActivePage((prev) => (prev && prev.id === pageId ? { ...prev, ...change } : prev));
  };

  const handleToggleFavorite = async (pageId: string, favorite: boolean) => {
    const before = pagesById.get(pageId);
    const previous = {
      favorited_at: before?.favorited_at ?? null,
      favorited_by: before?.favorited_by ?? null,
    };
    patchLocalPage(pageId, {
      favorited_at: favorite ? new Date().toISOString() : null,
      favorited_by: favorite ? userEmail : null,
    });
    try {
      const res = await fetch(`/api/v1/pages/${pageId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_favorite: favorite }),
      });
      if (!res.ok) {
        throw new Error(favorite ? 'Failed to add to favorites' : 'Failed to remove from favorites');
      }
      const data = (await res.json()) as { page?: Page };
      if (data.page) {
        patchLocalPage(pageId, {
          favorited_at: data.page.favorited_at ?? null,
          favorited_by: data.page.favorited_by ?? null,
        });
      }
    } catch (err) {
      patchLocalPage(pageId, previous);
      setShellError(err instanceof Error ? err.message : 'Failed to update favorites');
    }
  };

  const handleRenamePage = async (pageId: string, title: string) => {
    const next = title.trim() || 'Untitled';
    const before = pagesById.get(pageId);
    if (!before || before.title === next) return;
    patchLocalPage(pageId, { title: next });
    try {
      const res = await fetch(`/api/v1/pages/${pageId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: next }),
      });
      if (!res.ok) throw new Error('Failed to rename page');
      const data = (await res.json()) as { page?: Page };
      if (data.page) patchLocalPage(pageId, { title: data.page.title, updated_at: data.page.updated_at });
    } catch (err) {
      patchLocalPage(pageId, { title: before.title });
      setShellError(err instanceof Error ? err.message : 'Failed to rename page');
    }
  };

  const handleCopyLink = async (pageId: string) => {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('page', pageId);
    try {
      await navigator.clipboard.writeText(url.toString());
      toast({ message: 'Link copied' });
    } catch {
      setShellError('Could not copy the link. Copy it from the address bar instead.');
    }
  };

  const toggleInbox = () => {
    setInboxOpen((prev) => !prev);
  };

  const handleCreateTask = async (input: Partial<WorkspaceTask> & { title: string }) => {
    const res = await fetch('/api/v1/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Failed to create task');
    }
    const data = (await res.json()) as { task: WorkspaceTask };
    setTasks((prev) => [...prev, data.task]);
    return data.task;
  };

  const handleUpdateTask = async (taskId: string, patch: Partial<WorkspaceTask>) => {
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...patch } : t)));
    const res = await fetch(`/api/v1/tasks/${taskId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      await loadTasks();
      const err = await res.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Failed to update task');
    }
    const data = (await res.json()) as { task: WorkspaceTask };
    setTasks((prev) => prev.map((t) => (t.id === taskId ? data.task : t)));
    return data.task;
  };

  const handleDeleteTask = async (taskId: string) => {
    const res = await fetch(`/api/v1/tasks/${taskId}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Failed to delete task');
    }
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
  };

  const handleCreateComment = async (body: string) => {
    if (!activePageId) return;
    const res = await fetch(`/api/v1/pages/${activePageId}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body }),
    });
    if (!res.ok) throw new Error('Failed to post comment');
    const data = (await res.json()) as { comment: PageComment };
    setComments((prev) => [...prev, data.comment]);
  };

  const handleResolveComment = async (commentId: string, resolved: boolean) => {
    const res = await fetch(`/api/v1/comments/${commentId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resolved }),
    });
    if (!res.ok) throw new Error('Failed to update comment');
    const data = (await res.json()) as { comment: PageComment };
    setComments((prev) => prev.map((c) => (c.id === commentId ? data.comment : c)));
  };

  const handleDeleteComment = async (commentId: string) => {
    const res = await fetch(`/api/v1/comments/${commentId}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Failed to delete comment');
    setComments((prev) => prev.filter((c) => c.id !== commentId));
  };

  const handleDuplicatePage = async (pageId: string) => {
    try {
      const res = await fetch(`/api/v1/pages/${pageId}/duplicate`, { method: 'POST' });
      if (!res.ok) throw new Error('Failed to duplicate page');
      const data = (await res.json()) as { page: Page };
      await loadPages();
      selectPage(data.page.id);
      toast({ message: 'Page duplicated' });
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to duplicate page');
    }
  };

  const handleMovePage = async (pageId: string, newParentId: string | null) => {
    try {
      const res = await fetch(`/api/v1/pages/${pageId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parent_id: newParentId }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || 'Failed to move page');
      }
      await loadPages();
      if (activePageId === pageId) void loadPageDetail(pageId, true);
      toast({ message: 'Page moved' });
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to move page');
    }
  };

  const handleExportPage = (pageId: string) => {
    const target = pagesById.get(pageId) ?? activePage;
    if (!target) return;
    const lines: string[] = [`# ${target.title || 'Untitled'}`, ''];
    for (const b of activeBlocks) {
      const text = typeof b.content?.text === 'string' ? b.content.text : typeof b.content?.title === 'string' ? b.content.title : '';
      if (b.type === 'heading_1') lines.push(`# ${text}`);
      else if (b.type === 'heading_2') lines.push(`## ${text}`);
      else if (b.type === 'heading_3') lines.push(`### ${text}`);
      else if (b.type === 'bullet_list') lines.push(`- ${text}`);
      else if (b.type === 'numbered_list') lines.push(`1. ${text}`);
      else if (b.type === 'todo') lines.push(`- [${b.content?.checked ? 'x' : ' '}] ${text}`);
      else if (b.type === 'quote') lines.push(`> ${text}`);
      else if (b.type === 'code') lines.push(`\`\`\`${b.content?.language ?? ''}\n${text}\n\`\`\``);
      else if (b.type === 'divider') lines.push('---');
      else if (text) lines.push(text);
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(target.title || 'untitled').replace(/[^a-z0-9-_ ]/gi, '_')}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openTasksCount = useMemo(
    () => tasks.filter((t) => t.status !== 'done').length,
    [tasks]
  );

  const openCommentsCount = useMemo(
    () => comments.filter((c) => !c.resolved_at).length,
    [comments]
  );

  const pageWordCount = useMemo(() => {
    const parts: string[] = [activePage?.title ?? ''];
    for (const b of activeBlocks) {
      if (typeof b.content?.text === 'string') parts.push(b.content.text);
      if (typeof b.content?.title === 'string') parts.push(b.content.title);
    }
    const text = parts.join(' ').trim();
    return text ? text.split(/\s+/).length : 0;
  }, [activePage?.title, activeBlocks]);

  return (
    <div className="n-surface flex h-screen overflow-hidden">
      <Sidebar
        layout={layout}
        userEmail={userEmail}
        loading={loadingInitial}
        pages={pages}
        activePageId={activePageId}
        homeActive={activeView === 'home'}
        tasksActive={activeView === 'tasks'}
        openTasksCount={openTasksCount}
        inboxOpen={inboxOpen}
        inboxCount={inboxBadgeCount}
        expanded={expanded}
        onToggleExpanded={toggleExpanded}
        onOpenSearch={openSearch}
        onOpenHome={goHome}
        onOpenTasks={openTasks}
        onToggleInbox={toggleInbox}
        onOpenSettings={openSettings}
        onImportFromNotion={() => setNotionImportOpen(true)}
        onSignOut={() => void handleSignOut()}
        onNewPage={() => void handleCreatePage()}
        onSelectPage={selectPage}
        onAddSubpage={(parentId) => void handleCreatePage({ parentId })}
        onToggleFavorite={(id, fav) => void handleToggleFavorite(id, fav)}
        onRenamePage={(id, title) => void handleRenamePage(id, title)}
        onTrashPage={(id) => void handleDeletePage(id)}
        onBulkTrash={handleBulkTrash}
        onCreateTemplate={() => void handleCreatePage({ isTemplate: true })}
        onUseTemplate={(id) => void handleUseTemplate(id)}
        onTrashOpenPage={selectPage}
        onTrashRestored={(restored) => {
          void Promise.all([loadPages(), loadReminders()]);
          if (activePageIdRef.current === restored.id) {
            void loadPageDetail(restored.id, true);
          }
        }}
        onTrashPurged={(purgedId) => {
          void loadPages().then(() => {
            if (activePageIdRef.current === purgedId) leavePage(purgedId);
          });
        }}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      {inboxOpen && (
        <InboxPanel
          left={layout.collapsed ? 0 : layout.width}
          currentUserEmail={userEmail}
          activity={activityLog}
          reminders={reminders}
          showCompleted={showCompletedReminders}
          onShowCompletedChange={(next) => {
            setShowCompletedReminders(next);
            void loadReminders(next);
          }}
          pagesById={pagesById}
          onToggleReminder={(item) => void handleToggleReminder(item)}
          onDeleteReminder={(item) => void handleDeleteReminder(item)}
          onClearDoneReminders={() => void handleClearDoneReminders()}
          onDeleteActivity={(id) => void handleDeleteActivity(id)}
          onClearActivityIds={(ids) => void handleClearActivityIds(ids)}
          onOpenPage={selectPage}
          onOpenPageComments={(pid) => {
            selectPage(pid);
            setInboxOpen(false);
            setCommentsOpen(true);
          }}
          onClose={() => setInboxOpen(false)}
          onRefresh={() => {
            void loadActivity();
            void loadReminders();
          }}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar
          page={activePage}
          pages={pages}
          sidebarCollapsed={layout.collapsed}
          onExpandSidebar={() => layout.setCollapsed(false)}
          onOpenMobileSidebar={() => layout.setMobileOpen(true)}
          onOpenSearch={openSearch}
          onSelectPage={selectPage}
          onShare={openSettings}
          onToggleFavorite={(id, fav) => void handleToggleFavorite(id, fav)}
          onCopyLink={(id) => void handleCopyLink(id)}
          onAddSubpage={(id) => void handleCreatePage({ parentId: id })}
          onImportFromNotion={() => setNotionImportOpen(true)}
          onTrashPage={(id) => void handleDeletePage(id)}
          onDuplicatePage={(id) => void handleDuplicatePage(id)}
          onMovePage={(id, parentId) => void handleMovePage(id, parentId)}
          onExportPage={handleExportPage}
          onToggleComments={() => setCommentsOpen((v) => !v)}
          openCommentsCount={openCommentsCount}
          wordCount={activePage ? pageWordCount : undefined}
          sectionLabel={activeView === 'tasks' ? 'Tasks' : undefined}
          memberPresence={memberPresence}
          onOpenTasks={openTasks}
          onUpdatePageSettings={(id, settings) => {
            setPages((prev) => prev.map((p) => (p.id === id ? { ...p, page_settings: settings } : p)));
            setActivePage((prev) => (prev && prev.id === id ? { ...prev, page_settings: settings } : prev));
            void fetch(`/api/v1/pages/${id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ page_settings: settings }),
            });
          }}
        />

        {shellError && (
          <div
            role="alert"
            className="flex items-center justify-between border-b border-danger/30 bg-danger-subtle px-4 py-2 text-xs text-danger-fg"
          >
            <span>{shellError}</span>
            <button
              type="button"
              onClick={() => setShellError(null)}
              className="font-medium underline"
            >
              Dismiss
            </button>
          </div>
        )}

        <main className="n-surface min-h-0 flex-1 overflow-y-auto">
          {loadingInitial || loadingPage ? (
            <div className="n-muted flex h-full items-center justify-center text-sm">Loading…</div>
          ) : activeView === 'tasks' ? (
            <TasksView
              tasks={tasks}
              pages={pages}
              members={members}
              onCreateTask={handleCreateTask}
              onUpdateTask={handleUpdateTask}
              onDeleteTask={handleDeleteTask}
              onOpenPage={selectPage}
            />
          ) : activeView === 'home' || activePageId === null ? (
            <HomeView
              pages={pages}
              recentIds={recentIds}
              reminders={reminders}
              onSelectPage={selectPage}
              onToggleReminder={(item) => void handleToggleReminder(item)}
              onNewPage={() => void handleCreatePage()}
            />
          ) : activePage ? (
            <>
              {activePage.archived && (
                <div className="sticky top-0 z-20">
                  <TrashBanner
                    busy={trashBusy}
                    onRestore={handleRestoreOpenPage}
                    onDeleteForever={handlePurgeOpenPage}
                  />
                </div>
              )}
              <PageEditor
                readOnly={activePage.archived}
                page={activePage}
                blocks={activeBlocks}
                files={activePageFiles}
                allPages={pages}
                templates={templates}
                backlinks={backlinks}
                members={members}
                onOpenComments={() => setCommentsOpen(true)}
                onPageMetaUpdated={(updated) => {
                  setActivePage(updated);
                  setPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
                }}
                onBlocksUpdated={(nextBlocks) => setActiveBlocks(nextBlocks)}
                onFilesUpdated={(nextFiles) => {
                  setActivePageFiles(nextFiles);
                  void loadAllFiles();
                }}
                onSelectPage={selectPage}
                onCreateSubPage={async (parentId) => {
                  await handleCreatePage({ parentId });
                }}
                onDeletePage={handleDeletePage}
                onReloadPage={async () => {
                  if (activePageId) {
                    await loadPageDetail(activePageId, true);
                  }
                }}
                onPagesRefresh={() => {
                  void loadPages();
                }}
                onDirtyBlockChange={(blockId, dirty) => {
                  if (dirty) dirtyBlockIdsRef.current.add(blockId);
                  else dirtyBlockIdsRef.current.delete(blockId);
                }}
                onActiveBlockChange={(blockId) => {
                  activeEditingBlockIdRef.current = blockId;
                }}
                onDirtyPageMetaChange={(dirty) => {
                  dirtyPageMetaRef.current = dirty;
                }}
              />
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center p-8 text-center">
              <p className="text-base font-medium">This page is no longer available</p>
              <button
                type="button"
                onClick={goHome}
                className="btn-press mt-4 rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent outline-none hover:bg-accent-hover focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                Go to Home
              </button>
            </div>
          )}
        </main>
      </div>

      <SearchDialog
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        pages={pages}
        recentIds={recentIds}
        files={allFiles}
        onSelectPage={selectPage}
        onNewPage={() => void handleCreatePage()}
        onImportFromNotion={() => setNotionImportOpen(true)}
        onOpenSettings={openSettings}
        onFilesChange={(updater) => setAllFiles(updater)}
        onFileDeleted={(fileId) => setActivePageFiles((prev) => prev.filter((f) => f.id !== fileId))}
        onFileSaved={(updated) =>
          setActivePageFiles((prev) => prev.map((f) => (f.id === updated.id ? updated : f)))
        }
        onError={reportError}
      />

      <SettingsModal
        open={settingsOpen}
        initialTab="snippets"
        userEmail={userEmail}
        onClose={closeSettings}
        onError={reportError}
      />

      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />

      <NotionImportModal
        open={notionImportOpen}
        onClose={() => setNotionImportOpen(false)}
        onImported={async (firstPageId) => {
          await Promise.all([loadPages(), loadAllFiles(), loadReminders()]);
          if (firstPageId) {
            selectPage(firstPageId);
          }
        }}
      />

      {activePage && (
        <CommentsDrawer
          open={commentsOpen}
          pageTitle={activePage.title || 'Untitled'}
          comments={comments}
          members={members}
          onClose={() => setCommentsOpen(false)}
          onCreateComment={handleCreateComment}
          onResolveComment={handleResolveComment}
          onDeleteComment={handleDeleteComment}
        />
      )}
    </div>
  );
}
