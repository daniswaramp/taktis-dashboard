'use client';

import { useEffect, useRef } from 'react';
import {
  Bell,
  CheckSquare,
  ChevronRight,
  Code2,
  Columns2,
  Columns3,
  Database,
  FileText,
  FolderOpen,
  Heading1,
  Heading2,
  Heading3,
  Kanban,
  Lightbulb,
  List,
  ListOrdered,
  Minus,
  Paperclip,
  Quote,
  Square,
  Table,
  Type,
} from 'lucide-react';
import type { SlashItem } from '@/lib/editor/slashItems';

const ICONS: Record<string, typeof Type> = {
  text: Type,
  h1: Heading1,
  h2: Heading2,
  h3: Heading3,
  todo: CheckSquare,
  table: Table,
  bullet: List,
  numbered: ListOrdered,
  toggle: ChevronRight,
  quote: Quote,
  callout: Lightbulb,
  code: Code2,
  divider: Minus,
  col_1: Square,
  col_2: Columns2,
  col_3: Columns3,
  database_view: Database,
  kanban: Kanban,
  file: Paperclip,
  file_folder: FolderOpen,
  reminder: Bell,
  child_page: FileText,
};

export interface SlashMenuProps {
  items: SlashItem[];
  index: number;
  rect: DOMRect | null;
  onPick: (item: SlashItem) => void;
  onHover: (index: number) => void;
}

const MENU_HEIGHT = 380;

export function SlashMenu({ items, index, rect, onPick, onHover }: SlashMenuProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const pos = (() => {
    if (!rect) return null;
    const spaceBelow = window.innerHeight - rect.bottom - 14;
    const spaceAbove = rect.top - 14;
    const above = spaceBelow < 300 && spaceAbove > spaceBelow;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - 336));
    return above
      ? { left, bottom: window.innerHeight - rect.top + 6, maxHeight: Math.min(MENU_HEIGHT, spaceAbove) }
      : { left, top: rect.bottom + 6, maxHeight: Math.min(MENU_HEIGHT, spaceBelow) };
  })();

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  if (!pos) return null;
  let lastGroup: string | undefined;

  return (
    <div
      role="listbox"
      aria-label="Insert block"
      style={pos}
      className="fixed z-50 flex w-80 flex-col overflow-hidden rounded-lg border border-line bg-surface text-fg shadow-[var(--shadow-card-hover)]"
      onMouseDown={(e) => e.preventDefault()}
    >
      <div ref={listRef} className="overflow-y-auto p-1.5">
        {items.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-fg-secondary">No results</p>
        ) : (
          items.map((item, i) => {
            const Icon = ICONS[item.id] ?? Type;
            const group = item.group ?? 'Basic blocks';
            const showGroup = group !== lastGroup;
            lastGroup = group;
            return (
              <div key={item.id}>
                {showGroup && (
                  <p className="px-2 pb-1 pt-2 text-xs font-medium text-fg-secondary first:pt-1.5">
                    {group}
                  </p>
                )}
                <button
                  type="button"
                  role="option"
                  aria-selected={i === index}
                  data-index={i}
                  onMouseEnter={() => onHover(i)}
                  onClick={() => onPick(item)}
                  className={`flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left ${
                    i === index ? 'bg-hover' : ''
                  }`}
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-md border border-line bg-bg text-fg-secondary">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-fg">{item.label}</span>
                    <span className="block truncate text-xs text-fg-secondary">{item.description}</span>
                  </span>
                  {item.shortcut ? (
                    <span className="shrink-0 font-mono text-xs text-fg-tertiary">{item.shortcut}</span>
                  ) : null}
                </button>
              </div>
            );
          })
        )}
      </div>
      <div className="flex items-center justify-between border-t border-line px-3 py-1.5 text-[11px] text-fg-tertiary">
        <span>Type &apos;/&apos; on the page</span>
        <span>esc</span>
      </div>
    </div>
  );
}
