'use client';

import { useEffect, useRef } from 'react';
import { Calendar, FileText, User } from 'lucide-react';
import type { MentionItem, MentionSection } from './mentionExtension';

export interface MentionMenuProps {
  items: MentionItem[];
  index: number;
  rect: DOMRect | null;
  onPick: (item: MentionItem) => void;
  onHover: (index: number) => void;
}

const MENU_HEIGHT = 360;

export function MentionMenu({ items, index, rect, onPick, onHover }: MentionMenuProps) {
  const listRef = useRef<HTMLDivElement>(null);

  const pos = (() => {
    if (!rect) return null;
    const spaceBelow = window.innerHeight - rect.bottom - 14;
    const spaceAbove = rect.top - 14;
    const above = spaceBelow < 260 && spaceAbove > spaceBelow;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - 336));
    return above
      ? { left, bottom: window.innerHeight - rect.top + 6, maxHeight: Math.min(MENU_HEIGHT, spaceAbove) }
      : { left, top: rect.bottom + 6, maxHeight: Math.min(MENU_HEIGHT, spaceBelow) };
  })();

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  if (!pos) return null;

  let lastSection: MentionSection | undefined;

  return (
    <div
      role="listbox"
      aria-label="Mention person, date, or page"
      style={pos}
      className="fixed z-50 flex w-80 flex-col overflow-hidden rounded-lg border border-line bg-surface text-fg shadow-[var(--shadow-card-hover)]"
      onMouseDown={(e) => e.preventDefault()}
    >
      <div ref={listRef} className="overflow-y-auto p-1.5">
        {items.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-fg-secondary">No matches found</p>
        ) : (
          items.map((item, i) => {
            const showSection = item.section !== lastSection;
            lastSection = item.section;

            return (
              <div key={item.id}>
                {showSection && (
                  <p className="px-2 pb-1 pt-2 text-xs font-medium text-fg-secondary first:pt-1.5">
                    {item.section}
                  </p>
                )}
                <button
                  type="button"
                  role="option"
                  aria-selected={i === index}
                  data-index={i}
                  onMouseEnter={() => onHover(i)}
                  onClick={() => onPick(item)}
                  className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left ${
                    i === index ? 'bg-hover' : ''
                  }`}
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-md border border-line bg-bg text-xs text-fg-secondary">
                    {item.section === 'People' ? (
                      <User className="size-3.5" aria-hidden />
                    ) : item.section === 'Dates' ? (
                      <Calendar className="size-3.5" aria-hidden />
                    ) : item.icon ? (
                      <span aria-hidden>{item.icon}</span>
                    ) : (
                      <FileText className="size-3.5" aria-hidden />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm text-fg">
                    {item.label}
                  </span>
                  {item.subtitle && (
                    <span className="max-w-[130px] shrink-0 truncate text-xs text-fg-tertiary">
                      {item.subtitle}
                    </span>
                  )}
                </button>
              </div>
            );
          })
        )}
      </div>
      <div className="flex items-center justify-between border-t border-line px-3 py-1.5 text-[11px] text-fg-tertiary">
        <span>Mention people, dates, or pages</span>
        <span>esc</span>
      </div>
    </div>
  );
}
