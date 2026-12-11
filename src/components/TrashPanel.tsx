'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Search, Trash2, Undo2 } from 'lucide-react';
import type { Page, TrashItem } from '@/lib/types';
import { formatRelativeTime } from '@/lib/relative-time';
import { PageIcon } from './PageIconPicker';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { useToast } from './ui/Toast';

interface TrashPanelProps {
  onClose: () => void;
  /** Opens a trashed page read-only. */
  onOpenPage: (pageId: string) => void;
  /** Called after a page was restored from Trash. */
  onRestored: (page: Page) => void;
  /** Called after an item was deleted permanently. */
  onPurged: (pageId: string) => void;
  /** The element that opened the panel; clicks on it do not count as "outside". */
  triggerRef?: React.RefObject<HTMLElement | null>;
  className?: string;
}

async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error ?? fallback;
  } catch {
    return fallback;
  }
}

export function TrashPanel({
  onClose,
  onOpenPage,
  onRestored,
  onPurged,
  triggerRef,
  className = '',
}: TrashPanelProps) {
  const { toast } = useToast();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<TrashItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingPurge, setPendingPurge] = useState<TrashItem | null>(null);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const requestSeq = useRef(0);

  const load = useCallback(async (q: string) => {
    const seq = ++requestSeq.current;
    try {
      const res = await fetch(`/api/v1/trash${q.trim() ? `?query=${encodeURIComponent(q.trim())}` : ''}`);
      if (!res.ok) throw new Error(await readError(res, 'Failed to load Trash'));
      const data = (await res.json()) as { items: TrashItem[] };
      if (seq !== requestSeq.current) return;
      setItems(data.items ?? []);
      setError(null);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load Trash');
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(query), query ? 200 : 0);
    return () => clearTimeout(timer);
  }, [query, load]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (triggerRef?.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [onClose, triggerRef]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && !pendingPurge) {
      e.stopPropagation();
      onClose();
      triggerRef?.current?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>('[data-trash-row]') ?? []
    );
    if (rows.length === 0) return;
    const active = document.activeElement as HTMLElement | null;
    const currentIndex = active ? rows.findIndex((row) => row === active || row.contains(active)) : -1;
    let nextIndex: number;
    if (e.key === 'ArrowDown') {
      nextIndex = currentIndex < 0 ? 0 : Math.min(rows.length - 1, currentIndex + 1);
    } else if (currentIndex <= 0) {
      e.preventDefault();
      inputRef.current?.focus();
      return;
    } else {
      nextIndex = currentIndex - 1;
    }
    e.preventDefault();
    rows[nextIndex].focus();
  };

  const handleRestore = async (item: TrashItem) => {
    setBusyId(item.id);
    try {
      const res = await fetch(`/api/v1/trash/${item.id}/restore`, { method: 'POST' });
      if (!res.ok) throw new Error(await readError(res, 'Failed to restore page'));
      const data = (await res.json()) as { page: Page };
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      onRestored(data.page);
      toast({
        message: `Restored "${item.title || 'Untitled'}"`,
        actionLabel: 'Open',
        onAction: () => onOpenPage(item.id),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore page');
    } finally {
      setBusyId(null);
    }
  };

  const handlePurge = async () => {
    if (!pendingPurge) return;
    const item = pendingPurge;
    setBusyId(item.id);
    try {
      const res = await fetch(`/api/v1/trash/${item.id}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) throw new Error(await readError(res, 'Failed to delete page'));
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      setPendingPurge(null);
      onPurged(item.id);
      toast({ message: 'Deleted permanently' });
    } catch (err) {
      setPendingPurge(null);
      setError(err instanceof Error ? err.message : 'Failed to delete page');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Trash"
      onKeyDown={handleKeyDown}
      className={`anim-modal-in flex max-h-[min(70vh,520px)] w-[414px] max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-xl border border-line-strong bg-surface text-fg shadow-[var(--shadow-card-hover)] ${className}`}
    >
      <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <Search className="h-4 w-4 shrink-0 text-fg-tertiary" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search pages in Trash"
          aria-label="Search pages in Trash"
          className="min-w-0 flex-1 bg-transparent text-[13.5px] text-fg outline-none placeholder:text-fg-tertiary"
        />
      </div>

      <div className="min-h-[96px] flex-1 overflow-y-auto p-1.5">
        {error && (
          <p role="alert" className="mx-1.5 my-1 rounded-md bg-danger-subtle px-2.5 py-1.5 text-xs text-danger-fg">
            {error}
          </p>
        )}
        {loading ? (
          <p className="px-3 py-6 text-center text-[13px] text-fg-secondary">Loading…</p>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 px-3 py-8 text-center">
            <Trash2 className="h-6 w-6 text-fg-tertiary" aria-hidden="true" />
            <p className="text-[13.5px] font-medium text-fg">
              {query.trim() ? 'No matching pages' : 'Trash is empty'}
            </p>
            <p className="text-xs text-fg-secondary">
              {query.trim()
                ? 'Try a different search.'
                : 'Pages you delete show up here for 30 days.'}
            </p>
          </div>
        ) : (
          <ul ref={listRef} className="space-y-0.5">
            {items.map((item) => (
              <li
                key={item.id}
                className="group flex items-center gap-1 rounded-md hover:bg-hover focus-within:bg-hover"
              >
                <button
                  type="button"
                  data-trash-row
                  onClick={() => onOpenPage(item.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
                >
                  <PageIcon icon={item.icon} isDatabase={item.is_database} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium">
                      {item.title || 'Untitled'}
                    </span>
                    <span className="block truncate text-[11.5px] text-fg-secondary">
                      {item.parent_title ? `in ${item.parent_title} · ` : ''}
                      {formatRelativeTime(item.deleted_at)}
                      {item.descendant_count > 0
                        ? ` · ${item.descendant_count} sub-page${item.descendant_count === 1 ? '' : 's'}`
                        : ''}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  title="Restore"
                  aria-label={`Restore ${item.title || 'Untitled'}`}
                  disabled={busyId === item.id}
                  onClick={() => void handleRestore(item)}
                  className="btn-press shrink-0 rounded-md p-1.5 text-fg-secondary hover:bg-active hover:text-fg disabled:opacity-50"
                >
                  <Undo2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title="Delete forever"
                  aria-label={`Delete ${item.title || 'Untitled'} forever`}
                  disabled={busyId === item.id}
                  onClick={() => setPendingPurge(item)}
                  className="btn-press mr-1 shrink-0 rounded-md p-1.5 text-fg-secondary hover:bg-danger-subtle hover:text-danger-fg disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="border-t border-line px-3 py-2 text-center text-[11.5px] text-fg-secondary">
        Pages in Trash for over 30 days will be automatically deleted
      </p>

      {pendingPurge && (
        <ConfirmDialog
          title="Delete permanently?"
          description="This cannot be undone."
          confirmLabel="Delete permanently"
          busy={busyId === pendingPurge.id}
          onConfirm={() => void handlePurge()}
          onCancel={() => setPendingPurge(null)}
        />
      )}
    </div>
  );
}
