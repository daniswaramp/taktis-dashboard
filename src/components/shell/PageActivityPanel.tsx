'use client';

import { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { describeActivity } from '@/lib/activity';
import { formatRelativeTime } from '@/lib/relative-time';
import type { ActivityLogEntry, Page } from '@/lib/types';

export type ActivityLoader = (pageId: string) => Promise<ActivityLogEntry[]>;

export const fetchPageActivity: ActivityLoader = async (pageId) => {
  const res = await fetch(`/api/v1/activity?entity_id=${encodeURIComponent(pageId)}&limit=20`);
  if (!res.ok) throw new Error('Failed to load page activity');
  const data = (await res.json()) as { entries?: ActivityLogEntry[] };
  return data.entries ?? [];
};

/**
 * Popover under the top bar's clock icon: who created and last edited the page, plus the
 * workspace activity log entries recorded for it (moves, trash/restore, favorites, ...).
 */
export function PageActivityPanel({
  page,
  loader = fetchPageActivity,
  onClose,
  triggerRef,
}: {
  page: Page;
  loader?: ActivityLoader;
  onClose: () => void;
  triggerRef: React.RefObject<HTMLElement | null>;
}) {
  const [entries, setEntries] = useState<ActivityLogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setEntries(null);
    setError(null);
    loader(page.id).then(
      (rows) => !cancelled && setEntries(rows),
      (err) => !cancelled && setError(err instanceof Error ? err.message : 'Failed to load page activity'),
    );
    return () => {
      cancelled = true;
    };
  }, [page.id, page.updated_at, loader]);

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [onClose, triggerRef]);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Page activity"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
          triggerRef.current?.focus();
        }
      }}
      className="anim-modal-in absolute right-0 top-full z-50 mt-1 flex max-h-[min(70vh,480px)] w-[360px] max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-xl bg-surface text-[13.5px] text-fg shadow-popover outline-none"
    >
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <Clock className="h-4 w-4 text-fg-secondary" aria-hidden="true" />
        <h2 className="text-[13.5px] font-semibold">Page updates</h2>
      </div>
      <dl className="space-y-1 border-b border-line px-4 py-3 text-[12.5px]">
        <div className="flex justify-between gap-3">
          <dt className="text-fg-secondary">Created</dt>
          <dd className="truncate text-right">
            {formatRelativeTime(page.created_at)}
            {page.created_by ? ` by ${page.created_by}` : ''}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-fg-secondary">Last edited</dt>
          <dd className="truncate text-right">
            {formatRelativeTime(page.updated_at)}
            {page.updated_by ? ` by ${page.updated_by}` : ''}
          </dd>
        </div>
      </dl>
      <div className="min-h-[64px] flex-1 overflow-y-auto px-2 py-2">
        {error ? (
          <p role="alert" className="mx-2 rounded-md bg-danger-subtle px-2.5 py-1.5 text-xs text-danger-fg">
            {error}
          </p>
        ) : entries === null ? (
          <p className="px-2 py-4 text-center text-[13px] text-fg-secondary">Loading…</p>
        ) : entries.length === 0 ? (
          <p className="px-2 py-4 text-center text-[13px] text-fg-secondary">
            No recorded activity for this page yet.
          </p>
        ) : (
          <ul className="space-y-0.5">
            {entries.map((entry) => (
              <li key={entry.id} className="rounded-md px-2 py-1.5 hover:bg-hover">
                <p className="truncate">
                  <span className="font-medium">{entry.actor}</span>{' '}
                  <span className="text-fg-secondary">{describeActivity(entry)}</span>
                </p>
                <p className="text-[12px] text-fg-tertiary">{formatRelativeTime(entry.created_at)}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
