'use client';

import { useEffect, useRef } from 'react';
import type { BlockType } from '@/lib/types';

export type SlashActionKind = BlockType | 'template';

export interface SlashCommandItem {
  id: string;
  command: string;
  label: string;
  description: string;
  badge: string;
  action: SlashActionKind;
  keywords: string[];
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: 'text',
    command: '/text',
    label: 'Text',
    description: 'Plain paragraph block',
    badge: '¶',
    action: 'paragraph',
    keywords: ['text', 'paragraph', 'p', 'plain'],
  },
  {
    id: 'h1',
    command: '/h1',
    label: 'Heading 1',
    description: 'Large section heading',
    badge: 'H1',
    action: 'heading_1',
    keywords: ['h1', 'heading', 'title'],
  },
  {
    id: 'h2',
    command: '/h2',
    label: 'Heading 2',
    description: 'Medium section heading',
    badge: 'H2',
    action: 'heading_2',
    keywords: ['h2', 'heading', 'subtitle'],
  },
  {
    id: 'h3',
    command: '/h3',
    label: 'Heading 3',
    description: 'Small section heading',
    badge: 'H3',
    action: 'heading_3',
    keywords: ['h3', 'heading'],
  },
  {
    id: 'todo',
    command: '/todo',
    label: 'To-do List',
    description: 'Track tasks with a checkbox',
    badge: '☑',
    action: 'todo',
    keywords: ['todo', 'task', 'checkbox', 'check'],
  },
  {
    id: 'bullet',
    command: '/bullet',
    label: 'Bulleted List',
    description: 'Simple bullet list item',
    badge: '•',
    action: 'bullet_list',
    keywords: ['bullet', 'list', 'ul'],
  },
  {
    id: 'numbered',
    command: '/numbered',
    label: 'Numbered List',
    description: 'Ordered list item',
    badge: '1.',
    action: 'numbered_list',
    keywords: ['numbered', 'list', 'ol', 'ordered'],
  },
  {
    id: 'toggle',
    command: '/toggle',
    label: 'Toggle List',
    description: 'Collapsible details section',
    badge: '▸',
    action: 'toggle',
    keywords: ['toggle', 'collapse', 'accordion'],
  },
  {
    id: 'quote',
    command: '/quote',
    label: 'Quote',
    description: 'Capture a quote or excerpt',
    badge: '“',
    action: 'quote',
    keywords: ['quote', 'blockquote'],
  },
  {
    id: 'callout',
    command: '/callout',
    label: 'Callout',
    description: 'Highlight key notes with an icon',
    badge: '💡',
    action: 'callout',
    keywords: ['callout', 'note', 'info', 'tip'],
  },
  {
    id: 'code',
    command: '/code',
    label: 'Code',
    description: 'Monospace code snippet',
    badge: '</>',
    action: 'code',
    keywords: ['code', 'snippet', 'pre'],
  },
  {
    id: 'divider',
    command: '/divider',
    label: 'Divider',
    description: 'Subtle horizontal rule',
    badge: '—',
    action: 'divider',
    keywords: ['divider', 'hr', 'line', 'separator'],
  },
  {
    id: 'page',
    command: '/page',
    label: 'Sub-page',
    description: 'Create and link a nested page',
    badge: '📄',
    action: 'child_page',
    keywords: ['page', 'subpage', 'child', 'nested'],
  },
  {
    id: 'database',
    command: '/database',
    label: 'Project Database',
    description: 'Table, Board & List views with properties',
    badge: '⊞',
    action: 'database_view',
    keywords: ['database', 'table', 'project', 'board', 'db'],
  },
  {
    id: 'kanban',
    command: '/kanban',
    label: 'Kanban Board',
    description: 'Inline columns and cards',
    badge: '▦',
    action: 'kanban',
    keywords: ['kanban', 'board', 'cards', 'columns'],
  },
  {
    id: 'reminder',
    command: '/reminder',
    label: 'Reminder',
    description: 'Dated task with due time',
    badge: '⏰',
    action: 'reminder',
    keywords: ['reminder', 'due', 'alarm', 'schedule'],
  },
  {
    id: 'template',
    command: '/template',
    label: 'Insert Template',
    description: 'Append blocks from a template',
    badge: '📋',
    action: 'template',
    keywords: ['template', 'clone', 'preset'],
  },
  {
    id: 'file',
    command: '/file',
    label: 'File Upload',
    description: 'Upload and embed any file',
    badge: '📎',
    action: 'file',
    keywords: ['file', 'upload', 'attachment', 'pdf', 'image'],
  },
];

export function filterSlashCommands(query: string): SlashCommandItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return SLASH_COMMANDS;
  }
  return SLASH_COMMANDS.filter((item) => {
    if (item.command.slice(1).toLowerCase().includes(needle)) return true;
    if (item.label.toLowerCase().includes(needle)) return true;
    return item.keywords.some((kw) => kw.includes(needle));
  });
}

interface SlashMenuProps {
  query: string;
  selectedIndex: number;
  onHighlight: (index: number) => void;
  onSelect: (item: SlashCommandItem) => void;
  onClose: () => void;
}

export function SlashMenu({
  query,
  selectedIndex,
  onHighlight,
  onSelect,
  onClose,
}: SlashMenuProps) {
  const items = filterSlashCommands(query);
  const activeItemRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeItemRef.current?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, query]);

  return (
    <div
      role="listbox"
      aria-label="Slash commands"
      className="z-30 mt-1 w-72 overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-lg"
    >
      <div className="flex items-center justify-between border-b border-neutral-100 px-3 py-1.5 text-[11px] font-medium uppercase tracking-wider text-neutral-400">
        <span>Insert block</span>
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            onClose();
          }}
          className="text-neutral-400 hover:text-neutral-700"
        >
          Esc
        </button>
      </div>

      <div className="max-h-72 overflow-y-auto py-1">
        {items.length === 0 ? (
          <div className="px-3 py-4 text-center text-xs text-neutral-400">
            No commands matching &ldquo;/{query}&rdquo;
          </div>
        ) : (
          items.map((item, idx) => {
            const isSelected = idx === selectedIndex;
            return (
              <button
                key={item.id}
                ref={isSelected ? activeItemRef : null}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => onHighlight(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelect(item);
                }}
                className={`flex w-full items-center gap-2.5 px-2.5 py-1.5 text-left transition-colors ${
                  isSelected ? 'bg-neutral-100 text-neutral-900' : 'text-neutral-700 hover:bg-neutral-50'
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-neutral-200 bg-white text-xs font-medium text-neutral-700">
                  {item.badge}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-neutral-900">
                      {item.label}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-neutral-400">
                      {item.command}
                    </span>
                  </div>
                  <p className="truncate text-xs text-neutral-500">{item.description}</p>
                </div>
              </button>
            );
          })
        )}
      </div>

      <div className="border-t border-neutral-100 bg-neutral-50 px-3 py-1 text-[11px] text-neutral-400">
        ↑↓ navigate · ↵ select · esc close
      </div>
    </div>
  );
}
