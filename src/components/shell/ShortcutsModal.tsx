'use client';

import { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';

interface ShortcutRow {
  label: string;
  keys: string[];
}

const SECTIONS: Array<{ title: string; items: ShortcutRow[] }> = [
  {
    title: 'Editor & Blocks',
    items: [
      { label: 'Insert block or column splitter', keys: ['/'] },
      { label: 'Mention teammate, date, or page', keys: ['@'] },
      { label: 'Heading 1 / 2 / 3', keys: ['#', 'Space'] },
      { label: 'To-do checkbox / Bullet list', keys: ['[]', 'or', '-'] },
      { label: 'Paste screenshot or file directly', keys: ['Ctrl/⌘', 'V'] },
      { label: 'Insert text line after selected File / Folder / Block', keys: ['Enter'] },
      { label: 'Insert text line before selected File / Folder / Block', keys: ['Shift', 'Enter'] },
    ],
  },
  {
    title: 'Workspace Navigation',
    items: [
      { label: 'Search pages, blocks & files', keys: ['Ctrl/⌘', 'K'] },
      { label: 'Toggle sidebar', keys: ['Ctrl/⌘', '\\'] },
      { label: 'Workspace settings', keys: ['Ctrl/⌘', ','] },
      { label: 'Copy link to current page', keys: ['Ctrl/⌘', 'L'] },
      { label: 'Duplicate current page', keys: ['Ctrl/⌘', 'D'] },
      { label: 'Show keyboard shortcuts', keys: ['Ctrl/⌘', '/'] },
    ],
  },
];

export function ShortcutsModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      onClick={onClose}
      className="anim-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-scrim/50 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="anim-modal-in w-full max-w-lg overflow-hidden rounded-xl border border-line bg-surface text-fg shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-fg-secondary" aria-hidden />
            <h2 className="text-sm font-semibold">Keyboard shortcuts & tips</h2>
          </div>
          <button
            type="button"
            aria-label="Close shortcuts"
            onClick={onClose}
            className="btn-press rounded p-1 text-fg-secondary hover:bg-hover hover:text-fg"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="max-h-[75vh] space-y-4 overflow-y-auto p-4">
          {SECTIONS.map((sec) => (
            <section key={sec.title}>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-fg-tertiary">
                {sec.title}
              </h3>
              <div className="divide-y divide-line/60 rounded-lg border border-line bg-sidebar/40">
                {sec.items.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                  >
                    <span className="text-fg">{item.label}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {item.keys.map((k, idx) =>
                        k === 'or' ? (
                          <span key={idx} className="text-[10px] text-fg-tertiary">
                            or
                          </span>
                        ) : (
                          <kbd
                            key={idx}
                            className="rounded border border-line-strong bg-surface px-1.5 py-0.5 font-mono text-[10.5px] text-fg-secondary shadow-2xs"
                          >
                            {k}
                          </kbd>
                        )
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
