'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Bell,
  Check,
  CheckSquare,
  ChevronRight,
  Clock,
  Copy,
  Database,
  Download,
  FileText,
  FolderOpen,
  KeyRound,
  LayoutTemplate,
  Lock,
  Menu,
  Moon,
  PanelLeft,
  Plus,
  Search,
  Settings,
  SquarePen,
  Sun,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { getBrowserClient } from '@/lib/supabase-browser';
import { TaktisLogo } from './ui/TaktisLogo';
import { useToast } from './ui/Toast';
import { useTheme } from './ui/useTheme';
import { TrashBanner } from './TrashBanner';
import { TrashPanel } from './TrashPanel';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import {
  isTextEditableFile,
  type ActivityLogEntry,
  type ApiKeyRecord,
  type OAuthClientRecord,
  type Block,
  type FileRecord,
  type Page,
  type ReminderContent,
} from '@/lib/types';
import { formatFileSize, TextFileEditorModal, uploadFileViaSignedUrl } from './FileBlock';
import { NotionImportModal } from './NotionImportModal';
import { PageEditor } from './PageEditor';
import { isIconImageUrl, PageIcon } from './PageIconPicker';

interface ReminderItem {
  block_id: string;
  page_id: string;
  page_title: string;
  content: ReminderContent;
}

interface SearchResults {
  pages: Page[];
  blocks: Block[];
  files: FileRecord[];
}

interface PageNode {
  page: Page;
  children: PageNode[];
}

function buildPageTree(pages: Page[]): PageNode[] {
  const nonTemplates = pages
    .filter((p) => !p.is_template && !p.archived)
    .sort((a, b) => a.position - b.position);

  const byId = new Map<string, PageNode>();
  for (const p of nonTemplates) {
    byId.set(p.id, { page: p, children: [] });
  }

  const roots: PageNode[] = [];
  for (const node of byId.values()) {
    const parentId = node.page.parent_id;
    const parentNode = parentId ? byId.get(parentId) : undefined;
    if (!parentNode || parentId === node.page.id) {
      roots.push(node);
      continue;
    }
    // Keep database items inside DatabaseView rather than cluttering sidebar sub-tree depth.
    if (parentNode.page.is_database) {
      continue;
    }
    // Flatten any legacy >1-layer descendants so sidebar shows at most Page -> Sub-page.
    if (parentNode.page.parent_id !== null) {
      const topParent = byId.get(parentNode.page.parent_id);
      if (topParent && !topParent.page.is_database) {
        topParent.children.push(node);
      } else {
        roots.push(node);
      }
      continue;
    }
    parentNode.children.push(node);
  }

  return roots;
}

function startHorizontalResize(
  startX: number,
  initialWidth: number,
  direction: 1 | -1,
  min: number,
  max: number,
  onWidth: (w: number) => void,
  storageKey: string
) {
  let latest = initialWidth;
  document.body.style.userSelect = 'none';
  document.body.style.cursor = 'col-resize';
  const onMove = (ev: MouseEvent) => {
    latest = Math.min(max, Math.max(min, Math.round(initialWidth + (ev.clientX - startX) * direction)));
    onWidth(latest);
  };
  const onUp = () => {
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
    try {
      window.localStorage.setItem(storageKey, String(latest));
    } catch {
      // Ignore storage errors.
    }
  };
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
}

function extractBlockSnippet(block: Block): string {
  const c = block.content ?? {};
  if (typeof c.text === 'string' && c.text.trim()) return c.text.trim();
  if (typeof c.title === 'string' && c.title.trim()) return c.title.trim();
  return `[${block.type}]`;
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
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [activePage, setActivePage] = useState<Page | null>(null);
  const [activeBlocks, setActiveBlocks] = useState<Block[]>([]);
  const [activePageFiles, setActivePageFiles] = useState<FileRecord[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingPage, setLoadingPage] = useState(false);

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const { resolved: resolvedTheme, setTheme } = useTheme();

  const [cmdOpen, setCmdOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [searching, setSearching] = useState(false);

  const [activeDrawer, setActiveDrawer] = useState<'none' | 'reminders' | 'files' | 'activity'>('none');
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [showCompletedReminders, setShowCompletedReminders] = useState(false);
  const [allFiles, setAllFiles] = useState<FileRecord[]>([]);
  const [activityLog, setActivityLog] = useState<ActivityLogEntry[]>([]);
  const [editingDrawerFile, setEditingDrawerFile] = useState<FileRecord | null>(null);
  const [uploadingDrawerFile, setUploadingDrawerFile] = useState(false);

  const [keysModalOpen, setKeysModalOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'keys' | 'oauth' | 'snippets' | 'password'>('keys');
  const [notionImportOpen, setNotionImportOpen] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState(false);

  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [oauthClients, setOauthClients] = useState<OAuthClientRecord[]>([]);
  const [newOAuthName, setNewOAuthName] = useState('');
  const [newOAuthRedirects, setNewOAuthRedirects] = useState('');
  const [createdOAuthCreds, setCreatedOAuthCreds] = useState<{
    client_id: string;
    client_secret: string | null;
  } | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [newKeyName, setNewKeyName] = useState('');
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const [keysLoading, setKeysLoading] = useState(false);
  const [origin, setOrigin] = useState('https://your-workspace.vercel.app');

  const [shellError, setShellError] = useState<string | null>(null);
  const { toast } = useToast();
  const [trashOpen, setTrashOpen] = useState(false);
  const [trashBusy, setTrashBusy] = useState(false);
  const trashButtonRef = useRef<HTMLButtonElement | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedPageIds, setSelectedPageIds] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(240);
  const [drawerWidth, setDrawerWidth] = useState<number>(320);

  const activePageIdRef = useRef<string | null>(null);
  activePageIdRef.current = activePageId;
  const dirtyBlockIdsRef = useRef<Set<string>>(new Set());
  const activeEditingBlockIdRef = useRef<string | null>(null);
  const dirtyPageMetaRef = useRef(false);

  const drawerFileInputRef = useRef<HTMLInputElement | null>(null);
  const cmdInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setOrigin(window.location.origin);
      try {
        const savedSidebarW = Number(window.localStorage.getItem('sb:sidebar-width'));
        if (Number.isFinite(savedSidebarW) && savedSidebarW >= 180 && savedSidebarW <= 480) {
          setSidebarWidth(savedSidebarW);
        }
        const savedDrawerW = Number(window.localStorage.getItem('sb:drawer-width'));
        if (Number.isFinite(savedDrawerW) && savedDrawerW >= 260 && savedDrawerW <= 640) {
          setDrawerWidth(savedDrawerW);
        }
      } catch {
        // Ignore storage restrictions.
      }
    }
  }, []);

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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
      } else if (e.key === 'Escape') {
        setCmdOpen(false);
        setKeysModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (cmdOpen) {
      setTimeout(() => cmdInputRef.current?.focus(), 20);
    }
  }, [cmdOpen]);

  const pageTree = useMemo(() => buildPageTree(pages), [pages]);
  const templates = useMemo(
    () =>
      pages
        .filter((p) => p.is_template && !p.archived)
        .sort((a, b) => a.position - b.position),
    [pages]
  );
  const pageTitleMap = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages]);

  const incompleteReminderCount = useMemo(
    () => reminders.filter((r) => !r.content.completed).length,
    [reminders]
  );
  const overdueReminderCount = useMemo(
    () =>
      reminders.filter(
        (r) => !r.content.completed && r.content.due_at && Date.parse(r.content.due_at) < Date.now()
      ).length,
    [reminders]
  );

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

  const loadAllFiles = useCallback(async () => {
    const res = await fetch('/api/v1/files');
    if (!res.ok) return;
    const data = (await res.json()) as { files: FileRecord[] };
    setAllFiles(data.files);
  }, []);

  const loadActivity = useCallback(async () => {
    const res = await fetch('/api/v1/activity?limit=30');
    if (!res.ok) return;
    const data = (await res.json()) as { activity: ActivityLogEntry[] };
    setActivityLog(data.activity ?? []);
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
      return true;
    } catch (err) {
      if (!silent) {
        setShellError(err instanceof Error ? err.message : 'Failed to load page');
      }
      return true;
    } finally {
      if (!silent) setLoadingPage(false);
    }
  }, []);

  const selectPage = useCallback(
    (pageId: string) => {
      setActivePageId(pageId);
      setMobileSidebarOpen(false);
      setSearchResults(null);
      setCmdOpen(false);
      dirtyBlockIdsRef.current.clear();
      activeEditingBlockIdRef.current = null;
      dirtyPageMetaRef.current = false;
      void loadPageDetail(pageId);
    },
    [loadPageDetail]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [loadedPages] = await Promise.all([
          loadPages(),
          loadReminders(false),
          loadAllFiles(),
        ]);
        if (!active) return;

        const firstDoc =
          loadedPages.find((p) => !p.is_template && !p.archived) ?? loadedPages[0] ?? null;
        if (firstDoc) {
          setActivePageId(firstDoc.id);
          await loadPageDetail(firstDoc.id);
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
  }, [loadPages, loadReminders, loadAllFiles, loadPageDetail]);

  useEffect(() => {
    if (!activePageId || pages.length === 0) return;
    const byId = new Map(pages.map((p) => [p.id, p]));
    const ancestors: string[] = [];
    let curr = byId.get(activePageId)?.parent_id ?? null;
    const seen = new Set<string>();
    while (curr && !seen.has(curr)) {
      seen.add(curr);
      ancestors.push(curr);
      curr = byId.get(curr)?.parent_id ?? null;
    }
    if (ancestors.length > 0) {
      setExpandedIds((prev) => {
        const next = new Set(prev);
        for (const id of ancestors) next.add(id);
        return next;
      });
    }
  }, [activePageId, pages]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      setSearching(false);
      return;
    }

    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/v1/search?q=${encodeURIComponent(q)}`);
        if (!res.ok) return;
        const data = (await res.json()) as SearchResults;
        setSearchResults(data);
      } finally {
        setSearching(false);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [searchQuery]);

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
            // open read-only with the banner) or truly gone (fall back to another page).
            void loadPageDetail(currentId, true).then((found) => {
              if (found || activePageIdRef.current !== currentId) return;
              const fallback = freshPages.find((p) => !p.is_template && !p.archived) ?? null;
              setActivePageId(fallback ? fallback.id : null);
              if (fallback) {
                void loadPageDetail(fallback.id);
              } else {
                setActivePage(null);
                setActiveBlocks([]);
                setActivePageFiles([]);
              }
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
      .subscribe();

    return () => {
      if (pagesTimer) clearTimeout(pagesTimer);
      if (activePageTimer) clearTimeout(activePageTimer);
      if (filesTimer) clearTimeout(filesTimer);
      if (remindersTimer) clearTimeout(remindersTimer);
      void supabase.removeChannel(channel);
    };
  }, [loadPages, loadPageDetail, loadAllFiles, loadReminders]);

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
        setExpandedIds((prev) => new Set(prev).add(opts.parentId as string));
      }
      selectPage(data.page.id);
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to create page');
    }
  };

  const toggleSelectMode = () => {
    setSelectMode((prev) => !prev);
    setSelectedPageIds(new Set());
  };

  const togglePageSelected = (pageId: string) => {
    setSelectedPageIds((prev) => {
      const next = new Set(prev);
      if (next.has(pageId)) next.delete(pageId);
      else next.add(pageId);
      return next;
    });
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

  const handleBulkDeletePages = async () => {
    if (selectedPageIds.size === 0 || bulkDeleting) return;
    setBulkDeleting(true);
    try {
      const parentById = new Map(pages.map((p) => [p.id, p.parent_id]));
      const targets = Array.from(selectedPageIds).filter((id) => {
        const pid = parentById.get(id);
        return !pid || !selectedPageIds.has(pid);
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
      setSelectMode(false);
      setSelectedPageIds(new Set());
  
      const currentId = activePageIdRef.current;
      if (currentId && !freshPages.some((p) => p.id === currentId && !p.archived)) {
        const nextPage = freshPages.find((p) => !p.is_template && !p.archived) ?? freshPages[0] ?? null;
        if (nextPage) {
          selectPage(nextPage.id);
        } else {
          setActivePageId(null);
          setActivePage(null);
          setActiveBlocks([]);
          setActivePageFiles([]);
        }
      }
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to move selected pages to Trash');
    } finally {
      setBulkDeleting(false);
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
        const nextPage = freshPages.find((p) => !p.is_template && !p.archived) ?? freshPages[0] ?? null;
        if (nextPage) {
          selectPage(nextPage.id);
        } else {
          setActivePageId(null);
          setActivePage(null);
          setActiveBlocks([]);
          setActivePageFiles([]);
        }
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

  /** Permanently deletes the open (trashed) page from the banner, then opens another page. */
  const handlePurgeOpenPage = async () => {
    const pageId = activePageIdRef.current;
    if (!pageId || trashBusy) return;
    setTrashBusy(true);
    try {
      const res = await fetch(`/api/v1/trash/${pageId}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) throw new Error('Failed to delete page');
      const freshPages = await loadPages();
      openFallbackPage(freshPages);
      toast({ message: 'Deleted permanently' });
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to delete page');
    } finally {
      setTrashBusy(false);
    }
  };

  const openFallbackPage = (freshPages: Page[]) => {
    const nextPage = freshPages.find((p) => !p.is_template && !p.archived) ?? freshPages[0] ?? null;
    if (nextPage) {
      selectPage(nextPage.id);
    } else {
      setActivePageId(null);
      setActivePage(null);
      setActiveBlocks([]);
      setActivePageFiles([]);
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

  const handleDrawerFileUpload = async (file: File) => {
    setUploadingDrawerFile(true);
    try {
      const uploaded = await uploadFileViaSignedUrl(file, { pageId: null, blockId: null });
      setAllFiles((prev) => [uploaded, ...prev]);
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'File upload failed');
    } finally {
      setUploadingDrawerFile(false);
    }
  };

  const handleDrawerFileDelete = async (fileId: string) => {
    try {
      const res = await fetch(`/api/v1/files/${fileId}`, { method: 'DELETE' });
      if (!res.ok) {
        throw new Error('Failed to delete file');
      }
      setAllFiles((prev) => prev.filter((f) => f.id !== fileId));
      setActivePageFiles((prev) => prev.filter((f) => f.id !== fileId));
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to delete file');
    }
  };

  const openApiKeysModal = async (tab: 'keys' | 'oauth' | 'snippets' | 'password' = 'keys') => {
    setSettingsTab(tab);
    setKeysModalOpen(true);
    setCreatedRawKey(null);
    setCreatedOAuthCreds(null);
    setOauthError(null);
    setPasswordError(null);
    setPasswordSuccess(false);
    setKeysLoading(true);
    try {
      const [keysRes, oauthRes] = await Promise.all([
        fetch('/api/v1/keys'),
        fetch('/api/v1/oauth/clients'),
      ]);
      if (!keysRes.ok) {
        throw new Error('Failed to load API keys');
      }
      const data = (await keysRes.json()) as { keys: ApiKeyRecord[] };
      setApiKeys(data.keys);
      if (oauthRes.ok) {
        const oData = (await oauthRes.json()) as { clients: OAuthClientRecord[] };
        setOauthClients(oData.clients ?? []);
      } else {
        const errData = (await oauthRes.json().catch(() => ({}))) as { error?: string };
        setOauthError(errData.error ?? `Failed to load OAuth clients (HTTP ${oauthRes.status})`);
      }
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to load API keys');
    } finally {
      setKeysLoading(false);
    }
  };

  const handleCreateOAuthClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOAuthName.trim()) return;
    setKeysLoading(true);
    setOauthError(null);
    try {
      const redirectUris = newOAuthRedirects
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch('/api/v1/oauth/clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newOAuthName.trim(), redirect_uris: redirectUris }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          client: OAuthClientRecord;
          client_secret: string | null;
        };
        setOauthClients((prev) => [data.client, ...prev]);
        setCreatedOAuthCreds({
          client_id: data.client.client_id,
          client_secret: data.client_secret,
        });
        setNewOAuthName('');
        setNewOAuthRedirects('');
      } else {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setOauthError(errData.error ?? `Failed to create OAuth client (HTTP ${res.status})`);
      }
    } catch (err) {
      setOauthError(err instanceof Error ? err.message : 'Failed to create OAuth client');
    } finally {
      setKeysLoading(false);
    }
  };

  const handleRevokeOAuthClient = async (id: string) => {
    const res = await fetch(`/api/v1/oauth/clients/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setOauthClients((prev) => prev.filter((c) => c.id !== id));
    }
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newKeyName.trim();
    if (!trimmed) return;

    setKeysLoading(true);
    try {
      const res = await fetch('/api/v1/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      if (!res.ok) {
        throw new Error('Failed to create API key');
      }
      const data = (await res.json()) as { key: ApiKeyRecord; raw: string };
      setApiKeys((prev) => [data.key, ...prev]);
      setCreatedRawKey(data.raw);
      setNewKeyName('');
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to create API key');
    } finally {
      setKeysLoading(false);
    }
  };

  const handleRevokeApiKey = async (keyId: string) => {
    try {
      const res = await fetch(`/api/v1/keys/${keyId}`, { method: 'DELETE' });
      if (!res.ok) {
        throw new Error('Failed to revoke API key');
      }
      setApiKeys((prev) => prev.filter((k) => k.id !== keyId));
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Failed to revoke API key');
    }
  };

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLabel(label);
      setTimeout(() => setCopiedLabel(null), 1800);
    } catch {
      // Clipboard API unavailable.
    }
  };

  const renderPageNode = (node: PageNode, depth: number) => {
    const hasChildren = node.children.length > 0;
    const isExpanded = expandedIds.has(node.page.id);
    const isActive = activePageId === node.page.id;

    return (
      <div key={node.page.id}>
        <div
          style={{ paddingLeft: `${depth * 14 + 6}px` }}
          className={`group flex items-center gap-1 rounded-[4px] py-[4px] pr-1.5 text-[13.5px] ${
            isActive ? 'n-active' : 'n-hover'
          }`}
        >
          {hasChildren ? (
            <button
              type="button"
              onClick={() =>
                setExpandedIds((prev) => {
                  const next = new Set(prev);
                  if (next.has(node.page.id)) next.delete(node.page.id);
                  else next.add(node.page.id);
                  return next;
                })
              }
              aria-label={isExpanded ? 'Collapse page' : 'Expand page'}
              aria-expanded={isExpanded}
              className="btn-press n-muted n-hover flex h-5 w-5 shrink-0 items-center justify-center rounded-[3px]"
            >
              <ChevronRight
                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                  isExpanded ? 'rotate-90' : ''
                }`}
              />
            </button>
          ) : (
            <span className="inline-block w-5 shrink-0" />
          )}

          {selectMode && (
            <input
              type="checkbox"
              checked={selectedPageIds.has(node.page.id)}
              onChange={() => togglePageSelected(node.page.id)}
              aria-label={`Select ${node.page.title || 'Untitled'}`}
              className="h-3.5 w-3.5 shrink-0 accent-accent"
            />
          )}

          <button
            type="button"
            onClick={() => (selectMode ? togglePageSelected(node.page.id) : selectPage(node.page.id))}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          >
            <PageIcon icon={node.page.icon} isDatabase={node.page.is_database} size="xs" />
            <span className="truncate">{node.page.title || 'Untitled'}</span>
          </button>

          {!selectMode && depth === 0 && !node.page.is_database && (
            <button
              type="button"
              onClick={() => void handleCreatePage({ parentId: node.page.id })}
              title="Add sub-page"
              aria-label={`Add sub-page under ${node.page.title}`}
              className="btn-press n-muted n-hover shrink-0 rounded-[3px] p-0.5 opacity-0 transition-opacity duration-120 group-hover:opacity-100 focus:opacity-100"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {hasChildren && (
          <div className={`tree-accordion ${isExpanded ? 'is-open' : ''}`}>
            <div className="tree-accordion-inner">
              {node.children.map((child) => renderPageNode(child, depth + 1))}
            </div>
          </div>
        )}
      </div>
    );
  };

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        'second-brain': {
          type: 'http',
          url: `${origin}/api/mcp`,
          headers: {
            Authorization: `Bearer ${createdRawKey ?? 'sb_YOUR_API_KEY'}`,
          },
        },
      },
    },
    null,
    2
  );

  const restSnippet = `curl -H "Authorization: Bearer ${createdRawKey ?? 'sb_YOUR_API_KEY'}" ${origin}/api/v1/openapi.json`;

  return (
    <div className="n-surface flex h-screen overflow-hidden">
      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          className="anim-backdrop-in fixed inset-0 z-30 bg-scrim/30 md:hidden"
        />
      )}

      <aside
        style={{ '--sidebar-w': `${sidebarWidth}px` } as React.CSSProperties}
        className={`n-sidebar fixed inset-y-0 left-0 z-40 flex w-[260px] shrink-0 flex-col border-r md:relative md:[width:var(--sidebar-w)] ${
          mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        } ${sidebarCollapsed ? 'md:[margin-left:calc(var(--sidebar-w)*-1)]' : 'md:ml-0 md:translate-x-0'}`}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          title="Drag to resize sidebar"
          onMouseDown={(e) => {
            e.preventDefault();
            startHorizontalResize(
              e.clientX,
              sidebarWidth,
              1,
              180,
              480,
              setSidebarWidth,
              'sb:sidebar-width'
            );
          }}
          className="hidden md:block absolute right-0 top-0 bottom-0 z-10 w-1.5 cursor-col-resize hover:bg-accent/40 transition-colors"
        />
        <div className="flex items-center justify-between px-3 py-2.5">
          <WorkspaceSwitcher
            userEmail={userEmail}
            onOpenSettings={() => void openApiKeysModal('keys')}
            onImportFromNotion={() => setNotionImportOpen(true)}
            onSignOut={() => void handleSignOut()}
          />
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => void handleCreatePage()}
              title="New page"
              aria-label="New page"
              className="btn-press n-muted n-hover rounded-[4px] p-1.5"
            >
              <SquarePen className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              title="Collapse sidebar (⌘\\)"
              aria-label="Collapse sidebar"
              className="btn-press n-muted n-hover hidden rounded-[4px] p-1.5 md:inline-flex"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="space-y-[1px] px-2 text-[13.5px]">
          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            className="btn-press n-hover flex w-full items-center justify-between rounded-[4px] px-2 py-[5px]"
          >
            <span className="n-muted flex items-center gap-2.5">
              <Search className="h-4 w-4" />
              <span>Search</span>
            </span>
            <span className="n-muted font-mono text-[11px]">⌘K</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = activeDrawer === 'reminders' ? 'none' : 'reminders';
              setActiveDrawer(next);
              if (next === 'reminders') void loadReminders();
            }}
            className={`btn-press flex w-full items-center justify-between rounded-[4px] px-2 py-[5px] ${
              activeDrawer === 'reminders' ? 'n-active' : 'n-hover'
            }`}
          >
            <span className="n-muted flex items-center gap-2.5">
              <Bell className="h-4 w-4" />
              <span>Reminders</span>
            </span>
            <span
              className={`rounded-[3px] px-1.5 py-0.5 text-[11px] font-medium ${
                overdueReminderCount > 0 ? 'bg-danger/15 text-danger' : 'n-muted'
              }`}
            >
              {incompleteReminderCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = activeDrawer === 'files' ? 'none' : 'files';
              setActiveDrawer(next);
              if (next === 'files') void loadAllFiles();
            }}
            className={`btn-press flex w-full items-center justify-between rounded-[4px] px-2 py-[5px] ${
              activeDrawer === 'files' ? 'n-active' : 'n-hover'
            }`}
          >
            <span className="n-muted flex items-center gap-2.5">
              <FolderOpen className="h-4 w-4" />
              <span>Files</span>
            </span>
            <span className="n-muted text-[11px]">{allFiles.length}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = activeDrawer === 'activity' ? 'none' : 'activity';
              setActiveDrawer(next);
              if (next === 'activity') void loadActivity();
            }}
            className={`btn-press flex w-full items-center justify-between rounded-[4px] px-2 py-[5px] ${
              activeDrawer === 'activity' ? 'n-active' : 'n-hover'
            }`}
          >
            <span className="n-muted flex items-center gap-2.5">
              <Clock className="h-4 w-4" />
              <span>Updates</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => void openApiKeysModal('keys')}
            className="btn-press n-muted n-hover flex w-full items-center gap-2.5 rounded-[4px] px-2 py-[5px]"
          >
            <Settings className="h-4 w-4" />
            <span>Settings &amp; MCP</span>
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-2 py-4">
          <section>
            <div className="mb-1 flex items-center justify-between px-2">
              <span className="n-muted text-[11.5px] font-medium">Workspace</span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={toggleSelectMode}
                  title={selectMode ? 'Exit select mode' : 'Select multiple pages'}
                  aria-pressed={selectMode}
                  aria-label="Toggle multi-select delete mode"
                  className={`btn-press rounded-[3px] p-0.5 text-[11px] ${
                    selectMode ? 'bg-accent text-on-accent' : 'n-muted n-hover'
                  }`}
                >
                  <CheckSquare className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleCreatePage()}
                  title="Add page"
                  className="btn-press n-muted n-hover rounded-[3px] p-0.5"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {selectMode && (
              <div className="n-border n-card-surface mb-2 space-y-1.5 rounded-[5px] border p-2 text-[11px]">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-medium">{selectedPageIds.size} selected</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const visibleIds: string[] = [];
                        for (const node of pageTree) {
                          visibleIds.push(node.page.id);
                          if (expandedIds.has(node.page.id)) {
                            for (const c of node.children) visibleIds.push(c.page.id);
                          }
                        }
                        setSelectedPageIds(
                          selectedPageIds.size === visibleIds.length ? new Set() : new Set(visibleIds)
                        );
                                          }}
                      className="n-muted n-hover rounded px-1.5 py-0.5 underline"
                    >
                      {selectedPageIds.size > 0 ? 'Toggle all' : 'All'}
                    </button>
                    <button
                      type="button"
                      onClick={toggleSelectMode}
                      className="n-muted n-hover rounded px-1 py-0.5"
                    >
                      Done
                    </button>
                  </div>
                </div>

                {selectedPageIds.size > 0 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={bulkDeleting}
                      onClick={() => void handleBulkDeletePages()}
                      className="btn-press flex w-full items-center justify-center gap-1 rounded border border-danger/30 bg-danger-subtle px-2 py-1 font-medium text-danger-fg hover:bg-danger/15 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>
                        {bulkDeleting ? 'Moving…' : `Move to Trash (${selectedPageIds.size})`}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {loadingInitial ? (
              <p className="n-muted px-2 py-2 text-xs">Loading pages…</p>
            ) : pageTree.length === 0 ? (
              <p className="n-muted px-2 py-2 text-xs">No pages yet.</p>
            ) : (
              <div className="space-y-0.5">{pageTree.map((node) => renderPageNode(node, 0))}</div>
            )}
          </section>

          <section>
            <div className="mb-1 flex items-center justify-between px-2">
              <span className="n-muted text-[11.5px] font-medium">Templates</span>
              <button
                type="button"
                onClick={() => void handleCreatePage({ isTemplate: true })}
                title="New template"
                className="btn-press n-muted n-hover rounded-[3px] p-0.5"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {templates.length === 0 ? (
              <p className="n-muted px-2 py-1 text-xs">No templates yet.</p>
            ) : (
              <div className="space-y-0.5">
                {templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className={`flex items-center justify-between gap-1.5 rounded-[4px] px-2 py-[4px] text-[13.5px] ${
                      activePageId === tpl.id ? 'n-active' : 'n-hover'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => selectPage(tpl.id)}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                    >
                      {tpl.icon ? (
                        <span className="shrink-0 text-xs">{tpl.icon}</span>
                      ) : (
                        <LayoutTemplate className="n-muted h-3.5 w-3.5 shrink-0" />
                      )}
                      <span className="truncate">{tpl.title}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUseTemplate(tpl.id)}
                      className="btn-press n-border n-hover shrink-0 rounded-[3px] border px-1.5 py-0.5 text-[11px] font-medium"
                    >
                      Use
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="n-border relative space-y-[1px] border-t px-2 py-2 text-[13px]">
          {trashOpen && (
            <TrashPanel
              className="absolute bottom-full left-2 z-50 mb-1"
              triggerRef={trashButtonRef}
              onClose={() => setTrashOpen(false)}
              onOpenPage={(pageId) => {
                setTrashOpen(false);
                selectPage(pageId);
              }}
              onRestored={(restored) => {
                void Promise.all([loadPages(), loadReminders()]);
                if (activePageIdRef.current === restored.id) {
                  void loadPageDetail(restored.id, true);
                }
              }}
              onPurged={(purgedId) => {
                void loadPages().then((freshPages) => {
                  if (activePageIdRef.current === purgedId) openFallbackPage(freshPages);
                });
              }}
            />
          )}
          <button
            ref={trashButtonRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={trashOpen}
            onClick={() => setTrashOpen((open) => !open)}
            className={`btn-press n-muted flex w-full items-center gap-2.5 rounded-[4px] px-2 py-[5px] ${
              trashOpen ? 'n-active' : 'n-hover'
            }`}
          >
            <Trash2 className="h-4 w-4" />
            <span>Trash</span>
          </button>
          <button
            type="button"
            onClick={() => setNotionImportOpen(true)}
            className="btn-press n-muted n-hover flex w-full items-center gap-2.5 rounded-[4px] px-2 py-[5px]"
          >
            <Download className="h-4 w-4" />
            <span>Import Notion ZIP</span>
          </button>
          <button
            type="button"
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
            className="btn-press n-muted n-hover flex w-full items-center gap-2.5 rounded-[4px] px-2 py-[5px]"
          >
            {resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            <span>{resolvedTheme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="n-border flex h-[44px] items-center justify-between border-b px-3">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open sidebar"
              className="btn-press n-hover rounded-[4px] p-1.5 md:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            {sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                title="Expand sidebar (⌘\\)"
                aria-label="Expand sidebar"
                className="btn-press n-muted n-hover hidden rounded-[4px] p-1.5 md:inline-flex"
              >
                <PanelLeft className="h-4 w-4" />
              </button>
            )}
            <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-[13px] font-medium">
              {activePage ? (
                <>
                  <PageIcon icon={activePage.icon} isDatabase={activePage.is_database} size="xs" />
                  <span className="truncate">{activePage.title}</span>
                </>
              ) : (
                'Taktis'
              )}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              title="Search (⌘K)"
              aria-label="Search workspace"
              className="btn-press n-muted n-hover rounded-[4px] p-1.5 md:hidden"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void openApiKeysModal('keys')}
              className="btn-press n-muted n-hover hidden rounded-[4px] px-2 py-1 text-[12.5px] md:inline-flex"
            >
              Share &amp; MCP
            </button>
          </div>
        </header>

        {shellError && (
          <div className="flex items-center justify-between border-b border-danger/30 bg-danger-subtle px-4 py-2 text-xs text-danger-fg">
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

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <main className="n-surface flex-1 overflow-y-auto">
            {loadingInitial || loadingPage ? (
              <div className="n-muted flex h-full items-center justify-center text-sm">
                Loading…
              </div>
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
                <p className="text-base font-medium">Your workspace is empty</p>
                <p className="n-muted mt-1 text-sm">
                  Create your first page to start taking notes, managing databases, and uploading files.
                </p>
                <button
                  type="button"
                  onClick={() => void handleCreatePage()}
                  className="btn-press mt-4 rounded-[4px] bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:bg-accent-hover"
                >
                  + Create first page
                </button>
              </div>
            )}
          </main>

          {activeDrawer !== 'none' && (
            <aside
              style={{ '--drawer-w': `${drawerWidth}px` } as React.CSSProperties}
              className="anim-panel-in n-sidebar n-border fixed inset-x-0 bottom-0 top-20 z-30 flex w-full flex-col rounded-t-xl border-t shadow-xl md:relative md:inset-x-auto md:top-0 md:[width:var(--drawer-w)] md:shrink-0 md:rounded-none md:border-t-0 md:border-l"
            >
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize side panel"
                title="Drag to resize side panel"
                onMouseDown={(e) => {
                  e.preventDefault();
                  startHorizontalResize(
                    e.clientX,
                    drawerWidth,
                    -1,
                    260,
                    640,
                    setDrawerWidth,
                    'sb:drawer-width'
                  );
                }}
                className="hidden md:block absolute left-0 top-0 bottom-0 z-10 w-1.5 cursor-col-resize hover:bg-accent/40 transition-colors"
              />
              {activeDrawer === 'reminders' ? (
                <>
                  <div className="n-border flex items-center justify-between border-b px-4 py-3">
                    <div>
                      <h2 className="text-sm font-semibold">Reminders</h2>
                      <p className="n-muted text-[11px]">
                        {incompleteReminderCount} open
                        {overdueReminderCount > 0 ? ` · ${overdueReminderCount} overdue` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="n-muted flex items-center gap-1 text-[11px]">
                        <input
                          type="checkbox"
                          checked={showCompletedReminders}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setShowCompletedReminders(next);
                            void loadReminders(next);
                          }}
                          className="accent-accent"
                        />
                        Done
                      </label>
                      <button
                        type="button"
                        onClick={() => setActiveDrawer('none')}
                        className="btn-press n-muted n-hover rounded-[4px] p-1"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 space-y-2 overflow-y-auto p-3">
                    {reminders.length === 0 ? (
                      <p className="n-muted py-8 text-center text-xs">
                        No reminders found. Type /reminder in any page to add one.
                      </p>
                    ) : (
                      reminders.map((r) => {
                        const isOverdue =
                          !r.content.completed &&
                          Boolean(r.content.due_at) &&
                          Date.parse(r.content.due_at as string) < Date.now();
                        return (
                          <div
                            key={r.block_id}
                            className="n-card-surface rounded-[4px] p-2.5 text-xs"
                          >
                            <div className="flex items-start gap-2">
                              <input
                                type="checkbox"
                                checked={r.content.completed}
                                onChange={() => void handleToggleReminder(r)}
                                aria-label={`Mark ${r.content.title || 'reminder'} completed`}
                                className="mt-0.5 h-3.5 w-3.5 rounded accent-accent"
                              />
                              <div className="min-w-0 flex-1">
                                <p
                                  className={`font-medium ${
                                    r.content.completed ? 'n-muted line-through' : ''
                                  }`}
                                >
                                  {r.content.title || 'Untitled reminder'}
                                </p>
                                {r.content.due_at && (
                                  <p
                                    className={`mt-0.5 text-[11px] ${
                                      isOverdue ? 'font-medium text-danger' : 'n-muted'
                                    }`}
                                  >
                                    {isOverdue ? 'Overdue · ' : ''}
                                    {new Date(r.content.due_at).toLocaleString()}
                                  </p>
                                )}
                                {r.content.note && (
                                  <p className="n-muted mt-1 text-[11px]">{r.content.note}</p>
                                )}
                                <button
                                  type="button"
                                  onClick={() => selectPage(r.page_id)}
                                  className="n-muted mt-1.5 text-[11px] font-medium underline hover:opacity-80"
                                >
                                  ↗ {r.page_title}
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              ) : activeDrawer === 'activity' ? (
                <>
                  <div className="n-border flex items-center justify-between border-b px-4 py-3">
                    <div>
                      <h2 className="text-sm font-semibold">Updates</h2>
                      <p className="n-muted text-[11px]">Human &amp; AI agent activity</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveDrawer('none')}
                      className="btn-press n-muted n-hover rounded-[4px] p-1"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex-1 space-y-2 overflow-y-auto p-3 text-xs">
                    {activityLog.length === 0 ? (
                      <p className="n-muted py-8 text-center">No activity logged yet.</p>
                    ) : (
                      activityLog.map((entry) => (
                        <div key={entry.id} className="n-card-surface rounded-[4px] p-2.5">
                          <div className="n-muted flex items-center justify-between text-[11px]">
                            <span className="font-mono">{entry.actor}</span>
                            <span>{new Date(entry.created_at).toLocaleTimeString()}</span>
                          </div>
                          <p className="mt-1 font-medium">{entry.action}</p>
                        </div>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="n-border flex items-center justify-between border-b px-4 py-3">
                    <div>
                      <h2 className="text-sm font-semibold">Files</h2>
                      <p className="n-muted text-[11px]">{allFiles.length} stored</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        ref={drawerFileInputRef}
                        type="file"
                        className="hidden"
                        onChange={(e) => {
                          const chosen = e.target.files?.[0];
                          e.target.value = '';
                          if (chosen) {
                            void handleDrawerFileUpload(chosen);
                          }
                        }}
                      />
                      <button
                        type="button"
                        disabled={uploadingDrawerFile}
                        onClick={() => drawerFileInputRef.current?.click()}
                        className="btn-press n-border n-hover inline-flex items-center gap-1 rounded-[4px] border px-2 py-1 text-[11px] font-medium disabled:opacity-50"
                      >
                        <Upload className="h-3 w-3" />
                        <span>{uploadingDrawerFile ? 'Uploading…' : 'Upload'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveDrawer('none')}
                        className="btn-press n-muted n-hover rounded-[4px] p-1"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 space-y-2 overflow-y-auto p-3">
                    {allFiles.length === 0 ? (
                      <p className="n-muted py-8 text-center text-xs">No files uploaded yet.</p>
                    ) : (
                      allFiles.map((f) => {
                        const editable = isTextEditableFile(f.name, f.mime_type);
                        const linkedPage = f.page_id ? pageTitleMap.get(f.page_id) : undefined;
                        return (
                          <div
                            key={f.id}
                            className="n-card-surface rounded-[4px] p-2.5 text-xs"
                          >
                            <p className="truncate font-medium">{f.name}</p>
                            <p className="n-muted mt-0.5 truncate text-[11px]">
                              {formatFileSize(f.size_bytes)} · {f.mime_type}
                            </p>
                            {linkedPage && (
                              <button
                                type="button"
                                onClick={() => selectPage(linkedPage.id)}
                                className="n-muted mt-1 truncate text-[11px] underline hover:opacity-80"
                              >
                                ↗ {linkedPage.title}
                              </button>
                            )}
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              <a
                                href={`/api/v1/files/${f.id}/download`}
                                download={f.name}
                                className="n-border n-hover rounded-[4px] border px-2 py-0.5 text-[11px] font-medium"
                              >
                                Download
                              </a>
                              {editable && (
                                <button
                                  type="button"
                                  onClick={() => setEditingDrawerFile(f)}
                                  className="n-border n-hover rounded-[4px] border px-2 py-0.5 text-[11px] font-medium"
                                >
                                  Edit
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleDrawerFileDelete(f.id)}
                                className="rounded-[4px] border border-danger/30 px-2 py-0.5 text-[11px] font-medium text-danger-fg hover:bg-danger-subtle"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </aside>
          )}
        </div>
      </div>

      {cmdOpen && (
        <div
          onClick={() => setCmdOpen(false)}
          className="fixed inset-0 z-50 flex items-start justify-center bg-scrim/40 p-4 pt-20"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="n-surface n-border w-full max-w-[540px] overflow-hidden rounded-[8px] border shadow-2xl"
          >
            <div className="n-border flex items-center gap-2.5 border-b px-4 py-3">
              <Search className="n-muted h-4 w-4" />
              <input
                ref={cmdInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search pages, blocks, files or run an action…"
                className="flex-1 bg-transparent text-[14px] outline-none"
              />
              <button
                type="button"
                onClick={() => setCmdOpen(false)}
                className="n-border n-muted rounded-[3px] border px-1.5 py-0.5 font-mono text-[10px]"
              >
                ESC
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto p-2 text-[13px]">
              {searching ? (
                <p className="n-muted py-6 text-center text-xs">Searching…</p>
              ) : searchQuery.trim() && searchResults ? (
                <div className="space-y-2">
                  {searchResults.pages.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        selectPage(p.id);
                        setSearchQuery('');
                      }}
                      className="n-hover flex w-full items-center gap-2 rounded-[4px] px-2.5 py-1.5 text-left"
                    >
                      <span>{p.icon || '📄'}</span>
                      <span className="truncate font-medium">{p.title}</span>
                    </button>
                  ))}
                  {searchResults.blocks.slice(0, 6).map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        selectPage(b.page_id);
                        setSearchQuery('');
                      }}
                      className="n-hover w-full rounded-[4px] px-2.5 py-1.5 text-left"
                    >
                      <p className="truncate">{extractBlockSnippet(b)}</p>
                      <p className="n-muted truncate text-[11px]">
                        in {pageTitleMap.get(b.page_id)?.title ?? 'Page'}
                      </p>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="space-y-0.5">
                  {pages
                    .filter((p) => !p.is_template && !p.archived)
                    .slice(0, 6)
                    .map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => selectPage(p.id)}
                        className="n-hover flex w-full items-center gap-2 rounded-[4px] px-2.5 py-1.5 text-left"
                      >
                        <span>{p.icon || '📄'}</span>
                        <span className="truncate font-medium">{p.title}</span>
                      </button>
                    ))}
                  <div className="n-border my-1.5 border-t" />
                  <button
                    type="button"
                    onClick={() => {
                      setCmdOpen(false);
                      void handleCreatePage();
                    }}
                    className="n-hover flex w-full items-center gap-2 rounded-[4px] px-2.5 py-1.5 text-left"
                  >
                    <Plus className="n-muted h-3.5 w-3.5" />
                    <span>New page</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCmdOpen(false);
                      setNotionImportOpen(true);
                    }}
                    className="n-hover flex w-full items-center gap-2 rounded-[4px] px-2.5 py-1.5 text-left"
                  >
                    <Download className="n-muted h-3.5 w-3.5" />
                    <span>Import from Notion (.zip)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCmdOpen(false);
                      void openApiKeysModal('keys');
                    }}
                    className="n-hover flex w-full items-center gap-2 rounded-[4px] px-2.5 py-1.5 text-left"
                  >
                    <Settings className="n-muted h-3.5 w-3.5" />
                    <span>Settings &amp; MCP (API Keys / OAuth 2.1)</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {editingDrawerFile && (
        <TextFileEditorModal
          file={editingDrawerFile}
          onClose={() => setEditingDrawerFile(null)}
          onSaved={(updated) => {
            setAllFiles((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
            setActivePageFiles((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
          }}
        />
      )}

      {keysModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Settings and MCP"
          className="anim-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-scrim/40 p-4"
        >
          <div className="anim-modal-in n-surface n-border flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-[8px] border shadow-2xl">
            <div className="n-border flex items-center justify-between border-b px-5 py-3">
              <div>
                <h2 className="text-[14px] font-semibold">Settings &amp; AI Agent Access</h2>
                <p className="n-muted text-[11.5px]">
                  {userEmail} · v{process.env.NEXT_PUBLIC_APP_VERSION ?? '1.0.0'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setKeysModalOpen(false)}
                className="btn-press n-muted n-hover rounded-[4px] p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="n-border flex gap-4 border-b px-5">
              {(
                [
                  { id: 'keys', label: 'API Keys', icon: KeyRound },
                  { id: 'oauth', label: 'OAuth 2.1 Clients', icon: Lock },
                  { id: 'snippets', label: 'MCP & REST', icon: Terminal },
                  { id: 'password', label: 'Password', icon: Settings },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = settingsTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSettingsTab(t.id)}
                    className={`relative inline-flex items-center gap-1.5 py-2.5 text-[13px] ${
                      active ? 'font-medium' : 'n-muted'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{t.label}</span>
                    {active && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-current" />}
                  </button>
                );
              })}
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              {settingsTab === 'keys' && (
                <>
                  <form onSubmit={(e) => void handleCreateApiKey(e)} className="flex gap-2">
                    <input
                      type="text"
                      value={newKeyName}
                      onChange={(e) => setNewKeyName(e.target.value)}
                      placeholder="Key label (e.g. Claude Desktop MCP)"
                      required
                      className="n-border min-w-0 flex-1 rounded-[4px] border bg-transparent px-3 py-1.5 text-sm outline-none focus:border-accent"
                    />
                    <button
                      type="submit"
                      disabled={keysLoading || !newKeyName.trim()}
                      className="btn-press rounded-[4px] bg-accent px-4 py-1.5 text-xs font-medium text-on-accent hover:bg-accent-hover disabled:opacity-50"
                    >
                      Create key
                    </button>
                  </form>

                  {createdRawKey && (
                    <div className="rounded-[4px] border border-warning-line bg-warning-subtle p-3 text-fg">
                      <p className="text-xs font-semibold text-warning">
                        Copy your new API key now — it will not be shown again:
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <code className="min-w-0 flex-1 overflow-x-auto rounded border border-warning-line bg-surface px-2.5 py-1.5 font-mono text-xs">
                          {createdRawKey}
                        </code>
                        <button
                          type="button"
                          onClick={() => void copyToClipboard(createdRawKey, 'key')}
                          className="btn-press inline-flex shrink-0 items-center gap-1 rounded bg-fg px-3 py-1.5 text-xs font-medium text-bg"
                        >
                          {copiedLabel === 'key' ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{copiedLabel === 'key' ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {keysLoading && apiKeys.length === 0 ? (
                    <p className="n-muted">Loading keys…</p>
                  ) : apiKeys.length === 0 ? (
                    <p className="n-muted">No API keys created yet.</p>
                  ) : (
                    <div className="n-border divide-y rounded-[4px] border">
                      {apiKeys.map((k) => (
                        <div key={k.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                          <div className="min-w-0">
                            <p className="font-medium">{k.name}</p>
                            <p className="n-muted text-[11px]">
                              <span className="font-mono">{k.key_prefix}…</span> · Created{' '}
                              {new Date(k.created_at).toLocaleDateString()}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleRevokeApiKey(k.id)}
                            className="btn-press inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-danger/30 px-2.5 py-1 text-[11px] font-medium text-danger-fg hover:bg-danger-subtle"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Revoke</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {settingsTab === 'oauth' && (
                <>
                  <div className="n-border space-y-1.5 rounded-[4px] border p-2.5 text-[11.5px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="n-muted truncate">
                        <strong className="text-fg">MCP URL (Claude / AGY):</strong>{' '}
                        <code className="font-mono">{origin}/api/mcp</code>
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(`${origin}/api/mcp`, 'mcp_url')}
                        className="btn-press n-border n-hover inline-flex shrink-0 items-center gap-1 rounded-[4px] border px-2 py-0.5 text-[11px]"
                      >
                        {copiedLabel === 'mcp_url' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedLabel === 'mcp_url' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="n-muted truncate">
                        <strong className="text-fg">MCP URL (Gemini Web):</strong>{' '}
                        <code className="font-mono">{origin}/api/mcp/gemini</code>
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(`${origin}/api/mcp/gemini`, 'mcp_gemini_url')}
                        className="btn-press n-border n-hover inline-flex shrink-0 items-center gap-1 rounded-[4px] border px-2 py-0.5 text-[11px]"
                      >
                        {copiedLabel === 'mcp_gemini_url' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedLabel === 'mcp_gemini_url' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="n-muted text-[11px]">
                      OAuth Discovery (metadata only): <code className="font-mono">{origin}/.well-known/oauth-protected-resource</code>
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setOauthError(null);
                          setNewOAuthName((prev) => prev.trim() || 'Gemini Web');
                          setNewOAuthRedirects(
                            'https://vertexaisearch.cloud.google.com/*, https://oauth-redirect.googleusercontent.com/r/*, https://oauth-redirect-sandbox.googleusercontent.com/r/*, https://gemini.google.com/*'
                          );
                        }}
                        className="btn-press n-border n-hover rounded-[4px] border px-2 py-1 text-[11px] font-medium"
                      >
                        Use Gemini Web preset
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOauthError(null);
                          setNewOAuthName((prev) => prev.trim() || 'Claude & Antigravity');
                          setNewOAuthRedirects(
                            'https://claude.ai/api/mcp/auth_callback, https://claude.com/api/mcp/auth_callback, http://localhost/*, http://127.0.0.1/*'
                          );
                        }}
                        className="btn-press n-border n-hover rounded-[4px] border px-2 py-1 text-[11px] font-medium"
                      >
                        Use Claude / AGY preset
                      </button>
                    </div>
                  </div>
                  <form
                    onSubmit={(e) => void handleCreateOAuthClient(e)}
                    className="grid grid-cols-1 gap-2 sm:grid-cols-3"
                  >
                    <input
                      type="text"
                      value={newOAuthName}
                      onChange={(e) => setNewOAuthName(e.target.value)}
                      placeholder="Client name (e.g. Claude Web)"
                      required
                      className="n-border rounded-[4px] border bg-transparent px-3 py-1.5 text-xs outline-none focus:border-accent"
                    />
                    <input
                      type="text"
                      value={newOAuthRedirects}
                      onChange={(e) => setNewOAuthRedirects(e.target.value)}
                      placeholder="Redirect URIs (comma-separated)"
                      className="n-border rounded-[4px] border bg-transparent px-3 py-1.5 text-xs outline-none focus:border-accent"
                    />
                    <button
                      type="submit"
                      disabled={keysLoading || !newOAuthName.trim()}
                      className="btn-press rounded-[4px] bg-accent px-3 py-1.5 text-xs font-medium text-on-accent hover:bg-accent-hover disabled:opacity-50"
                    >
                      Create OAuth Client
                    </button>
                  </form>

                  {oauthError && (
                    <p className="rounded-[4px] border border-danger/30 bg-danger-subtle px-3 py-2 text-xs text-danger-fg">
                      {oauthError}
                    </p>
                  )}

                  {createdOAuthCreds && (
                    <div className="space-y-2 rounded-[4px] border border-warning-line bg-warning-subtle p-3 text-xs text-fg">
                      <p className="font-semibold text-warning">
                        Copy your OAuth credentials now — the secret will not be shown again:
                      </p>
                      <div className="flex items-center justify-between gap-2">
                        <code className="truncate font-mono text-[11px]">
                          client_id: {createdOAuthCreds.client_id}
                        </code>
                        <button
                          type="button"
                          onClick={() => void copyToClipboard(createdOAuthCreds.client_id, 'oauth_id')}
                          className="btn-press inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-warning-line bg-surface px-2 py-0.5 text-[11px] font-medium hover:bg-warning/15"
                        >
                          {copiedLabel === 'oauth_id' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          <span>{copiedLabel === 'oauth_id' ? 'Copied' : 'Copy ID'}</span>
                        </button>
                      </div>
                      {createdOAuthCreds.client_secret && (
                        <div className="flex items-center justify-between gap-2">
                          <code className="truncate font-mono text-[11px]">
                            client_secret: {createdOAuthCreds.client_secret}
                          </code>
                          <button
                            type="button"
                            onClick={() =>
                              void copyToClipboard(createdOAuthCreds.client_secret!, 'oauth_secret')
                            }
                            className="btn-press inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-warning-line bg-surface px-2 py-0.5 text-[11px] font-medium hover:bg-warning/15"
                          >
                            {copiedLabel === 'oauth_secret' ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>{copiedLabel === 'oauth_secret' ? 'Copied' : 'Copy Secret'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {oauthClients.length > 0 && (
                    <div className="n-border divide-y rounded-[4px] border">
                      {oauthClients.map((c) => (
                        <div key={c.id} className="flex items-center justify-between gap-3 px-3 py-2">
                          <div className="min-w-0">
                            <p className="font-medium">{c.name}</p>
                            <p className="n-muted truncate font-mono text-[11px]">{c.client_id}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleRevokeOAuthClient(c.id)}
                            className="btn-press inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-danger/30 px-2.5 py-1 text-[11px] font-medium text-danger-fg hover:bg-danger-subtle"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Revoke</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {settingsTab === 'snippets' && (
                <div className="space-y-4">
                  <div className="n-border n-muted space-y-1 rounded-[4px] border p-3 text-[11.5px]">
                    <p>
                      <strong className="text-fg">Claude / Antigravity MCP URL:</strong>{' '}
                      <code className="font-mono">{origin}/api/mcp</code>{' '}
                      (alias: <code className="font-mono">{origin}/mcp</code>)
                    </p>
                    <p>
                      <strong className="text-fg">Gemini Web MCP URL:</strong>{' '}
                      <code className="font-mono">{origin}/api/mcp/gemini</code>{' '}
                      (atau <code className="font-mono">{origin}/api/mcp</code> dgn OAuth client bernama &ldquo;Gemini Web&rdquo;)
                    </p>
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="font-semibold">Streamable HTTP MCP Config (`/api/mcp`)</span>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(mcpSnippet, 'mcp')}
                        className="n-muted inline-flex items-center gap-1 font-medium hover:opacity-80"
                      >
                        {copiedLabel === 'mcp' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedLabel === 'mcp' ? 'Copied' : 'Copy JSON'}</span>
                      </button>
                    </div>
                    <pre className="overflow-x-auto rounded-[4px] bg-code p-3 font-mono text-[11px] text-code-fg">
                      {mcpSnippet}
                    </pre>
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="font-semibold">REST OpenAPI (`/api/v1/openapi.json`)</span>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(restSnippet, 'rest')}
                        className="n-muted inline-flex items-center gap-1 font-medium hover:opacity-80"
                      >
                        {copiedLabel === 'rest' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedLabel === 'rest' ? 'Copied' : 'Copy curl'}</span>
                      </button>
                    </div>
                    <pre className="overflow-x-auto rounded-[4px] bg-code p-3 font-mono text-[11px] text-code-fg">
                      {restSnippet}
                    </pre>
                  </div>
                </div>
              )}

              {settingsTab === 'password' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setPasswordError(null);
                    setPasswordSuccess(false);
                    if (newPassword.length < 8) {
                      setPasswordError('Password must be at least 8 characters.');
                      return;
                    }
                    if (newPassword !== confirmPassword) {
                      setPasswordError('Passwords do not match.');
                      return;
                    }
                    setPasswordSaving(true);
                    try {
                      const supabase = getBrowserClient();
                      const { error } = await supabase.auth.updateUser({ password: newPassword });
                      if (error) {
                        setPasswordError(error.message);
                        return;
                      }
                      setPasswordSuccess(true);
                      setNewPassword('');
                      setConfirmPassword('');
                    } catch (err) {
                      setPasswordError(err instanceof Error ? err.message : 'Failed to update password');
                    } finally {
                      setPasswordSaving(false);
                    }
                  }}
                  className="max-w-sm space-y-3"
                >
                  <div>
                    <label className="mb-1 block text-xs font-medium">New password</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className="n-border w-full rounded-[4px] border bg-transparent px-3 py-2 text-sm outline-none focus:border-accent"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium">Confirm new password</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repeat new password"
                      className="n-border w-full rounded-[4px] border bg-transparent px-3 py-2 text-sm outline-none focus:border-accent"
                    />
                  </div>
                  {passwordError && (
                    <p className="rounded bg-danger-subtle px-3 py-2 text-xs text-danger-fg">{passwordError}</p>
                  )}
                  {passwordSuccess && (
                    <p className="rounded bg-success-subtle px-3 py-2 text-xs text-success">
                      Password updated. You can use it next time you sign in.
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={passwordSaving}
                    className="btn-press rounded-[4px] bg-accent px-4 py-2 text-xs font-medium text-on-accent hover:bg-accent-hover disabled:opacity-50"
                  >
                    {passwordSaving ? 'Updating…' : 'Update password'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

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
    </div>
  );
}
