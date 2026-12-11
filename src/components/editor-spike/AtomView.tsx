'use client';

import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { Bell, Database, FileText, Kanban, Paperclip, Puzzle } from 'lucide-react';

const META: Record<string, { label: string; Icon: typeof Kanban }> = {
  kanban: { label: 'Kanban board', Icon: Kanban },
  reminder: { label: 'Reminder', Icon: Bell },
  file: { label: 'File', Icon: Paperclip },
  child_page: { label: 'Sub-page', Icon: FileText },
  database_view: { label: 'Database view', Icon: Database },
};

function summarize(type: string, content: Record<string, unknown>): string {
  switch (type) {
    case 'kanban': {
      const cols = Array.isArray(content.columns) ? content.columns.length : 0;
      return `${String(content.title ?? 'Board')} · ${cols} columns`;
    }
    case 'reminder':
      return String(content.title ?? '');
    case 'file':
      return content.file_id ? `file ${String(content.file_id).slice(0, 8)}` : 'No file attached';
    case 'child_page':
      return `page ${String(content.child_page_id ?? '').slice(0, 8)}`;
    case 'database_view':
      return `database ${String(content.database_id ?? '').slice(0, 8)}`;
    default:
      return 'Preserved as-is';
  }
}

/** Read-only placeholder for blocks the text editor does not own. The block content rides along untouched. */
export function AtomView({ node, selected }: ReactNodeViewProps) {
  const type = String(node.attrs.blockType);
  const content = (node.attrs.content ?? {}) as Record<string, unknown>;
  const meta = META[type] ?? { label: type, Icon: Puzzle };
  const { Icon } = meta;
  return (
    <NodeViewWrapper
      className={`tk-block tk-atom flex items-center gap-3 rounded-md border bg-sidebar px-3 py-2 text-sm text-fg-secondary ${
        selected ? 'border-accent' : 'border-line'
      }`}
      data-block-type={type}
      contentEditable={false}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      <span className="font-medium text-fg">{meta.label}</span>
      <span className="truncate">{summarize(type, content)}</span>
    </NodeViewWrapper>
  );
}
