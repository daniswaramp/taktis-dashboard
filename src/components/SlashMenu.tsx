'use client';

import { useEffect, useRef } from 'react';
import {
  Bell,
  CheckSquare,
  ChevronRight,
  Code2,
  Database,
  FileText,
  Heading1,
  Heading2,
  Heading3,
  Kanban,
  LayoutTemplate,
  Lightbulb,
  List,
  ListOrdered,
  Minus,
  Paperclip,
  Quote,
  Type,
} from 'lucide-react';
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

function SlashIcon({ id }: { id: string }) {
  const cls = 'h-4 w-4 n-muted';
  switch (id) {
    case 'text': return <Type className={cls} />;
    case 'h1': return <Heading1 className={cls} />;
    case 'h2': return <Heading2 className={cls} />;
    case 'h3': return <Heading3 className={cls} />;
    case 'todo': return <CheckSquare className={cls} />;
    case 'bullet': return <List className={cls} />;
    case 'numbered': return <ListOrdered className={cls} />;
    case 'toggle': return <ChevronRight className={cls} />;
    case 'quote': return <Quote className={cls} />;
    case 'callout': return <Lightbulb className={cls} />;
    case 'code': return <Code2 className={cls} />;
    case 'divider': return <Minus className={cls} />;
    case 'page': return <FileText className={cls} />;
    case 'database': return <Database className={cls} />;
    case 'kanban': return <Kanban className={cls} />;
    case 'reminder': return <Bell className={cls} />;
    case 'template': return <LayoutTemplate className={cls} />;
    case 'file': return <Paperclip className={cls} />;
    default: return <Type className={cls} />;
  }
}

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
      className="anim-modal-in n-surface n-border z-30 mt-1 w-72 overflow-hidden rounded-lg border shadow-xl"
    >
      <div className="n-border n-muted flex items-center justify-between border-b px-3 py-1.5 text-[11px] font-medium uppercase tracking-wider">
        <span>Insert block</span>
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            onClose();
          }}
          className="n-hover rounded px-1 py-0.5 text-[10px]"
        >
          Esc
        </button>
      </div>

      <div className="max-h-72 overflow-y-auto py-1">
        {items.length === 0 ? (
          <div className="n-muted px-3 py-4 text-center text-xs">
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
                  isSelected ? 'n-active' : 'n-hover'
                }`}
              >
                <span className="n-border n-surface flex h-7 w-7 shrink-0 items-center justify-center rounded border">
                  <SlashIcon id={item.id} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13px] font-medium">{item.label}</span>
                    <span className="n-muted shrink-0 font-mono text-[11px]">{item.command}</span>
                  </div>
                  <p className="n-muted truncate text-[11.5px]">{item.description}</p>
                </div>
              </button>
            );
          })
        )}
      </div>

      <div className="n-border n-muted border-t px-3 py-1 text-[11px]">
        ↑↓ navigate · ↵ select · esc close
      </div>
    </div>
  );
}
