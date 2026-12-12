'use client';

import { useRef, useState } from 'react';
import { ArrowUpRight, Users } from 'lucide-react';
import type { MemberPresence } from '@/lib/presence';
import { FloatingMenu } from '../ui/FloatingMenu';

export interface PresenceIndicatorProps {
  members: MemberPresence[];
  onSelectPage: (pageId: string) => void;
  onOpenTasks?: () => void;
}

function renderStatusLine(
  member: MemberPresence,
  onSelectPage: (pageId: string) => void,
  onOpenTasks: (() => void) | undefined,
  closeMenu: () => void,
) {
  if (!member.online) {
    return <span className="text-[11px] text-fg-tertiary">Offline</span>;
  }
  if (member.activeView === 'page' && member.pageId) {
    return (
      <button
        type="button"
        onClick={() => {
          closeMenu();
          onSelectPage(member.pageId!);
        }}
        className="inline-flex max-w-full items-center gap-0.5 truncate text-[11px] text-accent hover:underline"
      >
        <span className="truncate">Viewing {member.pageTitle || 'Untitled'}</span>
        <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
      </button>
    );
  }
  if (member.activeView === 'tasks') {
    if (onOpenTasks) {
      return (
        <button
          type="button"
          onClick={() => {
            closeMenu();
            onOpenTasks();
          }}
          className="inline-flex items-center gap-0.5 text-[11px] text-accent hover:underline"
        >
          <span>Viewing Tasks</span>
          <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
        </button>
      );
    }
    return <span className="text-[11px] text-success">Viewing Tasks</span>;
  }
  if (member.activeView === 'home') {
    return <span className="text-[11px] text-success">Viewing Home</span>;
  }
  return <span className="text-[11px] text-success">Online</span>;
}

function MemberRow({
  member,
  onSelectPage,
  onOpenTasks,
  closeMenu,
}: {
  member: MemberPresence;
  onSelectPage: (pageId: string) => void;
  onOpenTasks?: () => void;
  closeMenu: () => void;
}) {
  return (
    <div className="flex items-start gap-2.5 rounded-md px-2 py-1.5 hover:bg-hover/60">
      <div className="relative mt-0.5 shrink-0">
        <span
          className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-semibold ${
            member.online
              ? 'bg-accent/15 text-fg'
              : 'bg-hover text-fg-tertiary'
          }`}
        >
          {member.initials}
        </span>
        <span
          aria-hidden="true"
          className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface ${
            member.online ? 'bg-success' : 'bg-fg-tertiary/40'
          }`}
        />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span
            className={`truncate text-[13px] font-medium ${
              member.online ? 'text-fg' : 'text-fg-secondary'
            }`}
          >
            {member.name}
          </span>
          {member.isCurrentUser && (
            <span className="shrink-0 rounded bg-hover px-1.5 py-0.5 text-[10px] font-medium text-fg-secondary">
              you
            </span>
          )}
        </div>
        <p className="truncate text-[11px] text-fg-tertiary">{member.email}</p>
        <div className="mt-0.5">
          {renderStatusLine(member, onSelectPage, onOpenTasks, closeMenu)}
        </div>
      </div>

      <span
        className={`mt-1 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
          member.online
            ? 'bg-success-subtle text-success'
            : 'bg-hover text-fg-tertiary'
        }`}
      >
        {member.online ? 'Online' : 'Offline'}
      </span>
    </div>
  );
}

/** Compact TopBar avatar stack showing registered workspace members and live online/offline status. */
export function PresenceIndicator({
  members,
  onSelectPage,
  onOpenTasks,
}: PresenceIndicatorProps) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);

  if (members.length === 0) return null;

  const onlineMembers = members.filter((m) => m.online);
  const offlineMembers = members.filter((m) => !m.online);
  const visibleAvatars = onlineMembers.slice(0, 3);
  const extraOnline = Math.max(0, onlineMembers.length - visibleAvatars.length);

  return (
    <div className="relative mr-1 flex items-center">
      <button
        ref={btnRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`Workspace members: ${onlineMembers.length} of ${members.length} online`}
        title={`${onlineMembers.length} of ${members.length} members online`}
        onClick={() => setOpen((prev) => !prev)}
        className="btn-press flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface px-2 text-xs text-fg-secondary outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50"
      >
        {visibleAvatars.length > 0 ? (
          <span className="flex items-center -space-x-1.5">
            {visibleAvatars.map((m) => (
              <span
                key={m.email}
                className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-surface bg-accent/15 text-[9.5px] font-semibold text-fg"
              >
                {m.initials}
              </span>
            ))}
            {extraOnline > 0 && (
              <span className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-surface bg-hover text-[9px] font-semibold text-fg-secondary">
                +{extraOnline}
              </span>
            )}
          </span>
        ) : (
          <Users className="h-3.5 w-3.5 text-fg-tertiary" aria-hidden="true" />
        )}

        <span className="flex items-center gap-1">
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${
              onlineMembers.length > 0 ? 'bg-success' : 'bg-fg-tertiary/40'
            }`}
          />
          <span className="hidden font-medium text-fg-secondary sm:inline">
            {onlineMembers.length}/{members.length}
          </span>
        </span>
      </button>

      <FloatingMenu
        open={open}
        onClose={(restore) => {
          setOpen(false);
          if (restore) btnRef.current?.focus();
        }}
        anchorRef={btnRef}
        placement="bottom-end"
        width={300}
        label="Workspace members"
        autoFocus={false}
        className="p-0"
      >
        <div className="flex items-center justify-between border-b border-line px-3 py-2">
          <span className="text-xs font-semibold text-fg">Workspace members</span>
          <span className="rounded-full bg-success-subtle px-2 py-0.5 text-[11px] font-medium text-success">
            {onlineMembers.length} online · {members.length} total
          </span>
        </div>

        <div className="max-h-[340px] space-y-2 overflow-y-auto p-2">
          {onlineMembers.length > 0 && (
            <div>
              <p className="px-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-fg-tertiary">
                Online ({onlineMembers.length})
              </p>
              <div className="space-y-0.5">
                {onlineMembers.map((m) => (
                  <MemberRow
                    key={m.email}
                    member={m}
                    onSelectPage={onSelectPage}
                    onOpenTasks={onOpenTasks}
                    closeMenu={() => setOpen(false)}
                  />
                ))}
              </div>
            </div>
          )}

          {offlineMembers.length > 0 && (
            <div>
              <p className="px-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-fg-tertiary">
                Registered / Offline ({offlineMembers.length})
              </p>
              <div className="space-y-0.5">
                {offlineMembers.map((m) => (
                  <MemberRow
                    key={m.email}
                    member={m}
                    onSelectPage={onSelectPage}
                    onOpenTasks={onOpenTasks}
                    closeMenu={() => setOpen(false)}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </FloatingMenu>
    </div>
  );
}
