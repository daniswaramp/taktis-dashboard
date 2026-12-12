'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AtSign, CheckCircle2, MessageSquare, RotateCcw, Trash2, User, X } from 'lucide-react';
import { formatMentionDisplayName, splitCommentMentions } from '@/lib/mentions';
import { formatRelativeTime } from '@/lib/relative-time';
import type { PageComment } from '@/lib/types';

export interface CommentsDrawerProps {
  open: boolean;
  pageTitle: string;
  comments: PageComment[];
  members?: string[];
  loading?: boolean;
  onClose: () => void;
  onCreateComment: (body: string) => Promise<void>;
  onResolveComment: (id: string, resolved: boolean) => Promise<void>;
  onDeleteComment: (id: string) => Promise<void>;
}

type CommentFilter = 'open' | 'resolved';

function formatAuthorName(email: string): string {
  const local = email.split('@')[0]?.trim();
  if (!local) return email || 'Unknown';
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function CommentsDrawer({
  open,
  pageTitle,
  comments,
  members = [],
  loading = false,
  onClose,
  onCreateComment,
  onResolveComment,
  onDeleteComment,
}: CommentsDrawerProps) {
  const [filter, setFilter] = useState<CommentFilter>('open');
  const [draft, setDraft] = useState('');
  const [mentionQuery, setMentionQuery] = useState<{ start: number; end: number; query: string } | null>(null);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const tabsId = useId();

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
  }, [open]);

  const mentionMatches = useMemo(() => {
    if (!mentionQuery) return [];
    const q = mentionQuery.query.trim().toLowerCase();
    return members
      .map((email) => ({ email, name: formatMentionDisplayName(email) }))
      .filter(
        (m) =>
          !q ||
          m.name.toLowerCase().includes(q) ||
          m.email.toLowerCase().includes(q)
      );
  }, [members, mentionQuery]);

  if (!open) return null;

  const updateMentionFromCursor = (value: string, cursor: number | null) => {
    if (cursor === null || members.length === 0) {
      setMentionQuery(null);
      return;
    }
    const before = value.slice(0, cursor);
    const match = before.match(/(?:^|\s)@([^\s@]*)$/);
    if (!match) {
      setMentionQuery(null);
      return;
    }
    const query = match[1] ?? '';
    const start = cursor - query.length - 1;
    setMentionQuery({ start, end: cursor, query });
    setMentionIdx(0);
  };

  const applyMentionChoice = (email: string) => {
    if (!mentionQuery) return;
    const displayName = formatMentionDisplayName(email);
    const sameNameCount = members.filter(
      (m) => formatMentionDisplayName(m).toLowerCase() === displayName.toLowerCase()
    ).length;
    const token = sameNameCount > 1 ? `@${email} ` : `@${displayName} `;
    const nextDraft =
      draft.slice(0, mentionQuery.start) + token + draft.slice(mentionQuery.end);
    const nextCursor = mentionQuery.start + token.length;
    setDraft(nextDraft);
    setMentionQuery(null);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const openComments = comments.filter((c) => !c.resolved_at);
  const resolvedComments = comments.filter((c) => Boolean(c.resolved_at));
  const visibleComments = filter === 'open' ? openComments : resolvedComments;

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onCreateComment(trimmed);
      setDraft('');
      setFilter('open');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post comment');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolveToggle = async (comment: PageComment) => {
    if (busyId) return;
    setBusyId(comment.id);
    setError(null);
    try {
      await onResolveComment(comment.id, !comment.resolved_at);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update comment');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    setError(null);
    try {
      await onDeleteComment(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete comment');
    } finally {
      setBusyId(null);
    }
  };

  const tabButton = (id: CommentFilter, label: string, count: number) => (
    <button
      type="button"
      role="tab"
      id={`${tabsId}-${id}`}
      aria-selected={filter === id}
      aria-controls={`${tabsId}-panel`}
      onClick={() => setFilter(id)}
      className={`relative py-2 text-[13.5px] outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
        filter === id ? 'font-medium text-fg' : 'text-fg-secondary hover:text-fg'
      }`}
    >
      {label}
      <span className="ml-1.5 rounded-full bg-active px-1.5 text-[11px] font-medium text-fg-secondary">
        {count}
      </span>
      {filter === id && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-fg" />}
    </button>
  );

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      role="dialog"
      aria-label="Page comments"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
      className="anim-panel-in fixed bottom-0 right-0 top-0 z-40 flex w-[min(400px,100vw)] flex-col border-l border-line bg-bg text-[13.5px] text-fg shadow-popover outline-none"
    >
      <div className="flex items-start justify-between gap-2 px-4 pt-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <MessageSquare className="size-4 shrink-0 text-fg-secondary" aria-hidden />
            <h2 className="text-[15px] font-semibold">Comments</h2>
          </div>
          <p className="mt-0.5 truncate text-xs text-fg-secondary">
            {pageTitle || 'Untitled'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close comments"
          className="btn-press rounded p-1 text-fg-secondary outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>

      <div role="tablist" aria-label="Comment filter" className="mt-1 flex gap-4 border-b border-line px-4">
        {tabButton('open', 'Open', openComments.length)}
        {tabButton('resolved', 'Resolved', resolvedComments.length)}
      </div>

      <div
        id={`${tabsId}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-${filter}`}
        className="flex-1 overflow-y-auto p-3"
      >
        {error && (
          <p role="alert" className="mb-3 rounded-md bg-danger-subtle px-2.5 py-1.5 text-xs text-danger-fg">
            {error}
          </p>
        )}

        {loading ? (
          <p className="py-10 text-center text-[13px] text-fg-secondary">Loading comments…</p>
        ) : visibleComments.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 py-10 text-center">
            <MessageSquare className="size-6 text-fg-tertiary" aria-hidden />
            <p className="text-[13px] text-fg-secondary">
              {filter === 'open'
                ? 'No open comments yet. Start a conversation below.'
                : 'No resolved comments.'}
            </p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {visibleComments.map((comment) => {
              const isResolved = Boolean(comment.resolved_at);
              const isBusy = busyId === comment.id;
              const authorLabel = formatAuthorName(comment.author_email);
              return (
                <li
                  key={comment.id}
                  className="rounded-lg border border-line bg-surface p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden
                        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-active text-[11px] font-semibold uppercase text-fg-secondary"
                      >
                        {authorLabel.slice(0, 1)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-fg" title={comment.author_email}>
                          {authorLabel}
                        </p>
                        <p className="text-[11px] text-fg-tertiary">
                          {formatRelativeTime(comment.created_at) || 'just now'}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleResolveToggle(comment)}
                        title={isResolved ? 'Reopen comment' : 'Resolve comment'}
                        aria-label={isResolved ? 'Reopen comment' : 'Resolve comment'}
                        className="rounded p-1 text-fg-secondary transition-colors hover:bg-hover hover:text-fg disabled:opacity-50"
                      >
                        {isResolved ? (
                          <RotateCcw className="size-3.5" aria-hidden />
                        ) : (
                          <CheckCircle2 className="size-3.5" aria-hidden />
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(comment.id)}
                        title="Delete comment"
                        aria-label="Delete comment"
                        className="rounded p-1 text-fg-secondary transition-colors hover:bg-danger-subtle hover:text-danger-fg disabled:opacity-50"
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                      </button>
                    </div>
                  </div>

                  <p className="mt-2 whitespace-pre-wrap break-words text-sm text-fg">
                    {splitCommentMentions(comment.body, members).map((seg, i) =>
                      seg.email ? (
                        <span
                          key={i}
                          title={seg.email}
                          className="rounded bg-accent/15 px-1 py-0.5 text-[13px] font-medium text-accent"
                        >
                          {seg.text}
                        </span>
                      ) : (
                        <span key={i}>{seg.text}</span>
                      )
                    )}
                  </p>

                  {isResolved && comment.resolved_at && (
                    <p className="mt-2 text-[11px] text-success">
                      Resolved {formatRelativeTime(comment.resolved_at) || 'just now'}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="relative border-t border-line bg-bg p-3">
        {mentionQuery && mentionMatches.length > 0 && (
          <div
            role="listbox"
            aria-label="Mention teammate"
            className="absolute bottom-full left-3 right-3 z-50 mb-1.5 max-h-48 overflow-y-auto rounded-lg border border-line bg-surface p-1 shadow-popover"
          >
            <p className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-fg-tertiary">
              Mention user (sends to Inbox)
            </p>
            {mentionMatches.map((m, idx) => (
              <button
                key={m.email}
                type="button"
                role="option"
                aria-selected={idx === mentionIdx}
                onMouseDown={(e) => {
                  e.preventDefault();
                  applyMentionChoice(m.email);
                }}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs ${
                  idx === mentionIdx ? 'bg-hover text-fg' : 'text-fg-secondary hover:bg-hover/60'
                }`}
              >
                <User className="size-3.5 shrink-0 text-fg-tertiary" aria-hidden />
                <span className="truncate font-medium text-fg">{m.name}</span>
                <span className="ml-auto truncate text-[11px] text-fg-tertiary">{m.email}</span>
              </button>
            ))}
          </div>
        )}
        <label htmlFor="page-comment-composer" className="sr-only">
          Add a comment
        </label>
        <textarea
          ref={textareaRef}
          id="page-comment-composer"
          rows={3}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            updateMentionFromCursor(e.target.value, e.target.selectionStart);
          }}
          onClick={(e) =>
            updateMentionFromCursor(e.currentTarget.value, e.currentTarget.selectionStart)
          }
          onKeyDown={(e) => {
            if (mentionQuery && mentionMatches.length > 0) {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setMentionIdx((i) => (i + 1) % mentionMatches.length);
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setMentionIdx((i) => (i - 1 + mentionMatches.length) % mentionMatches.length);
                return;
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                const picked = mentionMatches[mentionIdx];
                if (picked) applyMentionChoice(picked.email);
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setMentionQuery(null);
                return;
              }
            }
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          placeholder="Add a comment… Type @ to mention a teammate"
          disabled={submitting}
          className="w-full resize-none rounded-md border border-line bg-surface px-2.5 py-2 text-sm text-fg outline-none placeholder:text-fg-tertiary focus:border-accent disabled:opacity-50"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {members.length > 0 && (
              <button
                type="button"
                title="Mention a teammate (@)"
                onClick={() => {
                  const el = textareaRef.current;
                  const pos = el?.selectionStart ?? draft.length;
                  const prefix = pos > 0 && !/\s/.test(draft[pos - 1]) ? ' @' : '@';
                  const next = draft.slice(0, pos) + prefix + draft.slice(pos);
                  const nextPos = pos + prefix.length;
                  setDraft(next);
                  updateMentionFromCursor(next, nextPos);
                  requestAnimationFrame(() => {
                    if (textareaRef.current) {
                      textareaRef.current.focus();
                      textareaRef.current.setSelectionRange(nextPos, nextPos);
                    }
                  });
                }}
                className="btn-press inline-flex items-center gap-1 rounded border border-line px-1.5 py-1 text-[11px] font-medium text-fg-secondary hover:bg-hover hover:text-fg"
              >
                <AtSign className="size-3" aria-hidden />
                <span>Mention</span>
              </button>
            )}
            <span className="text-[11px] text-fg-tertiary">⌘/Ctrl + Enter</span>
          </div>
          <button
            type="submit"
            disabled={submitting || !draft.trim()}
            className="btn-press rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-on-accent hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Posting…' : 'Submit'}
          </button>
        </div>
      </form>
    </aside>
  );
}
