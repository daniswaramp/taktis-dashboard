'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Home,
  Inbox,
  Kanban,
  Keyboard,
  LayoutTemplate,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
  Trash2,
} from 'lucide-react';
import { buildPageTree, flattenVisible } from '@/lib/page-tree';
import type { Page } from '@/lib/types';
import { TrashPanel } from '../TrashPanel';
import { WorkspaceSwitcher } from '../WorkspaceSwitcher';
import { type SidebarLayout, SIDEBAR_DEFAULT_WIDTH, SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH, useIsMac } from './hooks';
import { PageTree } from './PageTree';
import { TemplatesPanel } from './TemplatesPanel';

export interface SidebarProps {
  layout: SidebarLayout;
  userEmail: string;
  loading: boolean;
  /** All pages (templates included); Trash is already filtered out by the API. */
  pages: Page[];
  activePageId: string | null;
  homeActive: boolean;
  tasksActive?: boolean;
  openTasksCount?: number;
  inboxOpen: boolean;
  /** Open reminders shown as the Inbox badge. */
  inboxCount: number;
  expanded: ReadonlySet<string>;
  onToggleExpanded: (key: string) => void;
  onOpenSearch: () => void;
  onOpenHome: () => void;
  onOpenTasks?: () => void;
  onToggleInbox: () => void;
  onOpenSettings: () => void;
  onImportFromNotion: () => void;
  onSignOut: () => void;
  onNewPage: () => void;
  onSelectPage: (pageId: string) => void;
  onAddSubpage: (parentId: string) => void;
  onToggleFavorite: (pageId: string, favorite: boolean) => void;
  onRenamePage: (pageId: string, title: string) => void;
  onTrashPage: (pageId: string) => void;
  /** Moves several pages to Trash; resolves when done. */
  onBulkTrash: (pageIds: string[]) => Promise<void>;
  onCreateTemplate: () => void;
  onUseTemplate: (templateId: string) => void;
  onTrashOpenPage: (pageId: string) => void;
  onTrashRestored: (page: Page) => void;
  onTrashPurged: (pageId: string) => void;
  onOpenShortcuts?: () => void;
}

const NAV_ITEM =
  'btn-press mx-2 flex h-7 w-[calc(100%-1rem)] items-center gap-2 rounded-md px-2.5 text-left text-[14px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent/50';

function NavItem({
  icon,
  label,
  active = false,
  badge,
  expanded,
  shortcut,
  popup,
  current = false,
  onClick,
  buttonRef,
}: {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  badge?: number;
  expanded?: boolean;
  shortcut?: string;
  /** Opens a dialog-like popover. */
  popup?: boolean;
  /** The nav item represents the open view (Home). */
  current?: boolean;
  onClick: () => void;
  buttonRef?: React.RefObject<HTMLButtonElement | null>;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onClick}
      aria-current={current ? 'page' : undefined}
      aria-haspopup={popup ? 'dialog' : undefined}
      aria-expanded={expanded}
      aria-keyshortcuts={shortcut}
      className={`${NAV_ITEM} ${active ? 'bg-active font-semibold text-fg' : 'text-fg-secondary hover:bg-hover'}`}
    >
      <span className="flex h-4 w-4 shrink-0 items-center justify-center text-fg-tertiary" aria-hidden="true">
        {icon}
      </span>
      <span className="truncate">{label}</span>
      {badge !== undefined && badge > 0 && (
        <span
          className="ml-auto min-w-[18px] rounded-full bg-accent px-1.5 text-center text-[11px] font-semibold leading-4 text-on-accent"
          aria-label={`${badge} open`}
        >
          {badge > 99 ? '99+' : badge}
        </span>
      )}
    </button>
  );
}

function SectionLabel({ children, actions }: { children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="group/sec flex h-[26px] items-center justify-between pl-[18px] pr-3.5 pt-0.5">
      <h2 className="text-xs font-semibold text-fg-secondary">{children}</h2>
      {actions && (
        <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-focus-within/sec:opacity-100 group-hover/sec:opacity-100">
          {actions}
        </div>
      )}
    </div>
  );
}

const SECTION_ACTION =
  'btn-press flex h-5 w-5 items-center justify-center rounded text-fg-secondary outline-none hover:bg-line-strong focus-visible:ring-2 focus-visible:ring-accent/50';

export function Sidebar(props: SidebarProps) {
  const { layout, pages, expanded } = props;
  const isMac = useIsMac();
  const mod = isMac ? '⌘' : 'Ctrl+';

  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [panel, setPanel] = useState<'none' | 'templates' | 'trash'>('none');
  const headerRef = useRef<HTMLDivElement | null>(null);
  const templatesBtnRef = useRef<HTMLButtonElement | null>(null);
  const trashBtnRef = useRef<HTMLButtonElement | null>(null);
  const asideRef = useRef<HTMLElement | null>(null);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { roots, nodes } = useMemo(() => buildPageTree(pages), [pages]);
  const favoriteNodes = useMemo(
    () =>
      pages
        .filter((p) => p.favorited_at && !p.archived && !p.is_template)
        .sort((a, b) => Date.parse(a.favorited_at as string) - Date.parse(b.favorited_at as string))
        .map((p) => nodes.get(p.id))
        .filter((n): n is NonNullable<typeof n> => Boolean(n)),
    [pages, nodes],
  );
  const favoriteIds = useMemo(() => new Set(pages.filter((p) => p.favorited_at).map((p) => p.id)), [pages]);
  const templates = useMemo(
    () => pages.filter((p) => p.is_template && !p.archived).sort((a, b) => a.position - b.position),
    [pages],
  );

  const closePanel = useCallback(() => setPanel('none'), []);

  const toggleSelectMode = () => {
    setSelectMode((prev) => !prev);
    setSelectedIds(new Set());
  };
  const toggleSelected = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const runBulkTrash = async () => {
    if (selectedIds.size === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      await props.onBulkTrash([...selectedIds]);
      setSelectMode(false);
      setSelectedIds(new Set());
    } finally {
      setBulkBusy(false);
    }
  };

  // Hover-peek of a collapsed sidebar: leaving it (with a short grace period) hides it again.
  const schedulePeekClose = () => {
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => {
      const keepOpen =
        asideRef.current?.contains(document.activeElement) || document.querySelector('[data-floating-menu]');
      if (!keepOpen) layout.setPeeking(false);
    }, 300);
  };
  useEffect(
    () => () => {
      if (peekTimer.current) clearTimeout(peekTimer.current);
    },
    [],
  );
  useEffect(() => {
    if (!layout.peeking) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && layout.setPeeking(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [layout]);

  const hidden = layout.collapsed && !layout.peeking;

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startWidth = layout.width;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    let latest = startWidth;
    const onMove = (ev: PointerEvent) => {
      latest = startWidth + (ev.clientX - startX);
      layout.setWidth(latest);
    };
    const onUp = () => {
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      layout.commitWidth(latest);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };

  const visibleIds = () => flattenVisible(roots, expanded).map((n) => n.page.id);

  return (
    <>
      {layout.mobileOpen && (
        <div
          onClick={() => layout.setMobileOpen(false)}
          className="anim-backdrop-in fixed inset-0 z-30 bg-scrim/30 md:hidden"
        />
      )}

      {layout.collapsed && !layout.peeking && (
        <div
          aria-hidden="true"
          onMouseEnter={() => layout.setPeeking(true)}
          className="fixed inset-y-0 left-0 z-30 hidden w-2 md:block"
        />
      )}

      <aside
        ref={asideRef}
        aria-label="Sidebar"
        inert={hidden}
        onMouseEnter={() => peekTimer.current && clearTimeout(peekTimer.current)}
        onMouseLeave={() => layout.collapsed && layout.peeking && schedulePeekClose()}
        style={{ '--sidebar-w': `${layout.width}px` } as React.CSSProperties}
        className={`n-sidebar fixed inset-y-0 left-0 z-40 flex w-[260px] shrink-0 flex-col border-r border-line text-[14px] md:w-[var(--sidebar-w)] ${
          layout.mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${
          layout.collapsed
            ? layout.peeking
              ? 'md:translate-x-0 md:shadow-popover'
              : 'md:-translate-x-full'
            : 'md:relative md:translate-x-0'
        }`}
      >
        {!layout.collapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            aria-valuemin={SIDEBAR_MIN_WIDTH}
            aria-valuemax={SIDEBAR_MAX_WIDTH}
            aria-valuenow={layout.width}
            tabIndex={0}
            title="Drag to resize sidebar. Double-click to reset."
            onPointerDown={startResize}
            onDoubleClick={() => layout.commitWidth(SIDEBAR_DEFAULT_WIDTH)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault();
                layout.commitWidth(layout.width + (e.key === 'ArrowRight' ? 16 : -16));
              }
            }}
            className="absolute -right-[3px] bottom-0 top-0 z-10 hidden w-1.5 cursor-col-resize outline-none transition-colors hover:bg-accent/30 focus-visible:bg-accent/50 active:bg-accent/50 md:block"
          />
        )}

        {/* Workspace header: logo + name + chevrons; collapse and new page appear on hover. */}
        <div
          ref={headerRef}
          className="group/hdr mx-2 mb-1 mt-1.5 flex h-[34px] shrink-0 items-center rounded-md hover:bg-hover focus-within:bg-hover has-[[aria-expanded=true]]:bg-hover"
        >
          <WorkspaceSwitcher
            userEmail={props.userEmail}
            onOpenSettings={props.onOpenSettings}
            onImportFromNotion={props.onImportFromNotion}
            onSignOut={props.onSignOut}
            menuAnchorRef={headerRef}
          />
          <div className="hidden shrink-0 items-center gap-0.5 pr-1.5 group-focus-within/hdr:flex group-hover/hdr:flex">
            <button
              type="button"
              onClick={() => layout.setCollapsed(true)}
              aria-label="Close sidebar"
              aria-keyshortcuts="Control+\ Meta+\"
              title={`Close sidebar  ${mod}\\`}
              className="btn-press hidden h-6 w-6 items-center justify-center rounded text-fg-tertiary outline-none hover:bg-line-strong hover:text-fg-secondary focus-visible:ring-2 focus-visible:ring-accent/50 md:flex"
            >
              <PanelLeftClose className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={props.onNewPage}
              aria-label="New page"
              title="New page"
              className="btn-press flex h-6 w-6 items-center justify-center rounded text-fg-tertiary outline-none hover:bg-line-strong hover:text-fg-secondary focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <Plus className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          </div>
        </div>

        <nav aria-label="Workspace" className="shrink-0 space-y-px">
          <NavItem
            icon={<Search className="h-4 w-4" />}
            label="Search"
            shortcut="Control+K Meta+K"
            onClick={props.onOpenSearch}
          />
          <NavItem icon={<Home className="h-4 w-4" />} label="Home" active={props.homeActive} current={props.homeActive} onClick={props.onOpenHome} />
          <NavItem
            icon={<Kanban className="h-4 w-4" />}
            label="Tasks"
            active={Boolean(props.tasksActive)}
            current={Boolean(props.tasksActive)}
            badge={props.openTasksCount}
            onClick={() => props.onOpenTasks?.()}
          />
          <NavItem
            icon={<Inbox className="h-4 w-4" />}
            label="Inbox"
            popup
            active={props.inboxOpen}
            expanded={props.inboxOpen}
            badge={props.inboxCount}
            onClick={props.onToggleInbox}
          />
          <NavItem icon={<Settings className="h-4 w-4" />} label="Settings" onClick={props.onOpenSettings} />
        </nav>

        <div className="mt-1 min-h-0 flex-1 overflow-y-auto pb-3">
          {favoriteNodes.length > 0 && (
            <section aria-label="Favorites" className="mt-2">
              <SectionLabel>Favorites</SectionLabel>
              <PageTree
                nodes={favoriteNodes}
                label="Favorites"
                keyPrefix="fav:"
                expanded={expanded}
                onToggleExpanded={props.onToggleExpanded}
                activePageId={props.activePageId}
                favoriteIds={favoriteIds}
                onSelect={props.onSelectPage}
                onAddSubpage={props.onAddSubpage}
                onToggleFavorite={props.onToggleFavorite}
                onRename={props.onRenamePage}
                onTrash={props.onTrashPage}
              />
            </section>
          )}

          <section aria-label="Private" className="mt-2">
            <SectionLabel
              actions={
                <>
                  <button
                    type="button"
                    onClick={toggleSelectMode}
                    aria-pressed={selectMode}
                    aria-label="Select multiple pages"
                    title={selectMode ? 'Exit select mode' : 'Select multiple pages'}
                    className={`${SECTION_ACTION} ${selectMode ? 'bg-accent text-on-accent hover:bg-accent' : ''}`}
                  >
                    <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={props.onNewPage}
                    aria-label="Add a page"
                    title="Add a page"
                    className={SECTION_ACTION}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </>
              }
            >
              Private
            </SectionLabel>

            {selectMode && (
              <div className="mx-2 mb-1.5 mt-1 space-y-1.5 rounded-md border border-line bg-surface p-2 text-[12px]">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-medium">{selectedIds.size} selected</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const ids = visibleIds();
                        setSelectedIds(selectedIds.size === ids.length ? new Set() : new Set(ids));
                      }}
                      className="rounded px-1.5 py-0.5 text-fg-secondary underline outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50"
                    >
                      {selectedIds.size > 0 ? 'Toggle all' : 'All'}
                    </button>
                    <button
                      type="button"
                      onClick={toggleSelectMode}
                      className="rounded px-1.5 py-0.5 text-fg-secondary outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50"
                    >
                      Done
                    </button>
                  </div>
                </div>
                {selectedIds.size > 0 && (
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void runBulkTrash()}
                    className="btn-press flex w-full items-center justify-center gap-1 rounded border border-danger/30 bg-danger-subtle px-2 py-1 font-medium text-danger-fg outline-none hover:bg-danger/15 focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-50"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    {bulkBusy ? 'Moving…' : `Move to Trash (${selectedIds.size})`}
                  </button>
                )}
              </div>
            )}

            {props.loading ? (
              <p className="px-[18px] py-2 text-[13px] text-fg-tertiary">Loading pages…</p>
            ) : roots.length === 0 ? (
              <button
                type="button"
                onClick={props.onNewPage}
                className={`${NAV_ITEM} text-fg-secondary hover:bg-hover`}
              >
                <Plus className="h-4 w-4 text-fg-tertiary" aria-hidden="true" />
                Add a page
              </button>
            ) : (
              <PageTree
                nodes={roots}
                label="Private pages"
                expanded={expanded}
                onToggleExpanded={props.onToggleExpanded}
                activePageId={props.activePageId}
                favoriteIds={favoriteIds}
                onSelect={props.onSelectPage}
                onAddSubpage={props.onAddSubpage}
                onToggleFavorite={props.onToggleFavorite}
                onRename={props.onRenamePage}
                onTrash={props.onTrashPage}
                selectMode={selectMode}
                selectedIds={selectedIds}
                onToggleSelected={toggleSelected}
              />
            )}
          </section>
        </div>

        <div className="relative shrink-0 space-y-px pb-2 pt-1">
          {panel === 'templates' && (
            <TemplatesPanel
              className="absolute bottom-full left-2 z-50 mb-1"
              templates={templates}
              triggerRef={templatesBtnRef}
              onClose={closePanel}
              onOpenTemplate={(id) => {
                closePanel();
                props.onSelectPage(id);
              }}
              onUseTemplate={(id) => {
                closePanel();
                props.onUseTemplate(id);
              }}
              onCreateTemplate={() => {
                closePanel();
                props.onCreateTemplate();
              }}
            />
          )}
          {panel === 'trash' && (
            <TrashPanel
              className="absolute bottom-full left-2 z-50 mb-1"
              triggerRef={trashBtnRef}
              onClose={closePanel}
              onOpenPage={(id) => {
                closePanel();
                props.onTrashOpenPage(id);
              }}
              onRestored={props.onTrashRestored}
              onPurged={props.onTrashPurged}
            />
          )}
          <NavItem
            buttonRef={templatesBtnRef}
            icon={<LayoutTemplate className="h-4 w-4" />}
            label="Templates"
            popup
            active={panel === 'templates'}
            expanded={panel === 'templates'}
            onClick={() => setPanel((p) => (p === 'templates' ? 'none' : 'templates'))}
          />
          <NavItem
            buttonRef={trashBtnRef}
            icon={<Trash2 className="h-4 w-4" />}
            label="Trash"
            popup
            active={panel === 'trash'}
            expanded={panel === 'trash'}
            onClick={() => setPanel((p) => (p === 'trash' ? 'none' : 'trash'))}
          />
          {props.onOpenShortcuts && (
            <NavItem
              icon={<Keyboard className="h-4 w-4" />}
              label="Shortcuts"
              shortcut="?"
              onClick={() => props.onOpenShortcuts?.()}
            />
          )}
        </div>
      </aside>
    </>
  );
}
