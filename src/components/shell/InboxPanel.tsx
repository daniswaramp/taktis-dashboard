'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { describeActivity } from '@/lib/activity';
import { formatRelativeTime } from '@/lib/relative-time';
import type { ActivityLogEntry, Page, ReminderContent } from '@/lib/types';

export interface ReminderItem {
  block_id: string;
  page_id: string;
  page_title: string;
  content: ReminderContent;
}

type Tab = 'updates' | 'reminders';

/**
 * Inbox flyout next to the sidebar: workspace updates (human and AI agent activity) and
 * reminders (the former Reminders drawer, with the "Done" toggle).
 */
export function InboxPanel({
  left,
  activity,
  reminders,
  showCompleted,
  onShowCompletedChange,
  pagesById,
  onToggleReminder,
  onOpenPage,
  onClose,
  onRefresh,
  triggerRef,
}: {
  /** Distance from the left edge of the window (the sidebar width). */
  left: number;
  activity: ActivityLogEntry[];
  reminders: ReminderItem[];
  showCompleted: boolean;
  onShowCompletedChange: (next: boolean) => void;
  pagesById: ReadonlyMap<string, Page>;
  onToggleReminder: (item: ReminderItem) => void;
  onOpenPage: (pageId: string) => void;
  onClose: () => void;
  /** Reload updates and reminders when the panel opens. */
  onRefresh: () => void;
  triggerRef?: React.RefObject<HTMLElement | null>;
}) {
  const [tab, setTab] = useState<Tab>('updates');
  const panelRef = useRef<HTMLElement | null>(null);
  const tabsId = useId();

  useEffect(() => {
    onRefresh();
    panelRef.current?.focus();
    // Only when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest('aside[aria-label="Sidebar"]')) return;
      onClose();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [onClose]);

  const open = reminders.filter((r) => !r.content.completed);
  const overdue = open.filter((r) => r.content.due_at && Date.parse(r.content.due_at) < Date.now());

  const tabBtn = (id: Tab, label: string, count?: number) => (
    <button
      type="button"
      role="tab"
      id={`${tabsId}-${id}`}
      aria-selected={tab === id}
      aria-controls={`${tabsId}-panel`}
      onClick={() => setTab(id)}
      className={`relative py-2 text-[13.5px] outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
        tab === id ? 'font-medium text-fg' : 'text-fg-secondary hover:text-fg'
      }`}
    >
      {label}
      {count !== undefined && count > 0 && (
        <span className="ml-1.5 rounded-full bg-active px-1.5 text-[11px] font-medium text-fg-secondary">{count}</span>
      )}
      {tab === id && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-fg" />}
    </button>
  );

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      aria-label="Inbox"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
          triggerRef?.current?.focus();
        }
      }}
      style={{ left }}
      className="anim-panel-in fixed bottom-0 top-0 z-30 flex w-[min(400px,100vw)] max-md:!left-0 flex-col border-r border-line bg-bg text-[13.5px] text-fg shadow-popover outline-none"
    >
      <div className="flex items-center justify-between px-4 pt-3">
        <h2 className="text-[15px] font-semibold">Inbox</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inbox"
          className="btn-press rounded p-1 text-fg-secondary outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div role="tablist" aria-label="Inbox sections" className="flex gap-4 border-b border-line px-4">
        {tabBtn('updates', 'Updates')}
        {tabBtn('reminders', 'Reminders', open.length)}
      </div>

      <div
        id={`${tabsId}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-${tab}`}
        className="flex-1 overflow-y-auto p-3"
      >
        {tab === 'updates' ? (
          activity.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-fg-secondary">No activity logged yet.</p>
          ) : (
            <ul className="space-y-0.5">
              {activity.map((entry) => {
                const page = pagesById.get(entry.entity_id);
                const subject = page ? `“${page.title || 'Untitled'}”` : 'a page';
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      disabled={!page}
                      onClick={() => page && onOpenPage(page.id)}
                      className="flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-default disabled:hover:bg-transparent"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-active text-[11px] font-semibold uppercase text-fg-secondary"
                      >
                        {entry.actor.slice(0, 1)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block">
                          <span className="font-medium">{entry.actor}</span>{' '}
                          <span className="text-fg-secondary">{describeActivity(entry, subject)}</span>
                        </span>
                        <span className="block text-[12px] text-fg-tertiary">
                          {formatRelativeTime(entry.created_at)}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        ) : (
          <>
            <div className="mb-2 flex items-center justify-between px-1">
              <p className="text-[12px] text-fg-secondary">
                {open.length} open{overdue.length > 0 ? ` · ${overdue.length} overdue` : ''}
              </p>
              <label className="flex items-center gap-1.5 text-[12px] text-fg-secondary">
                <input
                  type="checkbox"
                  checked={showCompleted}
                  onChange={(e) => onShowCompletedChange(e.target.checked)}
                  className="accent-accent"
                />
                Show done
              </label>
            </div>
            {reminders.length === 0 ? (
              <div className="flex flex-col items-center gap-1.5 py-10 text-center">
                <Bell className="h-6 w-6 text-fg-tertiary" aria-hidden="true" />
                <p className="text-[13px] text-fg-secondary">No reminders found. Type /reminder in any page to add one.</p>
              </div>
            ) : (
              <ul className="space-y-1.5">
                {reminders.map((r) => {
                  const isOverdue =
                    !r.content.completed && Boolean(r.content.due_at) && Date.parse(r.content.due_at as string) < Date.now();
                  return (
                    <li key={r.block_id} className="rounded-lg border border-line p-2.5 text-[13px]">
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={r.content.completed}
                          onChange={() => onToggleReminder(r)}
                          aria-label={`Mark ${r.content.title || 'reminder'} completed`}
                          className="mt-0.5 h-3.5 w-3.5 rounded accent-accent"
                        />
                        <div className="min-w-0 flex-1">
                          <p className={`font-medium ${r.content.completed ? 'text-fg-secondary line-through' : ''}`}>
                            {r.content.title || 'Untitled reminder'}
                          </p>
                          {r.content.due_at && (
                            <p className={`mt-0.5 text-[12px] ${isOverdue ? 'font-medium text-danger-fg' : 'text-fg-secondary'}`}>
                              {isOverdue ? 'Overdue · ' : ''}
                              {new Date(r.content.due_at).toLocaleString()}
                            </p>
                          )}
                          {r.content.note && <p className="mt-1 text-[12px] text-fg-secondary">{r.content.note}</p>}
                          <button
                            type="button"
                            onClick={() => onOpenPage(r.page_id)}
                            className="mt-1.5 max-w-full truncate rounded text-[12px] font-medium text-fg-secondary underline outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/50"
                          >
                            ↗ {r.page_title}
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
