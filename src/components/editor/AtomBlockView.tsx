'use client';

import { createContext, useContext } from 'react';
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { Bell, Database, FileText, Puzzle } from 'lucide-react';
import type { FileRecord, KanbanContent, Page, ReminderContent } from '@/lib/types';
import { DatabaseView } from '../DatabaseView';
import { FileBlock } from '../FileBlock';
import { KanbanBlock } from '../KanbanBlock';
import { PageIcon } from '../PageIconPicker';

export interface EditorEmbedContextValue {
  pageId: string;
  readOnly: boolean;
  files: FileRecord[];
  allPages: Page[];
  onFilesUpdated: (files: FileRecord[]) => void;
  onSelectPage: (pageId: string) => void;
  onInsertMarkdownToPage?: (markdown: string) => Promise<void>;
  onPagesRefresh: () => void;
}

export const EditorEmbedContext = createContext<EditorEmbedContextValue>({
  pageId: '',
  readOnly: false,
  files: [],
  allPages: [],
  onFilesUpdated: () => {},
  onSelectPage: () => {},
  onPagesRefresh: () => {},
});

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromDatetimeLocalValue(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function AtomBlockView({ node, selected, updateAttributes }: ReactNodeViewProps) {
  const ctx = useContext(EditorEmbedContext);
  const type = String(node.attrs.blockType);
  const blockId = String(node.attrs.blockId ?? '');
  const content = (node.attrs.content ?? {}) as Record<string, unknown>;

  const setContent = (nextContent: Record<string, unknown>) => {
    if (ctx.readOnly) return;
    updateAttributes({ content: nextContent });
  };

  let inner: React.ReactNode;

  switch (type) {
    case 'kanban': {
      inner = (
        <KanbanBlock
          content={content}
          onChange={(next) => setContent(next as unknown as Record<string, unknown>)}
        />
      );
      break;
    }

    case 'database_view': {
      const databaseId = typeof content.database_id === 'string' ? content.database_id : '';
      const dbPage = ctx.allPages.find((p) => p.id === databaseId) ?? null;
      const availableDatabases = ctx.allPages.filter((p) => p.is_database && !p.archived);
      if (!databaseId) {
        inner = (
          <div className="rounded-lg border border-line bg-sidebar p-3 text-sm">
            <div className="mb-2 flex items-center gap-2 font-medium text-fg">
              <Database className="size-4 text-fg-secondary" aria-hidden />
              <span>Select a database to embed</span>
            </div>
            {availableDatabases.length === 0 ? (
              <p className="text-xs text-fg-secondary">No databases found in workspace yet.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {availableDatabases.map((db) => (
                  <button
                    key={db.id}
                    type="button"
                    onClick={() => setContent({ ...content, database_id: db.id, view_id: null })}
                    className="flex items-center gap-1.5 rounded border border-line bg-surface px-2.5 py-1 text-xs text-fg hover:bg-hover"
                  >
                    <PageIcon icon={db.icon} isDatabase size="sm" />
                    <span>{db.title || 'Untitled database'}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      } else {
        inner = (
          <div className="rounded-lg border border-line bg-surface p-2">
            <DatabaseView
              databaseId={databaseId}
              initialDatabase={dbPage}
              allPages={ctx.allPages}
              onOpenPage={ctx.onSelectPage}
            />
          </div>
        );
      }
      break;
    }

    case 'file': {
      const fileId = typeof content.file_id === 'string' && content.file_id ? content.file_id : null;
      const fileRecord = fileId ? ctx.files.find((f) => f.id === fileId) ?? null : null;
      inner = (
        <FileBlock
          blockId={blockId}
          pageId={ctx.pageId}
          fileId={fileId}
          fileRecord={fileRecord}
          onFileLinked={(rec) => {
            ctx.onFilesUpdated([...ctx.files.filter((f) => f.id !== rec.id), rec]);
            setContent({ ...content, file_id: rec.id });
          }}
          onFileUpdated={(rec) => {
            ctx.onFilesUpdated(ctx.files.map((f) => (f.id === rec.id ? rec : f)));
          }}
          onFileDeleted={(id) => {
            ctx.onFilesUpdated(ctx.files.filter((f) => f.id !== id));
            setContent({ ...content, file_id: null });
          }}
          onOldFileRemoved={(id) => {
            ctx.onFilesUpdated(ctx.files.filter((f) => f.id !== id));
          }}
          onInsertMarkdownToPage={ctx.onInsertMarkdownToPage}
        />
      );
      break;
    }

    case 'reminder': {
      const rem = content as unknown as ReminderContent;
      inner = (
        <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-line bg-sidebar/60 px-3 py-2 text-sm">
          <Bell className="size-4 shrink-0 text-fg-secondary" aria-hidden />
          <input
            type="checkbox"
            checked={Boolean(rem.completed)}
            disabled={ctx.readOnly}
            aria-label="Mark reminder completed"
            onChange={(e) => setContent({ ...content, completed: e.target.checked })}
            className="size-4 accent-accent"
          />
          <input
            type="text"
            value={typeof rem.title === 'string' ? rem.title : ''}
            disabled={ctx.readOnly}
            placeholder="Reminder title..."
            onChange={(e) => setContent({ ...content, title: e.target.value })}
            className={`min-w-[160px] flex-1 bg-transparent text-sm outline-none placeholder:text-fg-tertiary ${
              rem.completed ? 'text-fg-tertiary line-through' : 'text-fg'
            }`}
          />
          <input
            type="datetime-local"
            value={toDatetimeLocalValue(rem.due_at)}
            disabled={ctx.readOnly}
            aria-label="Reminder due date"
            onChange={(e) => setContent({ ...content, due_at: fromDatetimeLocalValue(e.target.value) })}
            className="rounded border border-line bg-surface px-2 py-1 text-xs text-fg-secondary"
          />
        </div>
      );
      break;
    }

    case 'child_page': {
      const childPageId = typeof content.child_page_id === 'string' ? content.child_page_id : '';
      const childPage = ctx.allPages.find((p) => p.id === childPageId);
      inner = (
        <button
          type="button"
          onClick={() => {
            if (childPageId) ctx.onSelectPage(childPageId);
          }}
          className="flex w-full items-center gap-2.5 rounded-md border border-line bg-surface px-3 py-2 text-left text-sm text-fg transition hover:bg-hover"
        >
          {childPage ? (
            <PageIcon icon={childPage.icon} isDatabase={childPage.is_database} size="sm" />
          ) : (
            <FileText className="size-4 shrink-0 text-fg-secondary" aria-hidden />
          )}
          <span className="truncate font-medium underline decoration-line underline-offset-4">
            {childPage?.title || (typeof content.title === 'string' ? content.title : 'Untitled sub-page')}
          </span>
        </button>
      );
      break;
    }

    default: {
      inner = (
        <div className="flex items-center gap-3 rounded-md border border-line bg-sidebar px-3 py-2 text-sm text-fg-secondary">
          <Puzzle className="size-4 shrink-0" aria-hidden />
          <span className="font-medium text-fg">{type}</span>
          <span className="truncate">Preserved as-is</span>
        </div>
      );
    }
  }

  return (
    <NodeViewWrapper
      className={`tk-block tk-atom my-1.5 rounded-lg ${selected ? 'ring-2 ring-accent/60' : ''}`}
      data-block-type={type}
      contentEditable={false}
    >
      {inner}
    </NodeViewWrapper>
  );
}
