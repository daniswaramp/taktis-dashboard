'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getBrowserClient } from '@/lib/supabase-browser';
import {
  isTextEditableFile,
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
    if (parentNode && parentId !== node.page.id) {
      parentNode.children.push(node);
    } else {
      roots.push(node);
    }
  }

  return roots;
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
    <main className="flex min-h-screen items-center justify-center bg-neutral-50 p-6">
      <div className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-8 shadow-sm">
        <img
          src="/taktis-logo.svg"
          alt="Taktis"
          className="h-7 w-auto"
        />
        <h1 className="mt-2 text-xl font-semibold text-neutral-900">
          Access denied
        </h1>
        <p className="mt-2 text-sm text-neutral-600">
          Access denied: email{email ? ` (${email})` : ''} is not in the workspace allowlist.
        </p>
        <button
          type="button"
          disabled={signingOut}
          onClick={() => void handleSignOut()}
          className="mt-6 w-full rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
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

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [searching, setSearching] = useState(false);

  const [activeDrawer, setActiveDrawer] = useState<'none' | 'reminders' | 'files'>('none');
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [showCompletedReminders, setShowCompletedReminders] = useState(false);
  const [allFiles, setAllFiles] = useState<FileRecord[]>([]);
  const [editingDrawerFile, setEditingDrawerFile] = useState<FileRecord | null>(null);
  const [uploadingDrawerFile, setUploadingDrawerFile] = useState(false);

  const [keysModalOpen, setKeysModalOpen] = useState(false);
  const [notionImportOpen, setNotionImportOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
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
  const [newKeyName, setNewKeyName] = useState('');
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const [keysLoading, setKeysLoading] = useState(false);
  const [origin, setOrigin] = useState('https://your-workspace.vercel.app');

  const [shellError, setShellError] = useState<string | null>(null);

  const activePageIdRef = useRef<string | null>(null);
  activePageIdRef.current = activePageId;
  const dirtyBlockIdsRef = useRef<Set<string>>(new Set());
  const activeEditingBlockIdRef = useRef<string | null>(null);
  const dirtyPageMetaRef = useRef(false);

  const drawerFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setOrigin(window.location.origin);
    }
  }, []);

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

  const loadReminders = useCallback(async (includeCompleted = showCompletedReminders) => {
    const query = includeCompleted ? '' : '?completed=false';
    const res = await fetch(`/api/v1/reminders${query}`);
    if (!res.ok) return;
    const data = (await res.json()) as { reminders: ReminderItem[] };
    setReminders(data.reminders);
  }, [showCompletedReminders]);

  const loadAllFiles = useCallback(async () => {
    const res = await fetch('/api/v1/files');
    if (!res.ok) return;
    const data = (await res.json()) as { files: FileRecord[] };
    setAllFiles(data.files);
  }, []);

  const loadPageDetail = useCallback(async (pageId: string, silent = false) => {
    if (!silent) setLoadingPage(true);
    try {
      const res = await fetch(`/api/v1/pages/${pageId}`);
      if (res.status === 404) {
        if (activePageIdRef.current === pageId) {
          setActivePage(null);
          setActiveBlocks([]);
          setActivePageFiles([]);
        }
        return;
      }
      if (!res.ok) {
        throw new Error('Failed to load page');
      }
      const data = (await res.json()) as {
        page: Page;
        blocks: Block[];
        files: FileRecord[];
      };

      if (activePageIdRef.current !== pageId) return;

      setActivePage((prev) => {
        if (prev && prev.id === data.page.id && dirtyPageMetaRef.current) {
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
    } catch (err) {
      if (!silent) {
        setShellError(err instanceof Error ? err.message : 'Failed to load page');
      }
    } finally {
      if (!silent) setLoadingPage(false);
    }
  }, []);

  const selectPage = useCallback(
    (pageId: string) => {
      setActivePageId(pageId);
      setMobileSidebarOpen(false);
      setSearchResults(null);
      dirtyBlockIdsRef.current.clear();
      activeEditingBlockIdRef.current = null;
      dirtyPageMetaRef.current = false;
      void loadPageDetail(pageId);
    },
    [loadPageDetail]
  );

  // Initial workspace load.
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

  // Expand ancestor nodes whenever active page changes.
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

  // Debounced workspace search.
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
    }, 250);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Supabase Realtime sync without non-PK column filters on DELETE.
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
            const fallback = freshPages.find((p) => !p.is_template && !p.archived) ?? null;
            setActivePageId(fallback ? fallback.id : null);
            if (fallback) {
              void loadPageDetail(fallback.id);
            } else {
              setActivePage(null);
              setActiveBlocks([]);
              setActivePageFiles([]);
            }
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
          // Under default REPLICA IDENTITY, DELETE only sends old.id (not page_id).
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

  const handleDeletePage = async (pageId: string) => {
    try {
      const res = await fetch(`/api/v1/pages/${pageId}`, { method: 'DELETE' });
      if (!res.ok) {
        throw new Error('Failed to delete page');
      }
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
      setShellError(err instanceof Error ? err.message : 'Failed to delete page');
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

    // Optimistic update in drawer and active page if currently open.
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

  const openApiKeysModal = async () => {
    setKeysModalOpen(true);
    setCreatedRawKey(null);
    setCreatedOAuthCreds(null);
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
      }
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
          className={`group flex items-center gap-1 rounded-md pr-1.5 py-1 text-sm transition-colors ${
            isActive
              ? 'bg-neutral-200/80 font-medium text-neutral-900'
              : 'text-neutral-700 hover:bg-neutral-200/50'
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
              className="flex h-5 w-4 shrink-0 items-center justify-center rounded text-[10px] text-neutral-400 hover:bg-neutral-300/50 hover:text-neutral-700"
            >
              {isExpanded ? '▾' : '▸'}
            </button>
          ) : (
            <span className="inline-block w-4 shrink-0" />
          )}

          <button
            type="button"
            onClick={() => selectPage(node.page.id)}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          >
            <span className="shrink-0 text-xs">{node.page.icon || '📄'}</span>
            <span className="truncate">{node.page.title || 'Untitled'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCreatePage({ parentId: node.page.id })}
            title="Add sub-page"
            aria-label={`Add sub-page under ${node.page.title}`}
            className="shrink-0 rounded px-1 text-xs text-neutral-400 opacity-0 hover:bg-neutral-300/60 hover:text-neutral-800 group-hover:opacity-100 focus:opacity-100"
          >
            +
          </button>
        </div>

        {hasChildren && isExpanded && (
          <div>{node.children.map((child) => renderPageNode(child, depth + 1))}</div>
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
    <div className="flex h-screen overflow-hidden bg-white text-neutral-900">
      {/* Mobile backdrop */}
      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-black/25 md:hidden"
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 shrink-0 flex-col border-r border-neutral-200 bg-neutral-50 transition-transform md:static md:translate-x-0 ${
          mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Workspace header */}
        <div className="border-b border-neutral-200 px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <img
                src="/taktis-logo.svg"
                alt="Taktis"
                className="h-6 w-auto"
              />
              <p className="mt-1 truncate text-[11px] text-neutral-500">{userEmail}</p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setNotionImportOpen(true)}
                className="rounded border border-neutral-200 bg-white px-2 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100"
                title="Import from Notion (.zip)"
              >
                Import
              </button>
              <button
                type="button"
                onClick={() => void openApiKeysModal()}
                className="rounded border border-neutral-200 bg-white px-2 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100"
              >
                API Keys
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewPassword('');
                  setConfirmPassword('');
                  setPasswordError(null);
                  setPasswordSuccess(false);
                  setPasswordModalOpen(true);
                }}
                className="rounded border border-neutral-200 bg-white px-2 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100"
              >
                Password
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="rounded border border-neutral-200 bg-white px-2 py-1 text-[11px] font-medium text-neutral-600 hover:bg-neutral-100"
              >
                Sign out
              </button>
            </div>
          </div>

          {/* Search */}
          <div className="relative mt-2.5">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search pages, blocks, files…"
              aria-label="Search workspace"
              className="w-full rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 text-xs text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-neutral-400"
            />
            {searchQuery.trim() !== '' && (
              <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-lg border border-neutral-200 bg-white p-2 shadow-lg">
                {searching ? (
                  <p className="py-3 text-center text-xs text-neutral-400">Searching…</p>
                ) : searchResults &&
                  searchResults.pages.length === 0 &&
                  searchResults.blocks.length === 0 &&
                  searchResults.files.length === 0 ? (
                  <p className="py-3 text-center text-xs text-neutral-400">No matches found</p>
                ) : (
                  <div className="space-y-2 text-xs">
                    {searchResults && searchResults.pages.length > 0 && (
                      <div>
                        <p className="px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                          Pages
                        </p>
                        {searchResults.pages.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              selectPage(p.id);
                              setSearchQuery('');
                            }}
                            className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-neutral-800 hover:bg-neutral-100"
                          >
                            <span>{p.icon || '📄'}</span>
                            <span className="truncate font-medium">{p.title}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {searchResults && searchResults.blocks.length > 0 && (
                      <div>
                        <p className="px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                          Blocks
                        </p>
                        {searchResults.blocks.slice(0, 8).map((b) => {
                          const parentPage = pageTitleMap.get(b.page_id);
                          return (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => {
                                selectPage(b.page_id);
                                setSearchQuery('');
                              }}
                              className="w-full rounded px-1.5 py-1 text-left hover:bg-neutral-100"
                            >
                              <p className="truncate text-neutral-800">{extractBlockSnippet(b)}</p>
                              <p className="truncate text-[10px] text-neutral-400">
                                in {parentPage?.title ?? 'Page'}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {searchResults && searchResults.files.length > 0 && (
                      <div>
                        <p className="px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                          Files
                        </p>
                        {searchResults.files.map((f) => (
                          <div
                            key={f.id}
                            className="flex items-center justify-between gap-1 rounded px-1.5 py-1 hover:bg-neutral-100"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                if (f.page_id) {
                                  selectPage(f.page_id);
                                  setSearchQuery('');
                                } else {
                                  setActiveDrawer('files');
                                  setSearchQuery('');
                                }
                              }}
                              className="min-w-0 flex-1 truncate text-left text-neutral-800"
                            >
                              📎 {f.name}
                            </button>
                            <a
                              href={`/api/v1/files/${f.id}/download`}
                              download={f.name}
                              className="shrink-0 text-[10px] text-neutral-500 hover:underline"
                            >
                              Get
                            </a>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Drawer toggles */}
          <div className="mt-2.5 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                const next = activeDrawer === 'reminders' ? 'none' : 'reminders';
                setActiveDrawer(next);
                if (next === 'reminders') void loadReminders();
              }}
              className={`flex items-center justify-between rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                activeDrawer === 'reminders'
                  ? 'border-neutral-900 bg-neutral-900 text-white'
                  : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100'
              }`}
            >
              <span>Reminders</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                  activeDrawer === 'reminders'
                    ? 'bg-white/20 text-white'
                    : overdueReminderCount > 0
                      ? 'bg-red-100 text-red-700'
                      : 'bg-neutral-100 text-neutral-600'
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
              className={`flex items-center justify-between rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                activeDrawer === 'files'
                  ? 'border-neutral-900 bg-neutral-900 text-white'
                  : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100'
              }`}
            >
              <span>Files</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                  activeDrawer === 'files'
                    ? 'bg-white/20 text-white'
                    : 'bg-neutral-100 text-neutral-600'
                }`}
              >
                {allFiles.length}
              </span>
            </button>
          </div>
        </div>

        {/* Scrollable tree / templates */}
        <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
          {/* Pages */}
          <section>
            <div className="mb-1 flex items-center justify-between px-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                Pages
              </span>
              <button
                type="button"
                onClick={() => void handleCreatePage()}
                className="rounded px-1.5 py-0.5 text-xs font-medium text-neutral-600 hover:bg-neutral-200/70 hover:text-neutral-900"
              >
                + New Page
              </button>
            </div>

            {loadingInitial ? (
              <p className="px-2 py-2 text-xs text-neutral-400">Loading pages…</p>
            ) : pageTree.length === 0 ? (
              <p className="px-2 py-2 text-xs text-neutral-400">No pages yet.</p>
            ) : (
              <div className="space-y-0.5">{pageTree.map((node) => renderPageNode(node, 0))}</div>
            )}
          </section>

          {/* Templates */}
          <section>
            <div className="mb-1 flex items-center justify-between px-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                Templates
              </span>
              <button
                type="button"
                onClick={() => void handleCreatePage({ isTemplate: true })}
                className="rounded px-1.5 py-0.5 text-xs font-medium text-neutral-600 hover:bg-neutral-200/70 hover:text-neutral-900"
              >
                + New Template
              </button>
            </div>

            {templates.length === 0 ? (
              <p className="px-2 py-1 text-xs text-neutral-400">No templates yet.</p>
            ) : (
              <div className="space-y-0.5">
                {templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className={`flex items-center justify-between gap-1.5 rounded-md px-2 py-1 text-sm ${
                      activePageId === tpl.id
                        ? 'bg-neutral-200/80 font-medium text-neutral-900'
                        : 'text-neutral-700 hover:bg-neutral-200/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => selectPage(tpl.id)}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                    >
                      <span className="shrink-0 text-xs">{tpl.icon || '📋'}</span>
                      <span className="truncate">{tpl.title}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUseTemplate(tpl.id)}
                      className="shrink-0 rounded border border-neutral-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100"
                    >
                      Use
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Mobile header */}
        <header className="flex items-center justify-between border-b border-neutral-200 px-4 py-2.5 md:hidden">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Open sidebar"
            className="rounded border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700"
          >
            ☰ Menu
          </button>
          <span className="truncate px-3 text-sm font-medium text-neutral-800">
            {activePage ? activePage.title : 'Taktis'}
          </span>
          <button
            type="button"
            onClick={() => void handleCreatePage()}
            className="rounded border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-700"
          >
            +
          </button>
        </header>

        {shellError && (
          <div className="flex items-center justify-between border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">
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
          {/* Page Editor Canvas */}
          <main className="flex-1 overflow-y-auto bg-white">
            {loadingInitial || loadingPage ? (
              <div className="flex h-full items-center justify-center text-sm text-neutral-400">
                Loading…
              </div>
            ) : activePage ? (
              <PageEditor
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
            ) : (
              <div className="flex h-full flex-col items-center justify-center p-8 text-center">
                <p className="text-base font-medium text-neutral-800">
                  Your workspace is empty
                </p>
                <p className="mt-1 text-sm text-neutral-500">
                  Create your first page to start taking notes, managing boards, and uploading files.
                </p>
                <button
                  type="button"
                  onClick={() => void handleCreatePage()}
                  className="mt-4 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800"
                >
                  + Create first page
                </button>
              </div>
            )}
          </main>

          {/* Right Drawer: Reminders or Files */}
          {activeDrawer !== 'none' && (
            <aside className="flex w-80 shrink-0 flex-col border-l border-neutral-200 bg-neutral-50">
              {activeDrawer === 'reminders' ? (
                <>
                  <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3">
                    <div>
                      <h2 className="text-sm font-semibold text-neutral-900">Reminders</h2>
                      <p className="text-[11px] text-neutral-500">
                        {incompleteReminderCount} open
                        {overdueReminderCount > 0 ? ` · ${overdueReminderCount} overdue` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1 text-[11px] text-neutral-600">
                        <input
                          type="checkbox"
                          checked={showCompletedReminders}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setShowCompletedReminders(next);
                            void loadReminders(next);
                          }}
                          className="accent-neutral-900"
                        />
                        Done
                      </label>
                      <button
                        type="button"
                        onClick={() => setActiveDrawer('none')}
                        className="rounded px-1.5 py-0.5 text-sm text-neutral-400 hover:bg-neutral-200 hover:text-neutral-800"
                      >
                        ×
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto p-3 space-y-2">
                    {reminders.length === 0 ? (
                      <p className="py-8 text-center text-xs text-neutral-400">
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
                            className="rounded-lg border border-neutral-200 bg-white p-2.5 text-xs"
                          >
                            <div className="flex items-start gap-2">
                              <input
                                type="checkbox"
                                checked={r.content.completed}
                                onChange={() => void handleToggleReminder(r)}
                                aria-label={`Mark ${r.content.title || 'reminder'} completed`}
                                className="mt-0.5 h-3.5 w-3.5 rounded accent-neutral-900"
                              />
                              <div className="min-w-0 flex-1">
                                <p
                                  className={`font-medium ${
                                    r.content.completed
                                      ? 'text-neutral-400 line-through'
                                      : 'text-neutral-900'
                                  }`}
                                >
                                  {r.content.title || 'Untitled reminder'}
                                </p>
                                {r.content.due_at && (
                                  <p
                                    className={`mt-0.5 text-[11px] ${
                                      isOverdue ? 'font-medium text-red-600' : 'text-neutral-500'
                                    }`}
                                  >
                                    {isOverdue ? 'Overdue · ' : ''}
                                    {new Date(r.content.due_at).toLocaleString()}
                                  </p>
                                )}
                                {r.content.note && (
                                  <p className="mt-1 text-[11px] text-neutral-500">
                                    {r.content.note}
                                  </p>
                                )}
                                <button
                                  type="button"
                                  onClick={() => selectPage(r.page_id)}
                                  className="mt-1.5 text-[11px] font-medium text-neutral-600 underline decoration-neutral-300 hover:text-neutral-900"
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
              ) : (
                <>
                  <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3">
                    <div>
                      <h2 className="text-sm font-semibold text-neutral-900">Files</h2>
                      <p className="text-[11px] text-neutral-500">{allFiles.length} stored</p>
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
                        className="rounded border border-neutral-200 bg-white px-2 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-50"
                      >
                        {uploadingDrawerFile ? 'Uploading…' : '+ Upload'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveDrawer('none')}
                        className="rounded px-1.5 py-0.5 text-sm text-neutral-400 hover:bg-neutral-200 hover:text-neutral-800"
                      >
                        ×
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto p-3 space-y-2">
                    {allFiles.length === 0 ? (
                      <p className="py-8 text-center text-xs text-neutral-400">
                        No files uploaded yet.
                      </p>
                    ) : (
                      allFiles.map((f) => {
                        const editable = isTextEditableFile(f.name, f.mime_type);
                        const linkedPage = f.page_id ? pageTitleMap.get(f.page_id) : undefined;
                        return (
                          <div
                            key={f.id}
                            className="rounded-lg border border-neutral-200 bg-white p-2.5 text-xs"
                          >
                            <p className="truncate font-medium text-neutral-900">{f.name}</p>
                            <p className="mt-0.5 truncate text-[11px] text-neutral-500">
                              {formatFileSize(f.size_bytes)} · {f.mime_type}
                            </p>
                            {linkedPage && (
                              <button
                                type="button"
                                onClick={() => selectPage(linkedPage.id)}
                                className="mt-1 truncate text-[11px] text-neutral-600 underline decoration-neutral-300 hover:text-neutral-900"
                              >
                                ↗ {linkedPage.title}
                              </button>
                            )}
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              <a
                                href={`/api/v1/files/${f.id}/download`}
                                download={f.name}
                                className="rounded border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100"
                              >
                                Download
                              </a>
                              {editable && (
                                <button
                                  type="button"
                                  onClick={() => setEditingDrawerFile(f)}
                                  className="rounded border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100"
                                >
                                  Edit
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleDrawerFileDelete(f.id)}
                                className="rounded border border-red-200 bg-white px-2 py-0.5 text-[11px] font-medium text-red-600 hover:bg-red-50"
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

      {/* Inline File Text Editor Modal (from Files drawer) */}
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

      {/* API Keys & Agent Integration Modal */}
      {keysModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="API Keys"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-3.5">
              <div>
                <h2 className="text-base font-semibold text-neutral-900">
                  API Keys &amp; AI Agent Access
                </h2>
                <p className="text-xs text-neutral-500">
                  Generate Bearer tokens (`sb_...`) for REST and Streamable HTTP MCP clients.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setKeysModalOpen(false)}
                className="rounded px-2 py-1 text-sm text-neutral-500 hover:bg-neutral-100"
              >
                ×
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              <form onSubmit={(e) => void handleCreateApiKey(e)} className="flex gap-2">
                <input
                  type="text"
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  placeholder="Key label (e.g. Friend Claude MCP)"
                  required
                  className="min-w-0 flex-1 rounded-lg border border-neutral-200 px-3 py-1.5 text-sm text-neutral-900 outline-none focus:border-neutral-400"
                />
                <button
                  type="submit"
                  disabled={keysLoading || !newKeyName.trim()}
                  className="rounded-lg bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
                >
                  Create key
                </button>
              </form>

              {createdRawKey && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
                  <p className="text-xs font-semibold text-amber-900">
                    Copy your new API key now — it will not be shown again:
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <code className="min-w-0 flex-1 overflow-x-auto rounded border border-amber-200 bg-white px-2.5 py-1.5 font-mono text-xs text-neutral-900">
                      {createdRawKey}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyToClipboard(createdRawKey, 'key')}
                      className="shrink-0 rounded bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800"
                    >
                      {copiedLabel === 'key' ? 'Copied!' : 'Copy'}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-neutral-400">
                  Existing keys
                </h3>
                {keysLoading && apiKeys.length === 0 ? (
                  <p className="text-xs text-neutral-400">Loading keys…</p>
                ) : apiKeys.length === 0 ? (
                  <p className="text-xs text-neutral-400">No API keys created yet.</p>
                ) : (
                  <div className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
                    {apiKeys.map((k) => (
                      <div
                        key={k.id}
                        className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-neutral-900">{k.name}</p>
                          <p className="text-[11px] text-neutral-500">
                            <span className="font-mono">{k.key_prefix}…</span> · Created{' '}
                            {new Date(k.created_at).toLocaleDateString()}
                            {k.last_used_at
                              ? ` · Last used ${new Date(k.last_used_at).toLocaleDateString()}`
                              : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRevokeApiKey(k.id)}
                          className="shrink-0 rounded border border-red-200 px-2.5 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50"
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3 border-t border-neutral-200 pt-4">
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-xs font-semibold text-neutral-800">
                      Streamable HTTP MCP Config (`/api/mcp`)
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyToClipboard(mcpSnippet, 'mcp')}
                      className="text-xs font-medium text-neutral-600 hover:text-neutral-900"
                    >
                      {copiedLabel === 'mcp' ? 'Copied!' : 'Copy JSON'}
                    </button>
                  </div>
                  <pre className="overflow-x-auto rounded-lg bg-neutral-900 p-3 font-mono text-[11px] text-neutral-100">
                    {mcpSnippet}
                  </pre>
                </div>

              <div className="space-y-3 border-t border-neutral-200 pt-4">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                    MCP OAuth 2.1 Clients (`client_id` &amp; `client_secret`)
                  </h3>
                  <p className="mt-0.5 text-[11px] text-neutral-500">
                    Discovery: <code className="font-mono">{origin}/.well-known/oauth-protected-resource</code>
                  </p>
                </div>

                <form onSubmit={(e) => void handleCreateOAuthClient(e)} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    value={newOAuthName}
                    onChange={(e) => setNewOAuthName(e.target.value)}
                    placeholder="Client name (e.g. Claude Web)"
                    required
                    className="rounded-lg border border-neutral-200 px-3 py-1.5 text-xs text-neutral-900 outline-none focus:border-neutral-400"
                  />
                  <input
                    type="text"
                    value={newOAuthRedirects}
                    onChange={(e) => setNewOAuthRedirects(e.target.value)}
                    placeholder="Redirect URIs (comma-separated)"
                    className="rounded-lg border border-neutral-200 px-3 py-1.5 text-xs text-neutral-900 outline-none focus:border-neutral-400"
                  />
                  <button
                    type="submit"
                    disabled={keysLoading || !newOAuthName.trim()}
                    className="rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
                  >
                    Create OAuth Client
                  </button>
                </form>

                {createdOAuthCreds && (
                  <div className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs">
                    <p className="font-semibold text-amber-900">
                      Copy your OAuth credentials now — the secret will not be shown again:
                    </p>
                    <p className="font-mono text-[11px] text-neutral-900">
                      client_id: {createdOAuthCreds.client_id}
                    </p>
                    {createdOAuthCreds.client_secret && (
                      <p className="font-mono text-[11px] text-neutral-900">
                        client_secret: {createdOAuthCreds.client_secret}
                      </p>
                    )}
                  </div>
                )}

                {oauthClients.length > 0 && (
                  <div className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
                    {oauthClients.map((c) => (
                      <div key={c.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-medium text-neutral-900">{c.name}</p>
                          <p className="truncate font-mono text-[11px] text-neutral-500">
                            {c.client_id}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRevokeOAuthClient(c.id)}
                          className="shrink-0 rounded border border-red-200 px-2.5 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50"
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-xs font-semibold text-neutral-800">
                      REST OpenAPI (`/api/v1/openapi.json`)
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyToClipboard(restSnippet, 'rest')}
                      className="text-xs font-medium text-neutral-600 hover:text-neutral-900"
                    >
                      {copiedLabel === 'rest' ? 'Copied!' : 'Copy curl'}
                    </button>
                  </div>
                  <pre className="overflow-x-auto rounded-lg bg-neutral-900 p-3 font-mono text-[11px] text-neutral-100">
                    {restSnippet}
                  </pre>
                </div>
              </div>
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

      {/* Change Password Modal */}
      {passwordModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-xl border border-neutral-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-neutral-200 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-neutral-900">Change password</h3>
                <p className="text-xs text-neutral-500">{userEmail}</p>
              </div>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                className="rounded border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-600 hover:bg-neutral-100"
              >
                Close
              </button>
            </div>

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
              className="mt-4 space-y-3"
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-700">
                  New password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-900 outline-none focus:border-neutral-400"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-700">
                  Confirm new password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat new password"
                  className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-900 outline-none focus:border-neutral-400"
                />
              </div>

              {passwordError && (
                <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">
                  {passwordError}
                </p>
              )}
              {passwordSuccess && (
                <p className="rounded bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                  Password updated. You can use it next time you sign in.
                </p>
              )}

              <button
                type="submit"
                disabled={passwordSaving}
                className="w-full rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
              >
                {passwordSaving ? 'Updating…' : 'Update password'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
