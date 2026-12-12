'use client';

import { useState } from 'react';
import type { Editor } from '@tiptap/react';
import { NODE } from '@/lib/editor/blockDoc';

export interface OutlineHeading {
  id: string | null;
  pos: number;
  level: 1 | 2 | 3;
  text: string;
}

export function extractOutlineHeadings(editor: Editor | null): OutlineHeading[] {
  if (!editor || editor.isDestroyed) return [];
  const headings: OutlineHeading[] = [];
  const { doc } = editor.state;
  let offset = 0;
  for (let i = 0; i < doc.childCount; i++) {
    const child = doc.child(i);
    if (child.type.name === NODE.heading) {
      const text = child.textContent.trim();
      if (text) {
        const lvl = Number(child.attrs.level) || 1;
        headings.push({
          id: typeof child.attrs.blockId === 'string' ? child.attrs.blockId : null,
          pos: offset,
          level: lvl === 1 ? 1 : lvl === 2 ? 2 : 3,
          text,
        });
      }
    }
    offset += child.nodeSize;
  }
  return headings;
}

/** Notion-style floating right-edge mini outline bars that expand into a clickable Table of Contents on hover. */
export function PageOutline({
  headings,
  editor,
}: {
  headings: OutlineHeading[];
  editor: Editor | null;
}) {
  const [expanded, setExpanded] = useState(false);

  if (headings.length < 2 || !editor || editor.isDestroyed) return null;

  const jumpTo = (h: OutlineHeading) => {
    if (!editor || editor.isDestroyed) return;
    const dom = editor.view.nodeDOM(h.pos);
    if (dom instanceof HTMLElement) {
      dom.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    editor.chain().focus().setTextSelection(Math.min(h.pos + 1, editor.state.doc.content.size)).run();
  };

  return (
    <nav
      aria-label="Page outline"
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      className="fixed right-5 top-28 z-20 hidden xl:block"
    >
      {/* Collapsed mini tick bars */}
      <div
        className={`flex flex-col items-end gap-1.5 rounded-lg p-2 transition-opacity ${
          expanded ? 'pointer-events-none opacity-0' : 'opacity-65 hover:opacity-100'
        }`}
      >
        {headings.slice(0, 14).map((h, i) => (
          <span
            key={`${h.pos}-${i}`}
            className={`block h-[2.5px] rounded-full bg-fg-tertiary ${
              h.level === 1 ? 'w-5' : h.level === 2 ? 'w-3.5' : 'w-2'
            }`}
          />
        ))}
      </div>

      {/* Expanded Table of Contents */}
      {expanded && (
        <div className="anim-popover-in absolute right-0 top-0 w-60 rounded-lg border border-line bg-surface/95 p-2.5 shadow-popover backdrop-blur-sm">
          <p className="mb-1.5 px-2 text-[10.5px] font-semibold uppercase tracking-wider text-fg-tertiary">
            On this page
          </p>
          <ul className="max-h-72 space-y-0.5 overflow-y-auto">
            {headings.map((h, i) => (
              <li key={`${h.pos}-${i}`}>
                <button
                  type="button"
                  onClick={() => jumpTo(h)}
                  className={`block w-full truncate rounded px-2 py-1 text-left text-xs text-fg-secondary hover:bg-hover hover:text-fg ${
                    h.level === 1
                      ? 'font-semibold text-fg'
                      : h.level === 2
                        ? 'pl-4'
                        : 'pl-6 text-[11.5px]'
                  }`}
                >
                  {h.text}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </nav>
  );
}
