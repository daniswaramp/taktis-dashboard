'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Clock,
  Copy,
  Download,
  FilePlus,
  Home,
  Link2,
  Menu,
  MessageSquare,
  MoreHorizontal,
  PanelLeft,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import { formatEditedStamp } from '@/lib/activity';
import { getAncestors } from '@/lib/page-tree';
import { formatRelativeTimeShort } from '@/lib/relative-time';
import type { MemberPresence } from '@/lib/presence';
import type { Page, PageFont, PageSettings } from '@/lib/types';
import { PageIcon } from '../PageIconPicker';
import { FloatingMenu, MenuItem, MenuSeparator } from '../ui/FloatingMenu';
import { type ActivityLoader, PageActivityPanel } from './PageActivityPanel';
import { PresenceIndicator } from './PresenceIndicator';

/** Event the page menu fires so the open editor can switch between normal and full width. */
export const PAGE_WIDTH_EVENT = 'taktis:page-width';

export function readFullWidth(page: Pick<Page, 'id' | 'is_database'>): boolean {
  try {
    const saved = window.localStorage.getItem(`sb:fullwidth:${page.id}`);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch {
    // Ignore storage errors.
  }
  return Boolean(page.is_database);
}

export interface TopBarProps {
  /** The open page, or null on Home. */
  page: Page | null;
  pages: Page[];
  sidebarCollapsed: boolean;
  onExpandSidebar: () => void;
  onOpenMobileSidebar: () => void;
  onOpenSearch: () => void;
  onSelectPage: (pageId: string) => void;
  onShare: () => void;
  onToggleFavorite: (pageId: string, favorite: boolean) => void;
  onCopyLink: (pageId: string) => void;
  onAddSubpage: (pageId: string) => void;
  onImportFromNotion: () => void;
  onTrashPage: (pageId: string) => void;
  onUpdatePageSettings?: (pageId: string, settings: PageSettings) => void;
  onDuplicatePage?: (pageId: string) => void;
  onMovePage?: (pageId: string, newParentId: string | null) => void;
  onExportPage?: (pageId: string) => void;
  onToggleComments?: () => void;
  openCommentsCount?: number;
  wordCount?: number;
  sectionLabel?: string;
  activityLoader?: ActivityLoader;
  memberPresence?: MemberPresence[];
  onOpenTasks?: () => void;
}

function Crumb({
  page,
  onClick,
  current = false,
}: {
  page: Page;
  onClick?: () => void;
  current?: boolean;
}) {
  const inner = (
    <>
      <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center text-[14px] leading-none">
        <PageIcon icon={page.icon} isDatabase={page.is_database} size="sm" />
      </span>
      <span className="truncate">{page.title || 'Untitled'}</span>
    </>
  );
  const cls = 'flex min-w-0 max-w-[200px] items-center gap-1 rounded px-1.5 py-0.5';
  return current ? (
    <span aria-current="page" className={`${cls} text-fg`}>
      {inner}
    </span>
  ) : (
    <button
      type="button"
      onClick={onClick}
      className={`${cls} btn-press text-fg outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50`}
    >
      {inner}
    </button>
  );
}

const ICON_BTN =
  'btn-press flex h-7 w-7 items-center justify-center rounded text-fg-secondary outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50 aria-expanded:bg-hover';

/** Top bar: sidebar toggle, ancestor breadcrumbs, then edited time, Share, updates, star and the page menu. */
export function TopBar(props: TopBarProps) {
  const { page, pages } = props;
  const [now, setNow] = useState(() => new Date());
  const [activityOpen, setActivityOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [crumbMenuOpen, setCrumbMenuOpen] = useState(false);
  const [fullWidth, setFullWidth] = useState(false);
  const activityBtnRef = useRef<HTMLButtonElement | null>(null);
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);
  const crumbBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  // Close page-scoped popovers when another page opens.
  const pageId = page?.id ?? null;
  useEffect(() => {
    setActivityOpen(false);
    setMoreOpen(false);
    setCrumbMenuOpen(false);
  }, [pageId]);

  const ancestors = useMemo(() => (page ? getAncestors(pages, page.id) : []), [pages, page]);
  // Long paths keep the first and the last two levels; the rest hide behind "…".
  const collapsed = ancestors.length > 3;
  const visibleAncestors = collapsed ? [ancestors[0]] : ancestors;
  const hiddenAncestors = collapsed ? ancestors.slice(1, -1) : [];
  const tailAncestors = collapsed ? ancestors.slice(-1) : [];

  const isFavorite = Boolean(page?.favorited_at);
  const trashed = Boolean(page?.archived);

  const toggleFullWidth = () => {
    if (!page) return;
    const next = !fullWidth;
    setFullWidth(next);
    try {
      window.localStorage.setItem(`sb:fullwidth:${page.id}`, next ? '1' : '0');
    } catch {
      // Ignore storage errors.
    }
    window.dispatchEvent(new CustomEvent(PAGE_WIDTH_EVENT, { detail: { pageId: page.id, fullWidth: next } }));
  };

  const editor = page?.updated_by || page?.created_by;

  return (
    <header className="relative flex h-11 shrink-0 items-center gap-1 px-3 text-[14px]">
      <button
        type="button"
        onClick={props.onOpenMobileSidebar}
        aria-label="Open sidebar"
        className={`${ICON_BTN} md:hidden`}
      >
        <Menu className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>
      {props.sidebarCollapsed && (
        <button
          type="button"
          onClick={props.onExpandSidebar}
          aria-label="Open sidebar"
          title="Open sidebar"
          className={`${ICON_BTN} hidden md:flex`}
        >
          <PanelLeft className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      )}

      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="m-0 flex min-w-0 list-none items-center gap-0.5 p-0">
          {page ? (
            <>
              {visibleAncestors.map((a) => (
                <li key={a.id} className="flex min-w-0 items-center gap-0.5">
                  <Crumb page={a} onClick={() => props.onSelectPage(a.id)} />
                  <span className="shrink-0 text-fg-tertiary" aria-hidden="true">
                    /
                  </span>
                </li>
              ))}
              {collapsed && (
                <li className="flex shrink-0 items-center gap-0.5">
                  <button
                    ref={crumbBtnRef}
                    type="button"
                    aria-label="Show hidden parent pages"
                    aria-haspopup="menu"
                    aria-expanded={crumbMenuOpen}
                    onClick={() => setCrumbMenuOpen((v) => !v)}
                    className="btn-press rounded px-1.5 py-0.5 text-fg-secondary outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50"
                  >
                    …
                  </button>
                  <span className="text-fg-tertiary" aria-hidden="true">
                    /
                  </span>
                  <FloatingMenu
                    open={crumbMenuOpen}
                    onClose={(rf) => {
                      setCrumbMenuOpen(false);
                      if (rf) crumbBtnRef.current?.focus();
                    }}
                    anchorRef={crumbBtnRef}
                    width={240}
                    label="Parent pages"
                  >
                    {hiddenAncestors.map((a) => (
                      <MenuItem
                        key={a.id}
                        icon={<PageIcon icon={a.icon} isDatabase={a.is_database} size="sm" />}
                        onSelect={() => {
                          setCrumbMenuOpen(false);
                          props.onSelectPage(a.id);
                        }}
                      >
                        {a.title || 'Untitled'}
                      </MenuItem>
                    ))}
                  </FloatingMenu>
                </li>
              )}
              {tailAncestors.map((a) => (
                <li key={a.id} className="flex min-w-0 items-center gap-0.5">
                  <Crumb page={a} onClick={() => props.onSelectPage(a.id)} />
                  <span className="shrink-0 text-fg-tertiary" aria-hidden="true">
                    /
                  </span>
                </li>
              ))}
              <li className="flex min-w-0 items-center">
                <Crumb page={page} current />
              </li>
            </>
          ) : (
            <li className="flex items-center gap-1.5 px-1.5 py-0.5 text-fg" aria-current="page">
              <Home className="h-4 w-4 text-fg-secondary" aria-hidden="true" />
              {props.sectionLabel ?? 'Home'}
            </li>
          )}
        </ol>
      </nav>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={props.onOpenSearch}
          aria-label="Search workspace"
          className={`${ICON_BTN} md:hidden`}
        >
          <Search className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>

        {page && !trashed && (
          <span className="mr-1.5 hidden whitespace-nowrap text-fg-tertiary sm:inline">
            Edited {formatRelativeTimeShort(page.updated_at, now)}
          </span>
        )}

        {props.memberPresence && props.memberPresence.length > 0 && (
          <PresenceIndicator
            members={props.memberPresence}
            onSelectPage={props.onSelectPage}
            onOpenTasks={props.onOpenTasks}
          />
        )}

        <button
          type="button"
          onClick={props.onShare}
          className="btn-press rounded px-2 py-1 text-fg outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          Share
        </button>

        {page && (
          <>
            {!trashed && (
              <button
                type="button"
                aria-label="Comments"
                title="Comments"
                onClick={() => props.onToggleComments?.()}
                className={`${ICON_BTN} relative`}
              >
                <MessageSquare className="h-[18px] w-[18px]" aria-hidden="true" />
                {props.openCommentsCount ? (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold leading-none text-on-accent">
                    {props.openCommentsCount}
                  </span>
                ) : null}
              </button>
            )}

            <div className="relative">
              <button
                ref={activityBtnRef}
                type="button"
                aria-label="Page updates"
                aria-haspopup="dialog"
                aria-expanded={activityOpen}
                title="Updates"
                onClick={() => setActivityOpen((v) => !v)}
                className={ICON_BTN}
              >
                <Clock className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
              {activityOpen && (
                <PageActivityPanel
                  page={page}
                  loader={props.activityLoader}
                  triggerRef={activityBtnRef}
                  onClose={() => setActivityOpen(false)}
                />
              )}
            </div>

            {!trashed && (
              <button
                type="button"
                aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                aria-pressed={isFavorite}
                title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                onClick={() => props.onToggleFavorite(page.id, !isFavorite)}
                className={ICON_BTN}
              >
                <Star
                  className={`h-[18px] w-[18px] ${isFavorite ? 'fill-current text-accent' : ''}`}
                  aria-hidden="true"
                />
              </button>
            )}

            <button
              ref={moreBtnRef}
              type="button"
              aria-label="Page menu"
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              title="More"
              onClick={() => {
                if (!moreOpen) setFullWidth(readFullWidth(page));
                setMoreOpen((v) => !v);
              }}
              className={ICON_BTN}
            >
              <MoreHorizontal className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
            <FloatingMenu
              open={moreOpen}
              onClose={(rf) => {
                setMoreOpen(false);
                setMoveOpen(false);
                if (rf) moreBtnRef.current?.focus();
              }}
              anchorRef={moreBtnRef}
              placement="bottom-end"
              width={264}
              label="Page menu"
            >
              {!trashed && (
                <>
                  <div className="grid grid-cols-3 gap-1.5 px-2.5 py-1.5" role="group" aria-label="Font style">
                    {(
                      [
                        { id: 'default', label: 'Default', fontClass: 'font-sans' },
                        { id: 'serif', label: 'Serif', fontClass: 'font-serif' },
                        { id: 'mono', label: 'Mono', fontClass: 'font-mono' },
                      ] as const
                    ).map((opt) => {
                      const activeFont: PageFont = page.page_settings?.font ?? 'default';
                      const selected = activeFont === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            props.onUpdatePageSettings?.(page.id, {
                              ...(page.page_settings ?? {}),
                              font: opt.id,
                            })
                          }
                          className={`flex flex-col items-center rounded-md px-2 py-1.5 text-center transition-colors ${
                            selected ? 'bg-active text-accent' : 'text-fg-secondary hover:bg-hover hover:text-fg'
                          }`}
                        >
                          <span className={`text-[20px] font-semibold leading-tight ${opt.fontClass}`}>Ag</span>
                          <span className="mt-0.5 text-[11px]">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <MenuSeparator />
                </>
              )}
              <MenuItem
                icon={<Link2 className="h-4 w-4" />}
                trailing={<span className="text-[11px] text-fg-tertiary">⌘L</span>}
                onSelect={() => {
                  setMoreOpen(false);
                  props.onCopyLink(page.id);
                }}
              >
                Copy link
              </MenuItem>
              {!trashed && props.onDuplicatePage && (
                <MenuItem
                  icon={<Copy className="h-4 w-4" />}
                  trailing={<span className="text-[11px] text-fg-tertiary">⌘D</span>}
                  onSelect={() => {
                    setMoreOpen(false);
                    props.onDuplicatePage?.(page.id);
                  }}
                >
                  Duplicate
                </MenuItem>
              )}
              {!trashed && props.onMovePage && (
                <MenuItem
                  icon={<ArrowUpRight className="h-4 w-4" />}
                  trailing={<span className="text-[11px] text-fg-tertiary">⌘⇧P</span>}
                  onSelect={() => setMoveOpen((v) => !v)}
                >
                  Move to
                </MenuItem>
              )}
              {moveOpen && !trashed && props.onMovePage && (
                <div className="mx-2 my-1 max-h-40 overflow-y-auto rounded-md border border-line bg-sidebar p-1">
                  <button
                    type="button"
                    onClick={() => {
                      props.onMovePage?.(page.id, null);
                      setMoveOpen(false);
                      setMoreOpen(false);
                    }}
                    className={`flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-xs hover:bg-hover ${
                      page.parent_id === null ? 'font-semibold text-accent' : 'text-fg'
                    }`}
                  >
                    <span>🏠</span>
                    <span className="truncate">Top level (Private)</span>
                  </button>
                  {props.pages
                    .filter((p) => !p.archived && !p.is_template && p.id !== page.id)
                    .map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          props.onMovePage?.(page.id, p.id);
                          setMoveOpen(false);
                          setMoreOpen(false);
                        }}
                        className={`flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-xs hover:bg-hover ${
                          page.parent_id === p.id ? 'font-semibold text-accent' : 'text-fg'
                        }`}
                      >
                        <PageIcon icon={p.icon} isDatabase={p.is_database} size="xs" />
                        <span className="truncate">{p.title || 'Untitled'}</span>
                      </button>
                    ))}
                </div>
              )}
              {!trashed && (
                <MenuItem
                  icon={<FilePlus className="h-4 w-4" />}
                  onSelect={() => {
                    setMoreOpen(false);
                    props.onAddSubpage(page.id);
                  }}
                >
                  Add a sub-page
                </MenuItem>
              )}
              {!trashed && (
                <MenuItem
                  icon={<Trash2 className="h-4 w-4" />}
                  danger
                  onSelect={() => {
                    setMoreOpen(false);
                    props.onTrashPage(page.id);
                  }}
                >
                  Move to Trash
                </MenuItem>
              )}
              {!trashed && (
                <>
                  <MenuSeparator />
                  <MenuItem
                    role="menuitemcheckbox"
                    checked={Boolean(page.page_settings?.small_text)}
                    onSelect={() =>
                      props.onUpdatePageSettings?.(page.id, {
                        ...(page.page_settings ?? {}),
                        small_text: !page.page_settings?.small_text,
                      })
                    }
                    trailing={<Switch on={Boolean(page.page_settings?.small_text)} />}
                  >
                    Small text
                  </MenuItem>
                  <MenuItem
                    role="menuitemcheckbox"
                    checked={Boolean(page.page_settings?.full_width ?? fullWidth)}
                    onSelect={() => {
                      toggleFullWidth();
                      props.onUpdatePageSettings?.(page.id, {
                        ...(page.page_settings ?? {}),
                        full_width: !(page.page_settings?.full_width ?? fullWidth),
                      });
                    }}
                    trailing={<Switch on={Boolean(page.page_settings?.full_width ?? fullWidth)} />}
                  >
                    Full width
                  </MenuItem>
                  <MenuItem
                    role="menuitemcheckbox"
                    checked={Boolean(page.page_settings?.locked)}
                    onSelect={() =>
                      props.onUpdatePageSettings?.(page.id, {
                        ...(page.page_settings ?? {}),
                        locked: !page.page_settings?.locked,
                      })
                    }
                    trailing={<Switch on={Boolean(page.page_settings?.locked)} />}
                  >
                    Lock page
                  </MenuItem>
                </>
              )}
              <MenuSeparator />
              {props.onExportPage && (
                <MenuItem
                  icon={<Download className="h-4 w-4" />}
                  onSelect={() => {
                    setMoreOpen(false);
                    props.onExportPage?.(page.id);
                  }}
                >
                  Export
                </MenuItem>
              )}
              <MenuItem
                icon={<Download className="h-4 w-4" />}
                onSelect={() => {
                  setMoreOpen(false);
                  props.onImportFromNotion();
                }}
              >
                Import from Notion
              </MenuItem>
              <MenuSeparator />
              <div className="px-4 py-1 text-[12px] leading-5 text-fg-tertiary">
                {props.wordCount !== undefined && (
                  <div>Word count: {props.wordCount.toLocaleString()}</div>
                )}
                Last edited{editor ? ` by ${editor}` : ''}
                <br />
                {formatEditedStamp(page.updated_at, now)}
              </div>
            </FloatingMenu>
          </>
        )}
      </div>
    </header>
  );
}

function Switch({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${on ? 'bg-accent' : 'bg-line-strong'}`}
    >
      <span
        className={`absolute top-0.5 h-3 w-3 rounded-full transition-all ${
          on ? 'left-[14px] bg-on-accent' : 'left-0.5 bg-bg'
        }`}
      />
    </span>
  );
}
