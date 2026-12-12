'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AtSign, Bell, MessageSquare, Trash2, X } from 'lucide-react';
import { describeActivity } from '@/lib/activity';
import { formatMentionDisplayName } from '@/lib/mentions';
import { formatRelativeTime } from '@/lib/relative-time';
import type { ActivityLogEntry, Page, ReminderContent } from '@/lib/types';

export interface ReminderItem {
  block_id: string;
  page_id: string;
  page_title: string;
  content: ReminderContent;
}

type Tab = 'mentions' | 'updates' | 'reminders';

export function isMentionActivity(entry: Pick<ActivityLogEntry, 'action'>): boolean {
  return entry.action === 'mention_in_comment' || entry.action === 'mention_in_page';
}

export function getMentionTargetEmail(entry: Pick<ActivityLogEntry, 'action' | 'diff'>): string | null {
  if (!isMentionActivity(entry)) return null;
  const raw = entry.diff?.mentioned_email;
  return typeof raw === 'string' && raw.trim() ? raw.trim().toLowerCase() : null;
}

/**
 * Inbox flyout next to the sidebar: @user mentions (from comments & pages),
 * workspace updates, and reminders with per-item delete & clear-done controls.
 */
export function InboxPanel({
  left,
  currentUserEmail,
  activity,
  reminders,
  showCompleted,
  onShowCompletedChange,
  pagesById,
  onToggleReminder,
  onDeleteReminder,
  onClearDoneReminders,
  onDeleteActivity,
  onClearActivityIds,
  onOpenPage,
  onOpenPageComments,
  onClose,
  onRefresh,
  triggerRef,
}: {
  /** Distance from the left edge of the window (the sidebar width). */
  left: number;
  currentUserEmail?: string;
  activity: ActivityLogEntry[];
  reminders: ReminderItem[];
  showCompleted: boolean;
  onShowCompletedChange: (next: boolean) => void;
  pagesById: ReadonlyMap<string, Page>;
  onToggleReminder: (item: ReminderItem) => void;
  onDeleteReminder?: (item: ReminderItem) => void;
  onClearDoneReminders?: () => void;
  onDeleteActivity?: (id: string) => void;
  onClearActivityIds?: (ids: string[]) => void;
  onOpenPage: (pageId: string) => void;
  onOpenPageComments?: (pageId: string) => void;
  onClose: () => void;
  /** Reload updates and reminders when the panel opens. */
  onRefresh: () => void;
  triggerRef?: React.RefObject<HTMLElement | null>;
}) {
  const normalizedUser = (currentUserEmail ?? '').trim().toLowerCase();

  const allMentions = useMemo(() => activity.filter(isMentionActivity), [activity]);
  const myMentions = useMemo(() => {
    if (!normalizedUser) return allMentions;
    return allMentions.filter((m) => getMentionTargetEmail(m) === normalizedUser);
  }, [allMentions, normalizedUser]);

  const [tab, setTab] = useState<Tab>(() => (myMentions.length > 0 ? 'mentions' : 'updates'));
  const [onlyMyMentions, setOnlyMyMentions] = useState(true);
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

  const openReminders = reminders.filter((r) => !r.content.completed);
  const doneReminders = reminders.filter((r) => r.content.completed);
  const overdue = openReminders.filter((r) => r.content.due_at && Date.parse(r.content.due_at) < Date.now());
  const visibleMentions = onlyMyMentions && normalizedUser ? myMentions : allMentions;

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
      className="anim-panel-in fixed bottom-0 top-0 z-30 flex w-[min(410px,100vw)] max-md:!left-0 flex-col border-r border-line bg-bg text-[13.5px] text-fg shadow-popover outline-none"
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
        {tabBtn('mentions', 'Mentions', myMentions.length)}
        {tabBtn('updates', 'Updates')}
        {tabBtn('reminders', 'Reminders', openReminders.length)}
      </div>

      <div
        id={`${tabsId}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-${tab}`}
        className="flex-1 overflow-y-auto p-3"
      >
        {tab === 'mentions' ? (
          <>
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <label className="flex items-center gap-1.5 text-[12px] text-fg-secondary">
                <input
                  type="checkbox"
                  checked={onlyMyMentions}
                  onChange={(e) => setOnlyMyMentions(e.target.checked)}
                  className="accent-accent"
                />
                Only @me
              </label>
              {onClearActivityIds && visibleMentions.length > 0 && (
                <button
                  type="button"
                  onClick={() => onClearActivityIds(visibleMentions.map((m) => m.id))}
                  className="rounded px-1.5 py-0.5 text-[11.5px] text-fg-secondary hover:bg-danger-subtle hover:text-danger-fg"
                >
                  Clear all
                </button>
              )}
            </div>

            {visibleMentions.length === 0 ? (
              <div className="flex flex-col items-center gap-1.5 py-10 text-center">
                <AtSign className="h-6 w-6 text-fg-tertiary" aria-hidden="true" />
                <p className="text-[13px] text-fg-secondary">
                  No mentions yet. Type <span className="font-medium text-fg">@user</span> in any page or comment to notify a teammate.
                </p>
              </div>
            ) : (
              <ul className="space-y-1.5">
                {visibleMentions.map((entry) => {
                  const page = pagesById.get(entry.entity_id);
                  const targetEmail = getMentionTargetEmail(entry);
                  const snippet = typeof entry.diff?.snippet === 'string' ? entry.diff.snippet : '';
                  const isComment = entry.action === 'mention_in_comment';
                  const targetLabel =
                    targetEmail && targetEmail === normalizedUser
                      ? 'you'
                      : targetEmail
                        ? formatMentionDisplayName(targetEmail)
                        : 'someone';
                  const actorName = formatMentionDisplayName(entry.actor);

                  return (
                    <li
                      key={entry.id}
                      className="group/item flex items-start gap-2 rounded-lg border border-line bg-surface p-2.5 text-[13px] hover:border-line-strong"
                    >
                      <button
                        type="button"
                        disabled={!page}
                        onClick={() => {
                          if (!page) return;
                          if (isComment && onOpenPageComments) {
                            onOpenPageComments(page.id);
                          } else {
                            onOpenPage(page.id);
                          }
                        }}
                        className="flex min-w-0 flex-1 items-start gap-2.5 text-left outline-none disabled:cursor-default"
                      >
                        <span
                          aria-hidden="true"
                          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[11px] font-semibold uppercase text-accent"
                        >
                          {isComment ? <MessageSquare className="h-3.5 w-3.5" /> : <AtSign className="h-3.5 w-3.5" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block leading-snug">
                            <span className="font-medium text-fg">{actorName}</span>{' '}
                            <span className="text-fg-secondary">
                              mentioned{' '}
                              <span className="font-medium text-accent">{targetLabel}</span>{' '}
                              {isComment ? 'in a comment on' : 'on'}{' '}
                              <span className="font-medium text-fg">
                                {page ? `“${page.title || 'Untitled'}”` : 'a page'}
                              </span>
                            </span>
                          </span>
                          {snippet && (
                            <span className="mt-1 line-clamp-2 block rounded border-l-2 border-accent/40 bg-sidebar/60 px-2 py-1 text-[12px] text-fg-secondary">
                              {snippet}
                            </span>
                          )}
                          <span className="mt-1 block text-[11px] text-fg-tertiary">
                            {formatRelativeTime(entry.created_at) || 'just now'}
                          </span>
                        </span>
                      </button>

                      {onDeleteActivity && (
                        <button
                          type="button"
                          title="Delete mention"
                          aria-label="Delete mention"
                          onClick={() => onDeleteActivity(entry.id)}
                          className="shrink-0 rounded p-1 text-fg-tertiary opacity-70 transition-opacity hover:bg-danger-subtle hover:text-danger-fg group-hover/item:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ) : tab === 'updates' ? (
          activity.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-fg-secondary">No activity logged yet.</p>
          ) : (
            <>
              {onClearActivityIds && (
                <div className="mb-2 flex justify-end px-1">
                  <button
                    type="button"
                    onClick={() => onClearActivityIds(activity.map((a) => a.id))}
                    className="rounded px-1.5 py-0.5 text-[11.5px] text-fg-secondary hover:bg-danger-subtle hover:text-danger-fg"
                  >
                    Clear updates
                  </button>
                </div>
              )}
              <ul className="space-y-0.5">
                {activity.map((entry) => {
                  const page = pagesById.get(entry.entity_id);
                  const subject = page ? `“${page.title || 'Untitled'}”` : 'a page';
                  return (
                    <li
                      key={entry.id}
                      className="group/upd flex items-start gap-1 rounded-lg px-2 py-2 hover:bg-hover"
                    >
                      <button
                        type="button"
                        disabled={!page}
                        onClick={() => page && onOpenPage(page.id)}
                        className="flex min-w-0 flex-1 items-start gap-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-default"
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

                      {onDeleteActivity && (
                        <button
                          type="button"
                          title="Delete update"
                          aria-label="Delete update"
                          onClick={() => onDeleteActivity(entry.id)}
                          className="shrink-0 rounded p-1 text-fg-tertiary opacity-0 transition-opacity hover:bg-danger-subtle hover:text-danger-fg group-hover/upd:opacity-100 focus:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )
        ) : (
          <>
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <p className="text-[12px] text-fg-secondary">
                {openReminders.length} open{overdue.length > 0 ? ` · ${overdue.length} overdue` : ''}
              </p>
              <div className="flex items-center gap-2">
                {onClearDoneReminders && doneReminders.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearDoneReminders}
                    className="rounded px-1.5 py-0.5 text-[11.5px] text-danger-fg hover:bg-danger-subtle"
                  >
                    Clear done ({doneReminders.length})
                  </button>
                )}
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
            </div>
            {reminders.length === 0 ? (
              <div className="flex flex-col items-center gap-1.5 py-10 text-center">
                <Bell className="h-6 w-6 text-fg-tertiary" aria-hidden="true" />
                <p className="text-[13px] text-fg-secondary">
                  {showCompleted
                    ? 'No reminders found. Type /reminder in any page to add one.'
                    : 'No open reminders. Completed tasks stay hidden unless "Show done" is checked.'}
                </p>
              </div>
            ) : (
              <ul className="space-y-1.5">
                {reminders.map((r) => {
                  const isOverdue =
                    !r.content.completed && Boolean(r.content.due_at) && Date.parse(r.content.due_at as string) < Date.now();
                  return (
                    <li
                      key={r.block_id}
                      className="group/rem rounded-lg border border-line bg-surface p-2.5 text-[13px]"
                    >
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

                        {onDeleteReminder && (
                          <button
                            type="button"
                            title="Delete from Inbox"
                            aria-label={`Delete ${r.content.title || 'reminder'}`}
                            onClick={() => onDeleteReminder(r)}
                            className="shrink-0 rounded p-1 text-fg-tertiary opacity-70 transition-opacity hover:bg-danger-subtle hover:text-danger-fg group-hover/rem:opacity-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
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
