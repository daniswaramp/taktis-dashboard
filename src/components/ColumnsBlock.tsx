'use client';

import { Fragment, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Columns2,
  Columns3,
  Download,
  FileText,
  Heading2,
  ListTodo,
  MessageSquareQuote,
  Paperclip,
  Plus,
  RotateCcw,
  Square,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import type {
  ColumnCellItem,
  ColumnItemType,
  ColumnPane,
  ColumnsContent,
  FileRecord,
} from '@/lib/types';
import { formatFileSize, uploadFileViaSignedUrl } from './FileBlock';

function equalWidths(count: 1 | 2 | 3): number[] {
  if (count === 1) return [100];
  if (count === 2) return [50, 50];
  return [33.34, 33.33, 33.33];
}

function makeItemId(): string {
  return typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : `ci-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createEmptyItem(type: ColumnItemType, fileId?: string): ColumnCellItem {
  const id = makeItemId();
  if (type === 'file') {
    return { id, type: 'file', file_id: fileId ?? null };
  }
  if (type === 'todo') {
    return { id, type: 'todo', text: '', checked: false };
  }
  if (type === 'callout') {
    return { id, type: 'callout', icon: '💡', text: '' };
  }
  return { id, type, text: '' };
}

function normalizeColumns(raw: ColumnsContent, minCount: 1 | 2 | 3): ColumnPane[] {
  const base = Array.isArray(raw.columns) ? raw.columns : [];
  const next: ColumnPane[] = base.map((c, idx) => ({
    id: c?.id || `col-${idx + 1}`,
    items: Array.isArray(c?.items) ? c.items : [],
  }));
  while (next.length < minCount) {
    next.push({ id: `col-${next.length + 1}`, items: [] });
  }
  return next;
}

export interface ColumnsBlockProps {
  pageId: string;
  readOnly: boolean;
  content: ColumnsContent;
  files: FileRecord[];
  onChange: (next: ColumnsContent) => void;
  onFilesUpdated: (next: FileRecord[]) => void;
}

export function ColumnsBlock({
  pageId,
  readOnly,
  content,
  files,
  onChange,
  onFilesUpdated,
}: ColumnsBlockProps) {
  const count: 1 | 2 | 3 = content.count === 1 ? 1 : content.count === 3 ? 3 : 2;
  const columns = normalizeColumns(content, count);
  const visibleColumns = columns.slice(0, count);

  const widths: number[] =
    Array.isArray(content.widths) &&
    content.widths.length === count &&
    content.widths.every((w) => typeof w === 'number' && Number.isFinite(w) && w >= 12)
      ? content.widths
      : equalWidths(count);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const targetColRef = useRef<number>(0);
  const filesRef = useRef<FileRecord[]>(files);
  filesRef.current = files;

  const [dragCol, setDragCol] = useState<number | null>(null);
  const [draggingSplit, setDraggingSplit] = useState<number | null>(null);
  const [uploadingCol, setUploadingCol] = useState<number | null>(null);

  const fileMap = new Map(files.map((f) => [f.id, f]));

  const commit = (patch: Partial<ColumnsContent>) => {
    if (readOnly) return;
    onChange({
      count,
      widths,
      columns,
      ...patch,
    });
  };

  const handleSetCount = (nextCount: 1 | 2 | 3) => {
    if (readOnly || nextCount === count) return;
    const padded = normalizeColumns(content, nextCount);
    commit({
      count: nextCount,
      widths: equalWidths(nextCount),
      columns: padded,
    });
  };

  const handleAddItem = (colIdx: number, type: ColumnItemType) => {
    if (readOnly) return;
    if (type === 'file') {
      targetColRef.current = colIdx;
      fileInputRef.current?.click();
      return;
    }
    const nextCols = columns.map((col, i) =>
      i === colIdx ? { ...col, items: [...col.items, createEmptyItem(type)] } : col
    );
    commit({ columns: nextCols });
  };

  const handleUploadIntoColumn = async (colIdx: number, incoming: File[]) => {
    if (readOnly || incoming.length === 0) return;
    setUploadingCol(colIdx);
    try {
      const added: ColumnCellItem[] = [];
      for (const file of incoming) {
        const uploaded = await uploadFileViaSignedUrl(file, { pageId });
        filesRef.current = [uploaded, ...filesRef.current.filter((f) => f.id !== uploaded.id)];
        onFilesUpdated(filesRef.current);
        added.push(createEmptyItem('file', uploaded.id));
      }
      const nextCols = columns.map((col, i) =>
        i === colIdx ? { ...col, items: [...col.items, ...added] } : col
      );
      commit({ columns: nextCols });
    } finally {
      setUploadingCol(null);
    }
  };

  const handleUpdateItem = (colIdx: number, itemId: string, patch: Partial<ColumnCellItem>) => {
    if (readOnly) return;
    const nextCols = columns.map((col, i) =>
      i === colIdx
        ? {
            ...col,
            items: col.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
          }
        : col
    );
    commit({ columns: nextCols });
  };

  const handleDeleteItem = (colIdx: number, itemId: string) => {
    if (readOnly) return;
    const nextCols = columns.map((col, i) =>
      i === colIdx ? { ...col, items: col.items.filter((it) => it.id !== itemId) } : col
    );
    commit({ columns: nextCols });
  };

  const handleMoveWithinColumn = (colIdx: number, itemIdx: number, delta: -1 | 1) => {
    if (readOnly) return;
    const col = columns[colIdx];
    const target = itemIdx + delta;
    if (!col || target < 0 || target >= col.items.length) return;
    const nextItems = [...col.items];
    const [moved] = nextItems.splice(itemIdx, 1);
    nextItems.splice(target, 0, moved);
    const nextCols = columns.map((c, i) => (i === colIdx ? { ...c, items: nextItems } : c));
    commit({ columns: nextCols });
  };

  const handleMoveAcrossColumn = (colIdx: number, itemIdx: number, delta: -1 | 1) => {
    if (readOnly) return;
    const targetCol = colIdx + delta;
    if (targetCol < 0 || targetCol >= count) return;
    const item = columns[colIdx]?.items[itemIdx];
    if (!item) return;
    const nextCols = columns.map((c, i) => {
      if (i === colIdx) return { ...c, items: c.items.filter((_, idx) => idx !== itemIdx) };
      if (i === targetCol) return { ...c, items: [...c.items, item] };
      return c;
    });
    commit({ columns: nextCols });
  };

  const startSplitterDrag = (splitIndex: number, e: React.PointerEvent<HTMLDivElement>) => {
    if (readOnly || count === 1) return;
    e.preventDefault();
    e.stopPropagation();
    const container = containerRef.current;
    if (!container) return;

    const totalPx = Math.max(container.getBoundingClientRect().width, 200);
    const startX = e.clientX;
    const startWidths = [...widths];
    const pairSum = startWidths[splitIndex] + startWidths[splitIndex + 1];
    const minPct = 15;
    let latestWidths = startWidths;

    setDraggingSplit(splitIndex);
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';

    const onMove = (ev: PointerEvent) => {
      const dxPct = ((ev.clientX - startX) / totalPx) * 100;
      const clampedLeft = Math.max(
        minPct,
        Math.min(pairSum - minPct, startWidths[splitIndex] + dxPct)
      );
      const nextRight = Number((pairSum - clampedLeft).toFixed(2));
      const nextLeft = Number(clampedLeft.toFixed(2));
      latestWidths = startWidths.map((w, idx) =>
        idx === splitIndex ? nextLeft : idx === splitIndex + 1 ? nextRight : w
      );
      onChange({ count, widths: latestWidths, columns });
    };

    const onUp = () => {
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      setDraggingSplit(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      onChange({ count, widths: latestWidths, columns });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const isCustomWidth = widths.some((w, i) => Math.abs(w - equalWidths(count)[i]) > 1);

  return (
    <div className="group/cols relative my-1 rounded-lg border border-line bg-surface/60 p-2">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const chosen = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (chosen.length > 0) {
            void handleUploadIntoColumn(targetColRef.current, chosen);
          }
        }}
      />

      {/* Top Splitter Controls Bar */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-line/70 pb-1.5">
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-fg-tertiary">
          {count === 1 ? (
            <Square className="h-3.5 w-3.5" aria-hidden />
          ) : count === 2 ? (
            <Columns2 className="h-3.5 w-3.5" aria-hidden />
          ) : (
            <Columns3 className="h-3.5 w-3.5" aria-hidden />
          )}
          <span>{count === 1 ? '1 Column Container' : `${count}-Column Splitter`}</span>
          {count > 1 && (
            <span className="hidden font-mono text-[10px] text-fg-tertiary sm:inline">
              ({widths.map((w) => `${Math.round(w)}%`).join(' / ')})
            </span>
          )}
        </span>

        {!readOnly && (
          <div className="flex items-center gap-1">
            {count > 1 && isCustomWidth && (
              <button
                type="button"
                title="Reset equal column widths"
                onClick={() => commit({ widths: equalWidths(count) })}
                className="btn-press inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-fg-secondary hover:bg-hover hover:text-fg"
              >
                <RotateCcw className="h-3 w-3" aria-hidden />
                <span>Equal</span>
              </button>
            )}
            <div
              role="group"
              aria-label="Column count"
              className="flex items-center rounded border border-line bg-sidebar p-0.5"
            >
              {(
                [
                  { n: 1, label: '1 Col', Icon: Square },
                  { n: 2, label: '2 Cols', Icon: Columns2 },
                  { n: 3, label: '3 Cols', Icon: Columns3 },
                ] as const
              ).map(({ n, label, Icon }) => {
                const active = count === n;
                return (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSetCount(n)}
                    className={`btn-press flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      active ? 'bg-surface text-fg shadow-xs' : 'text-fg-secondary hover:text-fg'
                    }`}
                  >
                    <Icon className="h-3 w-3" aria-hidden />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Responsive Flex / Splitter Panes */}
      <div
        ref={containerRef}
        className="flex flex-col gap-2 md:flex-row md:items-stretch md:gap-0"
      >
        {visibleColumns.map((col, colIdx) => {
          const widthPct = widths[colIdx] ?? 100 / count;
          return (
            <Fragment key={col.id}>
              <div
                onDragOver={(e) => {
                  if (readOnly) return;
                  if (e.dataTransfer?.types?.includes('Files')) {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragCol(colIdx);
                  }
                }}
                onDragLeave={(e) => {
                  if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                  setDragCol((prev) => (prev === colIdx ? null : prev));
                }}
                onDrop={(e) => {
                  if (readOnly) return;
                  const dropped = Array.from(e.dataTransfer?.files ?? []);
                  if (dropped.length === 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setDragCol(null);
                  void handleUploadIntoColumn(colIdx, dropped);
                }}
                style={{ '--col-flex': `${widthPct} 1 0%` } as React.CSSProperties}
                className={`group/pane flex w-full min-w-0 flex-col justify-between rounded-md border p-2.5 transition-colors md:flex-[var(--col-flex)] ${
                  dragCol === colIdx
                    ? 'border-accent bg-accent/5'
                    : 'border-line/80 bg-surface'
                }`}
              >
                <div className="space-y-1.5">
                  {col.items.length === 0 ? (
                    <p className="py-3 text-center text-xs text-fg-tertiary">
                      {uploadingCol === colIdx
                        ? 'Uploading…'
                        : `Column ${colIdx + 1} · Drop files or add content below`}
                    </p>
                  ) : (
                    col.items.map((item, itemIdx) => {
                      const fileRec =
                        item.type === 'file' && item.file_id ? fileMap.get(item.file_id) ?? null : null;
                      const isImg = Boolean(
                        fileRec &&
                          ((fileRec.mime_type || '').startsWith('image/') ||
                            /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(fileRec.name))
                      );

                      return (
                        <div
                          key={item.id}
                          className="group/item relative rounded px-1.5 py-1 hover:bg-hover/40"
                        >
                          {item.type === 'heading' ? (
                            <input
                              type="text"
                              value={item.text ?? ''}
                              disabled={readOnly}
                              placeholder="Heading…"
                              onChange={(e) =>
                                handleUpdateItem(colIdx, item.id, { text: e.target.value })
                              }
                              className="w-full bg-transparent text-sm font-semibold text-fg outline-none placeholder:text-fg-tertiary"
                            />
                          ) : item.type === 'todo' ? (
                            <div className="flex items-start gap-2">
                              <input
                                type="checkbox"
                                checked={Boolean(item.checked)}
                                disabled={readOnly}
                                onChange={(e) =>
                                  handleUpdateItem(colIdx, item.id, { checked: e.target.checked })
                                }
                                className="mt-1 size-3.5 shrink-0 accent-accent"
                              />
                              <input
                                type="text"
                                value={item.text ?? ''}
                                disabled={readOnly}
                                placeholder="To-do item…"
                                onChange={(e) =>
                                  handleUpdateItem(colIdx, item.id, { text: e.target.value })
                                }
                                className={`min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-fg-tertiary ${
                                  item.checked ? 'text-fg-tertiary line-through' : 'text-fg'
                                }`}
                              />
                            </div>
                          ) : item.type === 'callout' ? (
                            <div className="flex items-start gap-2 rounded border border-line bg-sidebar px-2.5 py-2">
                              <span className="text-sm leading-5">{item.icon || '💡'}</span>
                              <textarea
                                rows={Math.max(1, (item.text ?? '').split('\n').length)}
                                value={item.text ?? ''}
                                disabled={readOnly}
                                placeholder="Callout note…"
                                onChange={(e) =>
                                  handleUpdateItem(colIdx, item.id, { text: e.target.value })
                                }
                                className="min-w-0 flex-1 resize-none bg-transparent text-xs leading-5 text-fg outline-none placeholder:text-fg-tertiary"
                              />
                            </div>
                          ) : item.type === 'file' ? (
                            fileRec ? (
                              isImg ? (
                                <a
                                  href={`/api/v1/files/${fileRec.id}/download?inline=1`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="block overflow-hidden rounded border border-line bg-sidebar"
                                >
                                  <img
                                    src={`/api/v1/files/${fileRec.id}/download?inline=1&v=${encodeURIComponent(
                                      fileRec.updated_at || ''
                                    )}`}
                                    alt={fileRec.name}
                                    className="max-h-52 w-full object-contain"
                                  />
                                </a>
                              ) : (
                                <a
                                  href={`/api/v1/files/${fileRec.id}/download`}
                                  download={fileRec.name}
                                  className="flex items-center gap-2 rounded border border-line bg-sidebar px-2.5 py-1.5 text-xs hover:bg-hover"
                                >
                                  <FileText className="h-3.5 w-3.5 shrink-0 text-fg-secondary" aria-hidden />
                                  <span className="min-w-0 flex-1 truncate font-medium text-fg">
                                    {fileRec.name}
                                  </span>
                                  <span className="shrink-0 text-[10.5px] text-fg-tertiary">
                                    {formatFileSize(fileRec.size_bytes)}
                                  </span>
                                  <Download className="h-3 w-3 shrink-0 text-fg-tertiary" aria-hidden />
                                </a>
                              )
                            ) : (
                              <div className="flex items-center gap-1.5 rounded border border-dashed border-line px-2 py-1.5 text-xs text-fg-tertiary">
                                <Paperclip className="h-3.5 w-3.5" aria-hidden />
                                <span>Missing file</span>
                              </div>
                            )
                          ) : (
                            <textarea
                              rows={Math.max(1, (item.text ?? '').split('\n').length)}
                              value={item.text ?? ''}
                              disabled={readOnly}
                              placeholder="Type text or note…"
                              onChange={(e) =>
                                handleUpdateItem(colIdx, item.id, { text: e.target.value })
                              }
                              className="w-full resize-none bg-transparent text-xs leading-relaxed text-fg outline-none placeholder:text-fg-tertiary"
                            />
                          )}

                          {/* Per-item quick controls */}
                          {!readOnly && (
                            <div className="absolute -top-2 right-1 z-10 flex items-center gap-0.5 rounded border border-line bg-surface/95 p-0.5 opacity-0 shadow-xs transition-opacity group-hover/item:opacity-100 focus-within:opacity-100">
                              <button
                                type="button"
                                disabled={itemIdx === 0}
                                title="Move up"
                                onClick={() => handleMoveWithinColumn(colIdx, itemIdx, -1)}
                                className="rounded p-0.5 text-fg-secondary hover:bg-hover hover:text-fg disabled:opacity-30"
                              >
                                <ChevronUp className="h-3 w-3" aria-hidden />
                              </button>
                              <button
                                type="button"
                                disabled={itemIdx === col.items.length - 1}
                                title="Move down"
                                onClick={() => handleMoveWithinColumn(colIdx, itemIdx, 1)}
                                className="rounded p-0.5 text-fg-secondary hover:bg-hover hover:text-fg disabled:opacity-30"
                              >
                                <ChevronDown className="h-3 w-3" aria-hidden />
                              </button>
                              {count > 1 && colIdx > 0 && (
                                <button
                                  type="button"
                                  title="Move to previous column"
                                  onClick={() => handleMoveAcrossColumn(colIdx, itemIdx, -1)}
                                  className="rounded p-0.5 text-fg-secondary hover:bg-hover hover:text-fg"
                                >
                                  <ArrowLeft className="h-3 w-3" aria-hidden />
                                </button>
                              )}
                              {count > 1 && colIdx < count - 1 && (
                                <button
                                  type="button"
                                  title="Move to next column"
                                  onClick={() => handleMoveAcrossColumn(colIdx, itemIdx, 1)}
                                  className="rounded p-0.5 text-fg-secondary hover:bg-hover hover:text-fg"
                                >
                                  <ArrowRight className="h-3 w-3" aria-hidden />
                                </button>
                              )}
                              <button
                                type="button"
                                title="Remove item"
                                onClick={() => handleDeleteItem(colIdx, item.id)}
                                className="rounded p-0.5 text-danger-fg hover:bg-danger-subtle"
                              >
                                <Trash2 className="h-3 w-3" aria-hidden />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Add to column bar */}
                {!readOnly && (
                  <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-line/50 pt-1.5 opacity-75 transition-opacity group-hover/pane:opacity-100">
                    <span className="mr-0.5 inline-flex items-center text-[10.5px] text-fg-tertiary">
                      <Plus className="mr-0.5 h-3 w-3" aria-hidden />
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAddItem(colIdx, 'text')}
                      title="Add text"
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-fg-secondary hover:bg-hover hover:text-fg"
                    >
                      <Type className="h-3 w-3" aria-hidden />
                      <span>Text</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddItem(colIdx, 'heading')}
                      title="Add heading"
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-fg-secondary hover:bg-hover hover:text-fg"
                    >
                      <Heading2 className="h-3 w-3" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddItem(colIdx, 'todo')}
                      title="Add to-do"
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-fg-secondary hover:bg-hover hover:text-fg"
                    >
                      <ListTodo className="h-3 w-3" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddItem(colIdx, 'callout')}
                      title="Add callout"
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-fg-secondary hover:bg-hover hover:text-fg"
                    >
                      <MessageSquareQuote className="h-3 w-3" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddItem(colIdx, 'file')}
                      title="Upload image or file into this column"
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-fg-secondary hover:bg-hover hover:text-fg"
                    >
                      <Upload className="h-3 w-3" aria-hidden />
                      <span>File</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Draggable Vertical Splitter */}
              {colIdx < visibleColumns.length - 1 && (
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={`Resize column ${colIdx + 1} and ${colIdx + 2}`}
                  title="Drag to resize columns. Double-click to equalize."
                  onPointerDown={(e) => startSplitterDrag(colIdx, e)}
                  onDoubleClick={() => commit({ widths: equalWidths(count) })}
                  className={`hidden w-3 shrink-0 cursor-col-resize items-center justify-center md:flex ${
                    readOnly ? 'pointer-events-none' : ''
                  }`}
                >
                  <div
                    className={`h-full w-0.5 rounded-full transition-colors ${
                      draggingSplit === colIdx
                        ? 'bg-accent'
                        : 'bg-line hover:bg-accent/60'
                    }`}
                  />
                </div>
              )}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
