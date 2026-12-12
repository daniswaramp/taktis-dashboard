'use client';

import { createContext, useContext } from 'react';
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { ArrowDownToLine, ArrowUpToLine, Bell, Database, FileText, Plus, Puzzle, Trash2, X } from 'lucide-react';
import { NODE } from '@/lib/editor/blockDoc';
import type { ColumnsContent, FileFolderContent, FileRecord, KanbanContent, Page, ReminderContent, TableContent } from '@/lib/types';
import { ColumnsBlock } from '../ColumnsBlock';
import { DatabaseView } from '../DatabaseView';
import { FileBlock } from '../FileBlock';
import { FileFolderBlock } from '../FileFolderBlock';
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

export function AtomBlockView({ node, selected, updateAttributes, editor, getPos }: ReactNodeViewProps) {
  const ctx = useContext(EditorEmbedContext);
  const type = String(node.attrs.blockType);
  const blockId = String(node.attrs.blockId ?? '');
  const content = (node.attrs.content ?? {}) as Record<string, unknown>;

  const setContent = (nextContent: Record<string, unknown>) => {
    if (ctx.readOnly) return;
    updateAttributes({ content: nextContent });
  };

  const insertLineAround = (where: 'above' | 'below') => {
    if (ctx.readOnly || typeof getPos !== 'function') return;
    const pos = getPos();
    if (typeof pos !== 'number' || pos < 0) return;
    const insertPos = where === 'above' ? pos : pos + node.nodeSize;
    editor
      .chain()
      .insertContentAt(insertPos, { type: NODE.paragraph, attrs: { blockId: null, extra: null } })
      .focus(insertPos + 1)
      .run();
  };

  const removeThisBlock = () => {
    if (ctx.readOnly || typeof getPos !== 'function') return;
    const pos = getPos();
    if (typeof pos !== 'number' || pos < 0) return;
    editor
      .chain()
      .deleteRange({ from: pos, to: pos + node.nodeSize })
      .focus()
      .run();
  };

  let inner: React.ReactNode;

  switch (type) {
    case 'table': {
      const table = content as unknown as TableContent;
      const rawRows = Array.isArray(table.rows)
        ? table.rows
        : [
            ['Name', 'Status', 'Notes'],
            ['', '', ''],
          ];
      const baseRows: string[][] =
        rawRows.length > 0
          ? rawRows.map((row) =>
              Array.isArray(row) ? row.map((cell) => (typeof cell === 'string' ? cell : String(cell ?? ''))) : [''],
            )
          : [['', '']];
      const colCount = Math.max(1, ...baseRows.map((r) => r.length));
      const rows = baseRows.map((r) => (r.length < colCount ? [...r, ...Array<string>(colCount - r.length).fill('')] : r));
      const hasHeader = table.has_header !== false;

      const updateTable = (nextRows: string[][], nextHasHeader = hasHeader) => {
        setContent({ ...content, rows: nextRows, has_header: nextHasHeader });
      };

      const updateCell = (rowIdx: number, colIdx: number, value: string) => {
        const nextRows = rows.map((r, rIdx) => (rIdx === rowIdx ? r.map((c, cIdx) => (cIdx === colIdx ? value : c)) : r));
        updateTable(nextRows);
      };

      const addRow = () => {
        updateTable([...rows, Array<string>(colCount).fill('')]);
      };

      const removeRow = (rowIdx: number) => {
        if (rows.length <= 1) return;
        updateTable(rows.filter((_, idx) => idx !== rowIdx));
      };

      const addColumn = () => {
        updateTable(rows.map((r) => [...r, '']));
      };

      const removeColumn = (colIdx: number) => {
        if (colCount <= 1) return;
        updateTable(rows.map((r) => r.filter((_, idx) => idx !== colIdx)));
      };

      inner = (
        <div className="overflow-hidden rounded-md border border-line bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <tbody>
                {rows.map((row, rowIdx) => {
                  const isHeader = hasHeader && rowIdx === 0;
                  return (
                    <tr
                      key={rowIdx}
                      className={`group/row border-b border-line last:border-b-0 ${
                        isHeader ? 'bg-sidebar font-medium' : 'bg-surface'
                      }`}
                    >
                      {row.map((cell, colIdx) => (
                        <td
                          key={colIdx}
                          className="group/cell relative min-w-[120px] border-r border-line p-0 last:border-r-0"
                        >
                          <input
                            type="text"
                            value={cell}
                            disabled={ctx.readOnly}
                            aria-label={`Row ${rowIdx + 1} Column ${colIdx + 1}`}
                            placeholder={isHeader ? `Column ${colIdx + 1}` : ''}
                            onChange={(e) => updateCell(rowIdx, colIdx, e.target.value)}
                            className={`h-[34px] w-full bg-transparent px-2.5 text-sm text-fg outline-none placeholder:text-fg-tertiary focus:bg-hover ${
                              isHeader ? 'font-medium' : ''
                            }`}
                          />
                          {!ctx.readOnly && rowIdx === 0 && colCount > 1 && (
                            <button
                              type="button"
                              onClick={() => removeColumn(colIdx)}
                              aria-label={`Remove column ${colIdx + 1}`}
                              title="Remove column"
                              className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-0.5 text-fg-tertiary opacity-0 transition-opacity hover:bg-danger-subtle hover:text-danger-fg group-hover/cell:opacity-100 focus:opacity-100"
                            >
                              <X className="size-3" aria-hidden />
                            </button>
                          )}
                        </td>
                      ))}
                      {!ctx.readOnly && (
                        <td className="w-7 border-l border-line p-0 text-center">
                          <button
                            type="button"
                            disabled={rows.length <= 1}
                            onClick={() => removeRow(rowIdx)}
                            aria-label={`Remove row ${rowIdx + 1}`}
                            title="Remove row"
                            className="inline-flex size-6 items-center justify-center rounded text-fg-tertiary opacity-0 transition-opacity hover:bg-danger-subtle hover:text-danger-fg group-hover/row:opacity-100 focus:opacity-100 disabled:pointer-events-none disabled:opacity-0"
                          >
                            <X className="size-3" aria-hidden />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!ctx.readOnly && (
            <div className="flex items-center gap-1 border-t border-line bg-sidebar/60 px-2 py-1 text-xs text-fg-secondary">
              <button
                type="button"
                onClick={addRow}
                className="flex items-center gap-1 rounded px-2 py-1 hover:bg-hover hover:text-fg"
              >
                <Plus className="size-3" aria-hidden />
                Row
              </button>
              <button
                type="button"
                onClick={addColumn}
                className="flex items-center gap-1 rounded px-2 py-1 hover:bg-hover hover:text-fg"
              >
                <Plus className="size-3" aria-hidden />
                Column
              </button>
              <button
                type="button"
                onClick={() => updateTable(rows, !hasHeader)}
                aria-pressed={hasHeader}
                className={`ml-auto rounded px-2 py-1 transition-colors ${
                  hasHeader ? 'bg-active text-fg' : 'text-fg-secondary hover:bg-hover hover:text-fg'
                }`}
              >
                Header row
              </button>
            </div>
          )}
        </div>
      );
      break;
    }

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

    case 'file_folder': {
      const folderContent = content as unknown as FileFolderContent;
      inner = (
        <FileFolderBlock
          pageId={ctx.pageId}
          readOnly={ctx.readOnly}
          content={folderContent}
          files={ctx.files}
          onChange={(next) => setContent(next as unknown as Record<string, unknown>)}
          onFilesUpdated={ctx.onFilesUpdated}
        />
      );
      break;
    }

    case 'columns': {
      const columnsContent = content as unknown as ColumnsContent;
      inner = (
        <ColumnsBlock
          pageId={ctx.pageId}
          readOnly={ctx.readOnly}
          content={columnsContent}
          files={ctx.files}
          onChange={(next) => setContent(next as unknown as Record<string, unknown>)}
          onFilesUpdated={ctx.onFilesUpdated}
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
      className={`tk-block tk-atom group/atom relative my-1.5 rounded-lg ${selected ? 'ring-2 ring-accent/60' : ''}`}
      data-block-type={type}
      contentEditable={false}
    >
      {!ctx.readOnly && (
        <div
          contentEditable={false}
          className="absolute -top-3 left-2 z-20 flex items-center gap-0.5 rounded-full border border-line bg-surface/95 px-1 py-0.5 text-[10.5px] text-fg-secondary opacity-0 shadow-xs transition-opacity group-hover/atom:opacity-100 focus-within:opacity-100"
        >
          <button
            type="button"
            title="Insert text line above (Shift+Enter)"
            onClick={() => insertLineAround('above')}
            className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 hover:bg-hover hover:text-fg"
          >
            <ArrowUpToLine className="h-3 w-3" aria-hidden />
            <span>Above</span>
          </button>
          <button
            type="button"
            title="Insert text line below (Enter)"
            onClick={() => insertLineAround('below')}
            className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 hover:bg-hover hover:text-fg"
          >
            <ArrowDownToLine className="h-3 w-3" aria-hidden />
            <span>Below</span>
          </button>
          <button
            type="button"
            title="Delete block"
            aria-label="Delete block"
            onClick={removeThisBlock}
            className="inline-flex items-center rounded-full p-0.5 text-danger-fg hover:bg-danger-subtle"
          >
            <Trash2 className="h-3 w-3" aria-hidden />
          </button>
        </div>
      )}
      {inner}
    </NodeViewWrapper>
  );
}
