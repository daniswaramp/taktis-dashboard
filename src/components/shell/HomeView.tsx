'use client';

import { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { formatRelativeTimeShort } from '@/lib/relative-time';
import { getPagePath } from '@/lib/page-tree';
import type { Page } from '@/lib/types';
import { PageIcon } from '../PageIconPicker';
import type { ReminderItem } from './InboxPanel';

function greeting(hour: number): string {
  if (hour < 5) return 'Good night';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

/** Home dashboard: greeting, recently visited pages and upcoming reminders. */
export function HomeView({
  pages,
  recentIds,
  reminders,
  onSelectPage,
  onToggleReminder,
  onNewPage,
}: {
  pages: Page[];
  recentIds: string[];
  reminders: ReminderItem[];
  onSelectPage: (pageId: string) => void;
  onToggleReminder: (item: ReminderItem) => void;
  onNewPage: () => void;
}) {
  // Rendered after mount so the greeting uses the visitor's local time without a hydration mismatch.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), []);

  const pagesById = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages]);
  const live = pages.filter((p) => !p.archived && !p.is_template);
  const recent = useMemo(() => {
    const visited = recentIds
      .map((id) => pagesById.get(id))
      .filter((p): p is Page => Boolean(p) && !p!.archived && !p!.is_template);
    const rest = [...live]
      .filter((p) => !visited.some((v) => v.id === p.id))
      .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
    return [...visited, ...rest].slice(0, 8);
  }, [recentIds, pagesById, live]);

  const upcoming = useMemo(
    () =>
      reminders
        .filter((r) => !r.content.completed)
        .sort((a, b) => {
          const da = a.content.due_at ? Date.parse(a.content.due_at) : Number.POSITIVE_INFINITY;
          const db = b.content.due_at ? Date.parse(b.content.due_at) : Number.POSITIVE_INFINITY;
          return da - db;
        })
        .slice(0, 6),
    [reminders],
  );

  if (live.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <p className="text-base font-medium">Your workspace is empty</p>
        <p className="mt-1 text-sm text-fg-secondary">
          Create your first page to start taking notes, managing databases, and uploading files.
        </p>
        <button
          type="button"
          onClick={onNewPage}
          className="btn-press mt-4 rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent outline-none hover:bg-accent-hover focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          + Create first page
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[900px] px-6 pb-16 pt-10 sm:px-12 sm:pt-16">
      <h1 className="text-[30px] font-bold tracking-tight">{now ? greeting(now.getHours()) : 'Welcome'}</h1>

      <section aria-labelledby="home-recent" className="mt-9">
        <h2 id="home-recent" className="mb-3 text-[13px] font-semibold text-fg-secondary">
          Recently visited
        </h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {recent.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => onSelectPage(p.id)}
                className="btn-press flex h-[116px] w-full flex-col justify-between rounded-xl border border-line bg-surface p-3 text-left outline-none transition-shadow hover:shadow-[var(--shadow-card-hover)] focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                <span className="flex h-7 w-7 items-center justify-center text-[22px] leading-none">
                  <PageIcon icon={p.icon} isDatabase={p.is_database} size="md" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-medium">{p.title || 'Untitled'}</span>
                  <span className="block truncate text-[12px] text-fg-tertiary">
                    {getPagePath(pages, p.id) || `Edited ${formatRelativeTimeShort(p.updated_at, now ?? new Date())}`}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="home-upcoming" className="mt-10">
        <h2 id="home-upcoming" className="mb-3 text-[13px] font-semibold text-fg-secondary">
          Upcoming
        </h2>
        {upcoming.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-[13px] text-fg-secondary">
            No upcoming reminders. Type /reminder in any page to add one.
          </p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {upcoming.map((r) => {
              const due = r.content.due_at ? new Date(r.content.due_at) : null;
              const overdue = due !== null && due.getTime() < (now ?? new Date()).getTime();
              return (
                <li key={r.block_id} className="flex items-center gap-3 px-3.5 py-2.5 text-[14px]">
                  <input
                    type="checkbox"
                    checked={r.content.completed}
                    onChange={() => onToggleReminder(r)}
                    aria-label={`Mark ${r.content.title || 'reminder'} completed`}
                    className="h-4 w-4 shrink-0 accent-accent"
                  />
                  <button
                    type="button"
                    onClick={() => onSelectPage(r.page_id)}
                    className="min-w-0 flex-1 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                  >
                    <span className="block truncate font-medium">{r.content.title || 'Untitled reminder'}</span>
                    <span className="block truncate text-[12px] text-fg-tertiary">in {r.page_title}</span>
                  </button>
                  {due && (
                    <span className={`shrink-0 text-[12.5px] ${overdue ? 'font-medium text-danger-fg' : 'text-fg-secondary'}`}>
                      {overdue ? 'Overdue · ' : ''}
                      {due.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <button
        type="button"
        onClick={onNewPage}
        className="btn-press mt-10 inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13.5px] text-fg-secondary outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        New page
      </button>
    </div>
  );
}
