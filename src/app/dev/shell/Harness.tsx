'use client';

import { useEffect, useMemo, useState } from 'react';
import { PageIcon } from '@/components/PageIconPicker';
import { SearchDialog, type SearchFn } from '@/components/shell/SearchDialog';
import { InboxPanel, type ReminderItem } from '@/components/shell/InboxPanel';
import { Sidebar } from '@/components/shell/Sidebar';
import { TopBar } from '@/components/shell/TopBar';
import { useExpandedKeys, useRecentPages, useSidebarLayout } from '@/components/shell/hooks';
import type { ActivityLogEntry, FileRecord, Page } from '@/lib/types';

const EMAIL = 'pemilik@taktis.id';
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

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
    cover_url: 'preset:taktis-navy',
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

const noSearch: SearchFn = async (query) => {
  const q = query.toLowerCase();
  return { pages: MOCK_PAGES.filter((p) => !p.is_template && p.title.toLowerCase().includes(q)), blocks: [], files: [] };
};

/**
 * Dev-only harness that renders the real Sidebar, TopBar, Search dialog and Inbox with mock data
 * (no Supabase needed) so the app shell can be checked visually in light and dark.
 */
export function ShellHarness() {
  const layout = useSidebarLayout();
  const { expanded, toggle } = useExpandedKeys();
  const { recentIds, remember } = useRecentPages();
  const [pages, setPages] = useState<Page[]>(MOCK_PAGES);
  const [activeId, setActiveId] = useState<string | null>('p-q1');
  const [searchOpen, setSearchOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [files, setFiles] = useState<FileRecord[]>(MOCK_FILES);
  const active = useMemo(() => pages.find((p) => p.id === activeId) ?? null, [pages, activeId]);
  const pagesById = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages]);

  const select = (id: string) => {
    setActiveId(id);
    setSearchOpen(false);
    setInboxOpen(false);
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

  // Same shortcuts as the real shell: Cmd/Ctrl+K or P opens search, Cmd/Ctrl+\ toggles the sidebar.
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

  return (
    <div className="flex h-screen overflow-hidden bg-bg text-fg">
      <Sidebar
        layout={layout}
        userEmail={EMAIL}
        loading={false}
        pages={pages}
        activePageId={activeId}
        homeActive={activeId === null}
        inboxOpen={inboxOpen}
        inboxCount={1}
        expanded={expanded}
        onToggleExpanded={toggle}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenHome={() => setActiveId(null)}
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
          onTrashPage={noop}
          onUpdatePageSettings={(id, settings) => patch(id, { page_settings: settings })}
          activityLoader={async () => MOCK_ACTIVITY}
        />
        <main className="min-h-0 flex-1 overflow-y-auto">
          {active ? (
            <div className="mx-auto w-full max-w-[900px] px-12 pt-16">
              <div className="text-[72px] leading-none">
                <PageIcon icon={active.icon} isDatabase={false} size="lg" />
              </div>
              <h1 className="mt-6 text-[40px] font-bold tracking-tight">{active.title}</h1>
              <p className="mt-6 text-fg-secondary">Ringkasan kampanye kuartal pertama untuk tiga klien ritel.</p>
            </div>
          ) : (
            <p className="p-12 text-fg-secondary">Home</p>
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
    </div>
  );
}
