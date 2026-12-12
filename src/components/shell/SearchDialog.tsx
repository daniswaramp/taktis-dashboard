'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Download, FileText, Plus, Search, Settings, X } from 'lucide-react';
import { getPagePath } from '@/lib/page-tree';
import type { Block, FileRecord, Page } from '@/lib/types';
import { PageIcon } from '../PageIconPicker';
import { FilesManager } from './FilesManager';

export interface SearchResults {
  pages: Page[];
  blocks: Block[];
  files: FileRecord[];
}

export type SearchFn = (query: string) => Promise<SearchResults>;

export const fetchSearch: SearchFn = async (query) => {
  const res = await fetch(`/api/v1/search?q=${encodeURIComponent(query)}`);
  if (!res.ok) throw new Error('Search failed');
  return (await res.json()) as SearchResults;
};

type Filter = 'all' | 'pages' | 'files';

type Item =
  | { kind: 'page'; key: string; page: Page; path: string }
  | { kind: 'block'; key: string; block: Block; page: Page | undefined; path: string; snippet: string }
  | { kind: 'file'; key: string; file: FileRecord; path: string }
  | { kind: 'action'; key: string; label: string; icon: React.ReactNode; run: () => void };

function blockSnippet(block: Block): string {
  const c = block.content ?? {};
  if (typeof c.text === 'string' && c.text.trim()) return c.text.trim();
  if (typeof c.title === 'string' && c.title.trim()) return c.title.trim();
  return `[${block.type}]`;
}

export interface SearchDialogProps {
  open: boolean;
  onClose: () => void;
  pages: Page[];
  recentIds: string[];
  files: FileRecord[];
  search?: SearchFn;
  onSelectPage: (pageId: string) => void;
  onNewPage: () => void;
  onImportFromNotion: () => void;
  onOpenSettings: () => void;
  onFilesChange: (updater: (prev: FileRecord[]) => FileRecord[]) => void;
  onFileDeleted?: (fileId: string) => void;
  onFileSaved?: (file: FileRecord) => void;
  onError: (message: string) => void;
}

/**
 * Centered search dialog (Cmd/Ctrl+K or P). Empty query shows recent pages and quick actions;
 * results show icon, title and breadcrumb path. Arrow keys + Enter navigate. The "Files" filter
 * is the workspace file manager (upload, download, edit, delete).
 */
export function SearchDialog(props: SearchDialogProps) {
  const { open, onClose, pages, recentIds, files } = props;
  const search = props.search ?? fetchSearch;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [results, setResults] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const pagesById = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages]);
  const q = query.trim();

  // Reset state each time the dialog opens; give focus back to the opener on close.
  useEffect(() => {
    if (!open) return;
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    setQuery('');
    setFilter('all');
    setResults(null);
    setError(null);
    setSelected(0);
    const t = setTimeout(() => inputRef.current?.focus(), 10);
    return () => {
      clearTimeout(t);
      returnFocusRef.current?.focus?.();
    };
  }, [open]);

  // Debounced server search.
  useEffect(() => {
    if (!open) return;
    if (!q) {
      setResults(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    let cancelled = false;
    const timer = setTimeout(() => {
      search(q).then(
        (data) => {
          if (cancelled) return;
          setResults(data);
          setError(null);
          setLoading(false);
        },
        (err) => {
          if (cancelled) return;
          setError(err instanceof Error ? err.message : 'Search failed');
          setLoading(false);
        },
      );
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // `search` is stable for a given dialog instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, open]);

  const items: Item[] = useMemo(() => {
    const list: Item[] = [];
    const pageItem = (page: Page): Item => ({
      kind: 'page',
      key: `p:${page.id}`,
      page,
      path: getPagePath(pages, page.id),
    });
    if (filter === 'files') return list;
    if (!q) {
      const recent = recentIds
        .map((id) => pagesById.get(id))
        .filter((p): p is Page => Boolean(p) && !p!.archived);
      const fallback = [...pages]
        .filter((p) => !p.archived && !p.is_template)
        .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
      const source = recent.length > 0 ? recent : fallback;
      source.slice(0, 8).forEach((p) => list.push(pageItem(p)));
      list.push(
        {
          kind: 'action',
          key: 'a:new',
          label: 'New page',
          icon: <Plus className="h-4 w-4" />,
          run: props.onNewPage,
        },
        {
          kind: 'action',
          key: 'a:import',
          label: 'Import from Notion',
          icon: <Download className="h-4 w-4" />,
          run: props.onImportFromNotion,
        },
        {
          kind: 'action',
          key: 'a:settings',
          label: 'Settings',
          icon: <Settings className="h-4 w-4" />,
          run: props.onOpenSettings,
        },
      );
      return list;
    }
    if (!results) return list;
    results.pages.slice(0, 10).forEach((p) => list.push(pageItem(p)));
    results.blocks.slice(0, 6).forEach((b) => {
      const page = pagesById.get(b.page_id);
      list.push({
        kind: 'block',
        key: `b:${b.id}`,
        block: b,
        page,
        path: page ? [getPagePath(pages, page.id), page.title || 'Untitled'].filter(Boolean).join(' / ') : '',
        snippet: blockSnippet(b),
      });
    });
    if (filter === 'all') {
      results.files.slice(0, 5).forEach((f) =>
        list.push({
          kind: 'file',
          key: `f:${f.id}`,
          file: f,
          path: f.page_id ? (pagesById.get(f.page_id)?.title ?? '') : '',
        }),
      );
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, results, filter, pages, pagesById, recentIds]);

  useEffect(() => {
    setSelected(0);
  }, [q, filter]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected, items]);

  if (!open) return null;

  const activate = (item: Item | undefined) => {
    if (!item) return;
    if (item.kind === 'action') {
      onClose();
      item.run();
    } else if (item.kind === 'page') {
      onClose();
      props.onSelectPage(item.page.id);
    } else if (item.kind === 'block') {
      onClose();
      props.onSelectPage(item.block.page_id);
    } else if (item.file.page_id && pagesById.has(item.file.page_id)) {
      onClose();
      props.onSelectPage(item.file.page_id);
    } else {
      window.location.assign(`/api/v1/files/${item.file.id}/download`);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'Tab') {
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((el) => el.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    if (filter === 'files') return;
    if (e.key === 'ArrowDown' && items.length > 0) {
      e.preventDefault();
      setSelected((s) => (s + 1) % items.length);
    } else if (e.key === 'ArrowUp' && items.length > 0) {
      e.preventDefault();
      setSelected((s) => (s - 1 + items.length) % items.length);
    } else if (e.key === 'Enter' && e.target === inputRef.current) {
      e.preventDefault();
      activate(items[selected]);
    }
  };

  const pageSection = items.filter((i) => i.kind === 'page');
  const sections: Array<{ label: string; items: Item[] }> = q
    ? [
        { label: 'Pages', items: pageSection },
        { label: 'Matches in pages', items: items.filter((i) => i.kind === 'block') },
        { label: 'Files', items: items.filter((i) => i.kind === 'file') },
      ]
    : [
        { label: 'Recent', items: pageSection },
        { label: 'Actions', items: items.filter((i) => i.kind === 'action') },
      ];

  const chip = (value: Filter, label: string) => (
    <button
      type="button"
      aria-pressed={filter === value}
      onClick={() => {
        setFilter(value);
        inputRef.current?.focus();
      }}
      className={`btn-press rounded-md px-2.5 py-1 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
        filter === value ? 'bg-active font-medium text-fg' : 'text-fg-secondary hover:bg-hover'
      }`}
    >
      {label}
    </button>
  );

  const optionId = (item: Item) => `${listId}-${item.key}`;

  return (
    <div
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      className="anim-backdrop-in fixed inset-0 z-50 flex items-start justify-center bg-scrim/40 p-4 pt-[12vh]"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        onKeyDown={onKeyDown}
        className="anim-modal-in flex max-h-[min(68vh,560px)] w-full max-w-[620px] flex-col overflow-hidden rounded-xl bg-surface text-fg shadow-popover"
      >
        <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
          <Search className="h-[18px] w-[18px] shrink-0 text-fg-tertiary" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={filter !== 'files' && items.length > 0}
            aria-controls={listId}
            aria-activedescendant={filter !== 'files' && items[selected] ? optionId(items[selected]) : undefined}
            aria-label="Search pages, text and files"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages, text and files…"
            className="min-w-0 flex-1 bg-transparent text-[16px] text-fg outline-none placeholder:text-fg-tertiary"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="btn-press rounded p-1 text-fg-tertiary outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 border-b border-line px-3 py-1.5" role="group" aria-label="Filter results">
          {chip('all', 'All')}
          {chip('pages', 'Pages')}
          {chip('files', `Files${files.length ? ` (${files.length})` : ''}`)}
        </div>

        <div ref={listRef} className="min-h-[120px] flex-1 overflow-y-auto p-1.5">
          {error && (
            <p role="alert" className="mx-1.5 my-1 rounded-md bg-danger-subtle px-2.5 py-1.5 text-xs text-danger-fg">
              {error}
            </p>
          )}

          {filter === 'files' ? (
            <FilesManager
              files={files}
              pagesById={pagesById}
              filter={query}
              onFilesChange={props.onFilesChange}
              onFileDeleted={props.onFileDeleted}
              onFileSaved={props.onFileSaved}
              onOpenPage={(id) => {
                onClose();
                props.onSelectPage(id);
              }}
              onError={props.onError}
            />
          ) : (
            <div id={listId} role="listbox" aria-label="Results">
              {q && loading && items.length === 0 && (
                <p className="px-3 py-8 text-center text-[13px] text-fg-secondary">Searching…</p>
              )}
              {q && !loading && !error && results && items.length === 0 && (
                <div className="px-3 py-8 text-center">
                  <p className="text-[14px] font-medium">No results</p>
                  <p className="mt-0.5 text-[12.5px] text-fg-secondary">Try a different search or filter.</p>
                </div>
              )}
              {sections
                .filter((s) => s.items.length > 0)
                .map((section) => (
                  <div key={section.label} role="presentation" className="mb-1">
                    <div className="px-3 pb-1 pt-2 text-[12px] font-semibold text-fg-secondary" role="presentation">
                      {section.label}
                    </div>
                    {section.items.map((item) => {
                      const index = items.indexOf(item);
                      const isSel = index === selected;
                      return (
                        <div
                          key={item.key}
                          id={optionId(item)}
                          role="option"
                          aria-selected={isSel}
                          onMouseMove={() => setSelected(index)}
                          onClick={() => activate(item)}
                          className={`flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-3 text-[14px] ${
                            isSel ? 'bg-hover' : ''
                          }`}
                        >
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center text-[15px] leading-none text-fg-secondary">
                            {item.kind === 'page' ? (
                              <PageIcon icon={item.page.icon} isDatabase={item.page.is_database} size="sm" />
                            ) : item.kind === 'block' ? (
                              <PageIcon icon={item.page?.icon} isDatabase={item.page?.is_database} size="sm" />
                            ) : item.kind === 'file' ? (
                              <FileText className="h-4 w-4 text-fg-tertiary" />
                            ) : (
                              item.icon
                            )}
                          </span>
                          <span className="min-w-0 flex-1 truncate">
                            {item.kind === 'page' && (
                              <>
                                <span className="font-medium">{item.page.title || 'Untitled'}</span>
                                {item.path && <span className="ml-2 text-[12.5px] text-fg-tertiary">{item.path}</span>}
                              </>
                            )}
                            {item.kind === 'block' && (
                              <>
                                <span>{item.snippet}</span>
                                {item.path && <span className="ml-2 text-[12.5px] text-fg-tertiary">in {item.path}</span>}
                              </>
                            )}
                            {item.kind === 'file' && (
                              <>
                                <span className="font-medium">{item.file.name}</span>
                                {item.path && <span className="ml-2 text-[12.5px] text-fg-tertiary">in {item.path}</span>}
                              </>
                            )}
                            {item.kind === 'action' && <span>{item.label}</span>}
                          </span>
                          {isSel && (
                            <span className="shrink-0 text-[12px] text-fg-tertiary" aria-hidden="true">
                              {item.kind === 'action' ? 'Run' : 'Open'} ↵
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-4 border-t border-line px-4 py-2 text-[12px] text-fg-tertiary" aria-hidden="true">
          {filter === 'files' ? (
            <span>Type to filter files by name</span>
          ) : (
            <>
              <span>↑↓ to navigate</span>
              <span>↵ to open</span>
            </>
          )}
          <span className="ml-auto">esc to close</span>
        </div>
      </div>
    </div>
  );
}
