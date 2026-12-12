'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, MessageCircle } from 'lucide-react';
import { PageCover } from '@/components/editor/PageCover';
import { PageIcon, PageIconPicker } from '@/components/PageIconPicker';
import { CommentsDrawer } from '@/components/shell/CommentsDrawer';
import { HomeView } from '@/components/shell/HomeView';
import { InboxPanel, type ReminderItem } from '@/components/shell/InboxPanel';
import { SearchDialog, type SearchFn } from '@/components/shell/SearchDialog';
import { Sidebar } from '@/components/shell/Sidebar';
import { TasksView } from '@/components/shell/TasksView';
import { TopBar } from '@/components/shell/TopBar';
import { useExpandedKeys, useRecentPages, useSidebarLayout } from '@/components/shell/hooks';
import { DEFAULT_COVER_URL } from '@/lib/page-covers';
import type {
  ActivityLogEntry,
  BacklinkItem,
  FileRecord,
  Page,
  PageComment,
  WorkspaceTask,
} from '@/lib/types';

const EMAIL = 'pemilik@taktis.id';
const MEMBERS = ['pemilik@taktis.id', 'rina@taktis.id', 'danis@taktis.id'];
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const dayOffset = (d: number) => {
  const dt = new Date(Date.now() + d * 86_400_000);
  return dt.toISOString().slice(0, 10);
};

function mk(id: string, title: string, icon: string, parent: string | null, position: number, extra: Partial<Page> = {}): Page {
  return {
    id,
    parent_id: parent,
    title,
    icon,
    is_template: false,
    archived: false,
    position,
    created_by: EMAIL,
    created_at: minutesAgo(60 * 24 * 9),
    updated_at: minutesAgo(5),
    ...extra,
  };
}

const MOCK_PAGES: Page[] = [
  mk('p-klien', 'Proyek Klien', '💼', null, 0),
  mk('p-q1', 'Kampanye Q1', '📣', 'p-klien', 0),
  mk('p-brief', 'Brief Kreatif', '✏️', 'p-q1', 0),
  mk('p-laporan', 'Laporan Mingguan', '📊', 'p-q1', 1),
  mk('p-roadmap', 'Roadmap Produk 2027', '🗺️', null, 1, {
    favorited_at: minutesAgo(900),
    favorited_by: EMAIL,
    cover_url: DEFAULT_COVER_URL,
  }),
  mk('p-wiki', 'Wiki Operasional', '📚', null, 2),
  mk('p-tugas', 'Tugas', '✅', null, 3),
  mk('p-rapat', 'Catatan Rapat', '📝', null, 4, { favorited_at: minutesAgo(800), favorited_by: EMAIL }),
  mk('p-tpl', 'Brief Kampanye', '📋', null, 5, { is_template: true }),
];

const MOCK_FILES: FileRecord[] = [
  {
    id: 'f1',
    page_id: 'p-q1',
    block_id: null,
    name: 'brief-kampanye.pdf',
    mime_type: 'application/pdf',
    size_bytes: 482_113,
    storage_path: 'x',
    created_by: EMAIL,
    created_at: minutesAgo(120),
    updated_at: minutesAgo(120),
  },
];

const MOCK_ACTIVITY: ActivityLogEntry[] = [
  { id: 'a1', entity_type: 'page', entity_id: 'p-q1', actor: 'Claude Desktop MCP', action: 'move_page', diff: {}, created_at: minutesAgo(12) },
  { id: 'a2', entity_type: 'page', entity_id: 'p-roadmap', actor: EMAIL, action: 'favorite_page', diff: {}, created_at: minutesAgo(900) },
];

const MOCK_REMINDERS: ReminderItem[] = [
  {
    block_id: 'r1',
    page_id: 'p-q1',
    page_title: 'Kampanye Q1',
    content: { title: 'Kirim laporan ke klien', due_at: new Date(Date.now() + 86_400_000).toISOString(), completed: false },
  },
];

const MOCK_TASKS: WorkspaceTask[] = [
  {
    id: 't1',
    title: 'Finalisasi moodboard bersama klien',
    description: 'Review palet warna dan referensi visual untuk Kampanye Q1.',
    status: 'done',
    priority: 'medium',
    assignee_email: 'rina@taktis.id',
    start_date: dayOffset(-3),
    due_date: dayOffset(-1),
    position: 0,
    tags: ['design', 'klien'],
    linked_page_id: 'p-brief',
    created_by: EMAIL,
    updated_by: EMAIL,
    created_at: minutesAgo(600),
    updated_at: minutesAgo(45),
  },
  {
    id: 't2',
    title: 'Otomasi laporan klien mingguan',
    description: 'Integrasi data dari Laporan Mingguan dan kirim otomatis setiap Jumat.',
    status: 'in_progress',
    priority: 'high',
    assignee_email: 'danis@taktis.id',
    start_date: dayOffset(0),
    due_date: dayOffset(2),
    position: 0,
    tags: ['otomasi', 'mcp'],
    linked_page_id: 'p-roadmap',
    created_by: EMAIL,
    updated_by: EMAIL,
    created_at: minutesAgo(400),
    updated_at: minutesAgo(15),
  },
  {
    id: 't3',
    title: 'Kirim draf copy ke Rina',
    description: 'Pastikan copy tanpa jargon teknis.',
    status: 'todo',
    priority: 'urgent',
    assignee_email: 'pemilik@taktis.id',
    start_date: dayOffset(0),
    due_date: dayOffset(1),
    position: 0,
    tags: ['copywriting'],
    linked_page_id: 'p-q1',
    created_by: EMAIL,
    updated_by: EMAIL,
    created_at: minutesAgo(200),
    updated_at: minutesAgo(10),
  },
  {
    id: 't4',
    title: 'Review hasil uji iklan Q1',
    description: '',
    status: 'review',
    priority: 'low',
    assignee_email: 'rina@taktis.id',
    start_date: null,
    due_date: dayOffset(4),
    position: 0,
    tags: ['ads'],
    linked_page_id: 'p-laporan',
    created_by: EMAIL,
    updated_by: EMAIL,
    created_at: minutesAgo(120),
    updated_at: minutesAgo(5),
  },
];

const MOCK_COMMENTS: PageComment[] = [
  {
    id: 'c1',
    page_id: 'p-roadmap',
    block_id: null,
    author_email: 'rina@taktis.id',
    body: 'Setuju untuk fokus di otomasi laporan klien dulu di Q1.',
    resolved_at: null,
    created_at: minutesAgo(25),
  },
  {
    id: 'c2',
    page_id: 'p-q1',
    block_id: null,
    author_email: 'danis@taktis.id',
    body: 'Sudah update target audiens UMKM ritel.',
    resolved_at: minutesAgo(10),
    created_at: minutesAgo(50),
  },
];

const MOCK_BACKLINKS: Record<string, BacklinkItem[]> = {
  'p-roadmap': [
    { page_id: 'p-q1', page_title: 'Kampanye Q1', page_icon: '📣', block_id: 'b1', snippet: 'Lihat target tahunan di Roadmap Produk 2027' },
    { page_id: 'p-rapat', page_title: 'Catatan Rapat', page_icon: '📝', block_id: 'b2', snippet: 'Pembahasan Tema 1 otomasi laporan' },
  ],
};

const noSearch: SearchFn = async (query) => {
  const q = query.toLowerCase();
  return { pages: MOCK_PAGES.filter((p) => !p.is_template && p.title.toLowerCase().includes(q)), blocks: [], files: [] };
};

/**
 * Dev-only harness rendering the real Sidebar, TopBar, TasksView, PageCover, CommentsDrawer,
 * Search dialog and Inbox with mock data so all 3 mockups and global Tasks can be verified visually.
 */
export function ShellHarness() {
  const layout = useSidebarLayout();
  const { expanded, toggle } = useExpandedKeys();
  const { recentIds, remember } = useRecentPages();
  const [pages, setPages] = useState<Page[]>(MOCK_PAGES);
  const [view, setView] = useState<'home' | 'tasks' | 'page'>('page');
  const [activeId, setActiveId] = useState<string | null>('p-q1');
  const [searchOpen, setSearchOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [backlinksOpen, setBacklinksOpen] = useState(false);
  const [files, setFiles] = useState<FileRecord[]>(MOCK_FILES);
  const [tasks, setTasks] = useState<WorkspaceTask[]>(MOCK_TASKS);
  const [comments, setComments] = useState<PageComment[]>(MOCK_COMMENTS);

  const active = useMemo(() => (view === 'page' ? pages.find((p) => p.id === activeId) ?? null : null), [view, pages, activeId]);
  const pagesById = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages]);
  const pageComments = useMemo(
    () => (active ? comments.filter((c) => c.page_id === active.id) : []),
    [active, comments]
  );
  const pageBacklinks = useMemo(() => (active ? MOCK_BACKLINKS[active.id] ?? [] : []), [active]);

  const select = (id: string) => {
    setView('page');
    setActiveId(id);
    setSearchOpen(false);
    setInboxOpen(false);
    setCommentsOpen(false);
    setBacklinksOpen(false);
    remember(id);
  };
  const patch = (id: string, change: Partial<Page>) =>
    setPages((prev) => prev.map((p) => (p.id === id ? { ...p, ...change } : p)));
  const favorite = (id: string, fav: boolean) =>
    patch(id, { favorited_at: fav ? new Date().toISOString() : null, favorited_by: fav ? EMAIL : null });
  const addPage = (parentId: string | null) => {
    const id = `p-new-${pages.length}`;
    setPages((prev) => [...prev, mk(id, 'Untitled', '', parentId, prev.length)]);
    select(id);
  };
  const noop = () => {};

  const { toggleCollapsed } = layout;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'k' || key === 'p') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.key === '\\') {
        e.preventDefault();
        toggleCollapsed();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleCollapsed]);

  const pageSettings = active?.page_settings ?? {};
  const fontClass =
    pageSettings.font === 'serif'
      ? 'font-serif'
      : pageSettings.font === 'mono'
        ? 'font-mono'
        : 'font-sans';

  return (
    <div className="flex h-screen overflow-hidden bg-bg text-fg">
      <Sidebar
        layout={layout}
        userEmail={EMAIL}
        loading={false}
        pages={pages}
        activePageId={view === 'page' ? activeId : null}
        homeActive={view === 'home'}
        tasksActive={view === 'tasks'}
        openTasksCount={tasks.filter((t) => t.status !== 'done').length}
        inboxOpen={inboxOpen}
        inboxCount={1}
        expanded={expanded}
        onToggleExpanded={toggle}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenHome={() => {
          setView('home');
          setActiveId(null);
        }}
        onOpenTasks={() => {
          setView('tasks');
          setActiveId(null);
          setInboxOpen(false);
        }}
        onToggleInbox={() => setInboxOpen((v) => !v)}
        onOpenSettings={noop}
        onImportFromNotion={noop}
        onSignOut={noop}
        onNewPage={() => addPage(null)}
        onSelectPage={select}
        onAddSubpage={addPage}
        onToggleFavorite={favorite}
        onRenamePage={(id, title) => patch(id, { title })}
        onTrashPage={(id) => setPages((prev) => prev.filter((p) => p.id !== id))}
        onBulkTrash={async (ids) => setPages((prev) => prev.filter((p) => !ids.includes(p.id)))}
        onCreateTemplate={noop}
        onUseTemplate={noop}
        onTrashOpenPage={select}
        onTrashRestored={noop}
        onTrashPurged={noop}
      />
      {inboxOpen && (
        <InboxPanel
          left={layout.collapsed ? 0 : layout.width}
          activity={MOCK_ACTIVITY}
          reminders={MOCK_REMINDERS}
          showCompleted={false}
          onShowCompletedChange={noop}
          pagesById={pagesById}
          onToggleReminder={noop}
          onOpenPage={select}
          onClose={() => setInboxOpen(false)}
          onRefresh={noop}
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar
          page={active}
          pages={pages}
          sidebarCollapsed={layout.collapsed}
          onExpandSidebar={() => layout.setCollapsed(false)}
          onOpenMobileSidebar={() => layout.setMobileOpen(true)}
          onOpenSearch={() => setSearchOpen(true)}
          onSelectPage={select}
          onShare={noop}
          onToggleFavorite={favorite}
          onCopyLink={noop}
          onAddSubpage={addPage}
          onImportFromNotion={noop}
          onTrashPage={(id) => setPages((prev) => prev.filter((p) => p.id !== id))}
          onDuplicatePage={(id) => {
            const src = pagesById.get(id);
            if (!src) return;
            const copyId = `p-copy-${pages.length}`;
            setPages((prev) => [...prev, { ...src, id: copyId, title: `${src.title} (Copy)` }]);
            select(copyId);
          }}
          onMovePage={(id, parentId) => patch(id, { parent_id: parentId })}
          onExportPage={noop}
          onToggleComments={() => setCommentsOpen((v) => !v)}
          openCommentsCount={pageComments.filter((c) => !c.resolved_at).length}
          wordCount={1284}
          sectionLabel={view === 'tasks' ? 'Tasks' : undefined}
          onUpdatePageSettings={(id, settings) => patch(id, { page_settings: settings })}
          activityLoader={async () => MOCK_ACTIVITY}
        />
        <main className="min-h-0 flex-1 overflow-y-auto">
          {view === 'tasks' ? (
            <TasksView
              tasks={tasks}
              pages={pages}
              members={MEMBERS}
              onCreateTask={async (input) => {
                const now = new Date().toISOString();
                const created: WorkspaceTask = {
                  id: `t-${Date.now()}`,
                  title: input.title,
                  description: input.description ?? '',
                  status: input.status ?? 'todo',
                  priority: input.priority ?? 'medium',
                  assignee_email: input.assignee_email ?? null,
                  start_date: input.start_date ?? null,
                  due_date: input.due_date ?? null,
                  position: tasks.length,
                  tags: input.tags ?? [],
                  linked_page_id: input.linked_page_id ?? null,
                  created_by: EMAIL,
                  updated_by: EMAIL,
                  created_at: now,
                  updated_at: now,
                };
                setTasks((prev) => [...prev, created]);
                return created;
              }}
              onUpdateTask={async (taskId, change) => {
                setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...change } : t)));
              }}
              onDeleteTask={async (taskId) => {
                setTasks((prev) => prev.filter((t) => t.id !== taskId));
              }}
              onOpenPage={select}
            />
          ) : view === 'home' || !active ? (
            <HomeView
              pages={pages}
              recentIds={recentIds}
              reminders={MOCK_REMINDERS}
              onSelectPage={select}
              onToggleReminder={noop}
              onNewPage={() => addPage(null)}
            />
          ) : (
            <div className={`min-h-full w-full ${fontClass} ${pageSettings.small_text ? 'text-[14px]' : ''}`}>
              {active.cover_url && (
                <PageCover
                  pageId={active.id}
                  coverUrl={active.cover_url}
                  coverPosition={active.cover_position ?? 50}
                  onChangeCover={(url) => patch(active.id, { cover_url: url })}
                  onChangePosition={(pos) => patch(active.id, { cover_position: pos })}
                />
              )}
              <div
                className={`mx-auto w-full py-8 ${
                  pageSettings.full_width ? 'max-w-none px-10' : 'max-w-[708px] px-6'
                }`}
              >
                <div className={`group/header mb-4 ${active.cover_url ? '-mt-[58px]' : ''}`}>
                  {active.cover_url && (
                    <div className="mb-2.5">
                      <PageIconPicker
                        icon={active.icon}
                        isDatabase={false}
                        onChange={(next) => patch(active.id, { icon: next })}
                        size="xl"
                      />
                    </div>
                  )}
                  <div className="mb-1.5 flex items-center gap-1.5 text-xs text-fg-tertiary opacity-0 transition-opacity group-hover/header:opacity-100">
                    {!active.icon && (
                      <button type="button" onClick={() => patch(active.id, { icon: '📄' })} className="rounded px-2 py-1 hover:bg-hover">
                        Add icon
                      </button>
                    )}
                    {!active.cover_url && (
                      <button type="button" onClick={() => patch(active.id, { cover_url: DEFAULT_COVER_URL })} className="rounded px-2 py-1 hover:bg-hover">
                        Add cover
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setCommentsOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded bg-hover/60 px-2 py-1 text-fg-secondary hover:bg-hover"
                    >
                      <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Add comment
                    </button>
                  </div>
                  <div className="flex items-center gap-3">
                    {!active.cover_url && (
                      <PageIconPicker
                        icon={active.icon}
                        isDatabase={false}
                        onChange={(next) => patch(active.id, { icon: next })}
                        size="lg"
                      />
                    )}
                    <h1 className="text-[40px] font-bold leading-tight tracking-tight">{active.title}</h1>
                  </div>
                  {pageBacklinks.length > 0 && (
                    <div className="mt-2">
                      <button
                        type="button"
                        onClick={() => setBacklinksOpen((v) => !v)}
                        className="inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-xs text-fg-secondary hover:bg-hover"
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{pageBacklinks.length} backlinks</span>
                      </button>
                      {backlinksOpen && (
                        <div className="mt-1.5 space-y-1 rounded-lg border border-line bg-sidebar/60 p-2">
                          {pageBacklinks.map((bl) => (
                            <button
                              key={bl.page_id}
                              type="button"
                              onClick={() => select(bl.page_id)}
                              className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-hover"
                            >
                              <PageIcon icon={bl.page_icon} size="xs" />
                              <span className="font-medium">{bl.page_title}</span>
                              <span className="truncate text-fg-tertiary">— {bl.snippet}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <p className="mt-4 text-fg-secondary">
                  Ringkasan untuk halaman <b>{active.title}</b>. Klik <b>Roadmap Produk 2027</b> untuk melihat cover wave, ikon 78px, backlinks, dan komentar, atau klik <b>Tasks</b> di sidebar untuk Kanban &amp; Calendar.
                </p>
              </div>
            </div>
          )}
        </main>
      </div>
      <SearchDialog
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        pages={pages}
        recentIds={recentIds}
        files={files}
        search={noSearch}
        onSelectPage={select}
        onNewPage={() => addPage(null)}
        onImportFromNotion={noop}
        onOpenSettings={noop}
        onFilesChange={(updater) => setFiles(updater)}
        onError={noop}
      />
      {active && (
        <CommentsDrawer
          open={commentsOpen}
          pageTitle={active.title}
          comments={pageComments}
          onClose={() => setCommentsOpen(false)}
          onCreateComment={async (body) => {
            setComments((prev) => [
              ...prev,
              {
                id: `c-${Date.now()}`,
                page_id: active.id,
                block_id: null,
                author_email: EMAIL,
                body,
                resolved_at: null,
                created_at: new Date().toISOString(),
              },
            ]);
          }}
          onResolveComment={async (id, resolved) => {
            setComments((prev) =>
              prev.map((c) => (c.id === id ? { ...c, resolved_at: resolved ? new Date().toISOString() : null } : c))
            );
          }}
          onDeleteComment={async (id) => {
            setComments((prev) => prev.filter((c) => c.id !== id));
          }}
        />
      )}
    </div>
  );
}
