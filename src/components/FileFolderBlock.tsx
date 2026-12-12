'use client';

import { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Eye,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Maximize2,
  Music,
  Paperclip,
  Plus,
  Rows3,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  FileFolderContent,
  FileFolderItem,
  FileFolderViewMode,
  FileRecord,
} from '@/lib/types';
import { formatFileSize, uploadFileViaSignedUrl } from './FileBlock';

type FolderFileKind = 'image' | 'pdf' | 'doc' | 'video' | 'audio' | 'other';
type TypeFilter = 'all' | 'image' | 'pdf' | 'doc';

function classifyFileKind(name: string, mimeType: string): FolderFileKind {
  const lowerName = name.toLowerCase();
  const lowerMime = (mimeType || '').toLowerCase();
  if (
    lowerMime.startsWith('image/') ||
    /\.(png|jpe?g|gif|webp|avif|bmp|svg|ico)$/.test(lowerName)
  ) {
    return 'image';
  }
  if (lowerMime === 'application/pdf' || lowerName.endsWith('.pdf')) {
    return 'pdf';
  }
  if (lowerMime.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/.test(lowerName)) {
    return 'video';
  }
  if (lowerMime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)$/.test(lowerName)) {
    return 'audio';
  }
  if (
    lowerMime.startsWith('text/') ||
    lowerMime.includes('json') ||
    lowerMime.includes('xml') ||
    lowerMime.includes('word') ||
    lowerMime.includes('document') ||
    lowerMime.includes('spreadsheet') ||
    lowerMime.includes('presentation') ||
    /\.(md|markdown|txt|csv|tsv|json|docx?|xlsx?|pptx?|rtf|html?)$/.test(lowerName)
  ) {
    return 'doc';
  }
  return 'other';
}

function getFileExt(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx === -1 || idx === name.length - 1) return 'FILE';
  return name.slice(idx + 1, idx + 6).toUpperCase();
}

function KindIcon({ kind, className = 'h-5 w-5' }: { kind: FolderFileKind; className?: string }) {
  switch (kind) {
    case 'image':
      return <ImageIcon className={className} aria-hidden />;
    case 'pdf':
      return <FileText className={className} aria-hidden />;
    case 'doc':
      return <FileSpreadsheet className={className} aria-hidden />;
    case 'video':
      return <Film className={className} aria-hidden />;
    case 'audio':
      return <Music className={className} aria-hidden />;
    default:
      return <Paperclip className={className} aria-hidden />;
  }
}

export interface FileFolderBlockProps {
  pageId: string;
  readOnly: boolean;
  content: FileFolderContent;
  files: FileRecord[];
  onChange: (next: FileFolderContent) => void;
  onFilesUpdated: (next: FileRecord[]) => void;
}

export function FileFolderBlock({
  pageId,
  readOnly,
  content,
  files,
  onChange,
  onFilesUpdated,
}: FileFolderBlockProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const filesRef = useRef<FileRecord[]>(files);
  filesRef.current = files;

  const title = content.title || 'File Folder';
  const description = content.description ?? '';
  const view: FileFolderViewMode =
    content.view === 'list' || content.view === 'compact' || content.view === 'grid'
      ? content.view
      : 'grid';
  const categories = useMemo(
    () => (Array.isArray(content.categories) ? content.categories.filter(Boolean) : []),
    [content.categories]
  );
  const items = useMemo<FileFolderItem[]>(
    () => (Array.isArray(content.items) ? content.items : []),
    [content.items]
  );

  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryDraft, setNewCategoryDraft] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [lightboxFileId, setLightboxFileId] = useState<string | null>(null);

  const fileMap = useMemo(() => new Map(files.map((f) => [f.id, f])), [files]);

  const resolvedItems = useMemo(() => {
    return items.map((item, index) => {
      const record = fileMap.get(item.file_id) ?? null;
      const kind: FolderFileKind = record ? classifyFileKind(record.name, record.mime_type) : 'other';
      return { item, index, record, kind };
    });
  }, [items, fileMap]);

  const visibleItems = useMemo(() => {
    return resolvedItems.filter(({ item, kind }) => {
      if (activeCategory === '__uncategorized__') {
        if (item.category) return false;
      } else if (activeCategory !== 'all') {
        if ((item.category ?? '').toLowerCase() !== activeCategory.toLowerCase()) return false;
      }
      if (typeFilter !== 'all' && kind !== typeFilter) return false;
      return true;
    });
  }, [resolvedItems, activeCategory, typeFilter]);

  const patchContent = (patch: Partial<FileFolderContent>) => {
    if (readOnly) return;
    onChange({
      title,
      description,
      view,
      categories,
      items,
      ...patch,
    });
  };

  const handleUploadFiles = async (fileList: File[]) => {
    if (readOnly || fileList.length === 0) return;
    setError(null);
    setUploadingCount(fileList.length);
    const defaultCategory =
      activeCategory !== 'all' && activeCategory !== '__uncategorized__' ? activeCategory : undefined;

    try {
      const addedItems: FileFolderItem[] = [];
      for (const file of fileList) {
        const uploaded = await uploadFileViaSignedUrl(file, { pageId });
        filesRef.current = [uploaded, ...filesRef.current.filter((f) => f.id !== uploaded.id)];
        onFilesUpdated(filesRef.current);
        addedItems.push(
          defaultCategory ? { file_id: uploaded.id, category: defaultCategory } : { file_id: uploaded.id }
        );
      }
      patchContent({ items: [...items, ...addedItems] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload file');
    } finally {
      setUploadingCount(0);
    }
  };

  const handleAddCategory = () => {
    const clean = newCategoryDraft.trim();
    setNewCategoryDraft('');
    setAddingCategory(false);
    if (!clean) return;
    if (!categories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      patchContent({ categories: [...categories, clean] });
    }
    setActiveCategory(clean);
  };

  const handleRemoveCategory = (cat: string) => {
    const nextCats = categories.filter((c) => c.toLowerCase() !== cat.toLowerCase());
    const nextItems = items.map((it) =>
      (it.category ?? '').toLowerCase() === cat.toLowerCase()
        ? { file_id: it.file_id, ...(it.caption ? { caption: it.caption } : {}) }
        : it
    );
    if (activeCategory.toLowerCase() === cat.toLowerCase()) {
      setActiveCategory('all');
    }
    patchContent({ categories: nextCats, items: nextItems });
  };

  const handleItemCategoryChange = (itemIndex: number, nextCat: string) => {
    const nextItems = items.map((it, idx) => {
      if (idx !== itemIndex) return it;
      const trimmed = nextCat.trim();
      if (!trimmed) {
        const { category: _c, ...rest } = it;
        return rest;
      }
      return { ...it, category: trimmed };
    });
    patchContent({ items: nextItems });
  };

  const handleMoveItem = (itemIndex: number, delta: -1 | 1) => {
    const target = itemIndex + delta;
    if (target < 0 || target >= items.length) return;
    const nextItems = [...items];
    const [moved] = nextItems.splice(itemIndex, 1);
    nextItems.splice(target, 0, moved);
    patchContent({ items: nextItems });
  };

  const handleRemoveItem = (itemIndex: number) => {
    patchContent({ items: items.filter((_, idx) => idx !== itemIndex) });
  };

  const lightboxIdx = lightboxFileId
    ? visibleItems.findIndex((entry) => entry.item.file_id === lightboxFileId)
    : -1;
  const activeLightbox = lightboxIdx >= 0 ? visibleItems[lightboxIdx] : null;

  return (
    <div
      onDragOver={(e) => {
        if (readOnly) return;
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          e.stopPropagation();
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setDragOver(false);
      }}
      onDrop={(e) => {
        if (readOnly) return;
        const dropped = Array.from(e.dataTransfer?.files ?? []);
        if (dropped.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        setDragOver(false);
        void handleUploadFiles(dropped);
      }}
      className={`rounded-lg border transition-colors ${
        dragOver ? 'border-accent bg-accent/5' : 'border-line bg-surface'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const chosen = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (chosen.length > 0) {
            void handleUploadFiles(chosen);
          }
        }}
      />

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line px-3.5 py-2.5">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent/10 text-accent">
            <FolderOpen className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={title}
                disabled={readOnly}
                aria-label="Folder title"
                placeholder="Folder name"
                onChange={(e) => patchContent({ title: e.target.value })}
                className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-fg outline-none placeholder:text-fg-tertiary"
              />
              <span className="shrink-0 rounded-full bg-hover px-2 py-0.5 text-[11px] font-medium text-fg-secondary">
                {items.length} {items.length === 1 ? 'file' : 'files'}
              </span>
            </div>
            {(!readOnly || description) && (
              <input
                type="text"
                value={description}
                disabled={readOnly}
                aria-label="Folder description"
                placeholder="Add description (e.g. Campaign pamphlets, final PDFs, briefs)…"
                onChange={(e) => patchContent({ description: e.target.value })}
                className="mt-0.5 w-full bg-transparent text-xs text-fg-secondary outline-none placeholder:text-fg-tertiary"
              />
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* View mode switcher */}
          <div
            role="group"
            aria-label="Folder layout"
            className="flex items-center rounded-md border border-line bg-sidebar p-0.5"
          >
            {(
              [
                { mode: 'grid', label: 'Grid', Icon: LayoutGrid },
                { mode: 'list', label: 'List', Icon: List },
                { mode: 'compact', label: 'Compact', Icon: Rows3 },
              ] as const
            ).map(({ mode, label, Icon }) => {
              const selected = view === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  disabled={readOnly}
                  title={`${label} view`}
                  aria-label={`${label} view`}
                  aria-pressed={selected}
                  onClick={() => patchContent({ view: mode })}
                  className={`btn-press flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                    selected
                      ? 'bg-surface text-fg shadow-xs'
                      : 'text-fg-secondary hover:text-fg'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              );
            })}
          </div>

          {!readOnly && (
            <button
              type="button"
              disabled={uploadingCount > 0}
              onClick={() => inputRef.current?.click()}
              className="btn-press inline-flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1.5 text-xs font-medium text-on-accent hover:opacity-90 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden />
              <span>{uploadingCount > 0 ? `Uploading (${uploadingCount})…` : 'Add files'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Category & Type Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-sidebar/40 px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveCategory('all')}
            className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-medium transition-colors ${
              activeCategory === 'all'
                ? 'bg-accent text-on-accent'
                : 'bg-hover text-fg-secondary hover:text-fg'
            }`}
          >
            All
          </button>

          {categories.map((cat) => {
            const selected = activeCategory.toLowerCase() === cat.toLowerCase();
            return (
              <span
                key={cat}
                className={`group/cat inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium transition-colors ${
                  selected
                    ? 'bg-accent text-on-accent'
                    : 'bg-hover text-fg-secondary hover:text-fg'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className="outline-none"
                >
                  {cat}
                </button>
                {!readOnly && (
                  <button
                    type="button"
                    aria-label={`Remove category ${cat}`}
                    title={`Remove ${cat}`}
                    onClick={() => handleRemoveCategory(cat)}
                    className={`rounded-full p-0.5 opacity-60 hover:opacity-100 ${
                      selected ? 'text-on-accent' : 'text-fg-tertiary hover:text-fg'
                    }`}
                  >
                    <X className="h-2.5 w-2.5" aria-hidden />
                  </button>
                )}
              </span>
            );
          })}

          {!readOnly &&
            (addingCategory ? (
              <div className="inline-flex items-center gap-1">
                <input
                  type="text"
                  value={newCategoryDraft}
                  autoFocus
                  placeholder="Category name…"
                  onChange={(e) => setNewCategoryDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCategory();
                    } else if (e.key === 'Escape') {
                      setAddingCategory(false);
                      setNewCategoryDraft('');
                    }
                  }}
                  className="w-28 rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11.5px] text-fg outline-none focus:border-accent"
                />
                <button
                  type="button"
                  onClick={handleAddCategory}
                  className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-medium text-on-accent"
                >
                  Add
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAddingCategory(true)}
                className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-line-strong px-2 py-0.5 text-[11px] text-fg-secondary hover:bg-hover hover:text-fg"
              >
                <Plus className="h-3 w-3" aria-hidden />
                <span>Category</span>
              </button>
            ))}
        </div>

        {items.length > 0 && (
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'all', label: 'All types' },
                { id: 'image', label: 'Images' },
                { id: 'pdf', label: 'PDF' },
                { id: 'doc', label: 'Docs' },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setTypeFilter(chip.id)}
                className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                  typeFilter === chip.id
                    ? 'bg-active text-fg'
                    : 'text-fg-tertiary hover:bg-hover hover:text-fg-secondary'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div className="flex items-center justify-between border-b border-danger/30 bg-danger-subtle px-3.5 py-1.5 text-xs text-danger-fg">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="rounded p-0.5 hover:bg-hover">
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      )}

      {/* Content */}
      <div className="p-3">
        {visibleItems.length === 0 ? (
          <button
            type="button"
            disabled={readOnly}
            onClick={() => inputRef.current?.click()}
            className="flex w-full flex-col items-center justify-center rounded-md border border-dashed border-line-strong bg-sidebar/30 px-4 py-8 text-center transition-colors hover:bg-hover/40 disabled:pointer-events-none"
          >
            <Upload className="mb-2 h-5 w-5 text-fg-tertiary" aria-hidden />
            <p className="text-xs font-medium text-fg">
              {items.length === 0
                ? 'Drop pamphlets, images, PDFs, or documents here'
                : 'No files match the current category or type filter'}
            </p>
            <p className="mt-0.5 text-[11px] text-fg-tertiary">
              {items.length === 0
                ? 'Click to select multiple files or drag & drop anywhere inside this folder'
                : 'Switch filters above or upload new files into this category'}
            </p>
          </button>
        ) : view === 'grid' ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {visibleItems.map(({ item, index, record, kind }) => {
              const fileName = record?.name || 'Missing file';
              const inlineUrl = record
                ? `/api/v1/files/${record.id}/download?inline=1&v=${encodeURIComponent(record.updated_at || '')}`
                : null;
              return (
                <div
                  key={`${item.file_id}-${index}`}
                  className="group/card flex flex-col overflow-hidden rounded-md border border-line bg-surface transition-shadow hover:shadow-sm"
                >
                  <div
                    onClick={() => record && setLightboxFileId(record.id)}
                    className="relative flex h-32 cursor-pointer items-center justify-center overflow-hidden bg-sidebar"
                  >
                    {kind === 'image' && inlineUrl ? (
                      <img
                        src={inlineUrl}
                        alt={fileName}
                        className="h-full w-full object-cover transition-transform duration-200 group-hover/card:scale-[1.02]"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-fg-secondary">
                        <KindIcon kind={kind} className="h-7 w-7" />
                        <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-fg-tertiary border border-line">
                          {getFileExt(fileName)}
                        </span>
                      </div>
                    )}

                    {/* Card overlay controls */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-1.5 top-1.5 flex items-center gap-0.5 rounded border border-line bg-surface/95 p-0.5 opacity-0 shadow-xs transition-opacity group-hover/card:opacity-100 focus-within:opacity-100"
                    >
                      {record && (
                        <>
                          <button
                            type="button"
                            title="Preview"
                            aria-label={`Preview ${fileName}`}
                            onClick={() => setLightboxFileId(record.id)}
                            className="rounded p-1 text-fg-secondary hover:bg-hover hover:text-fg"
                          >
                            <Maximize2 className="h-3 w-3" aria-hidden />
                          </button>
                          <a
                            href={`/api/v1/files/${record.id}/download`}
                            download={record.name}
                            title="Download"
                            aria-label={`Download ${fileName}`}
                            className="rounded p-1 text-fg-secondary hover:bg-hover hover:text-fg"
                          >
                            <Download className="h-3 w-3" aria-hidden />
                          </a>
                        </>
                      )}
                      {!readOnly && (
                        <>
                          <button
                            type="button"
                            disabled={index === 0}
                            title="Move left"
                            aria-label={`Move ${fileName} earlier`}
                            onClick={() => handleMoveItem(index, -1)}
                            className="rounded p-1 text-fg-secondary hover:bg-hover hover:text-fg disabled:opacity-30"
                          >
                            <ChevronLeft className="h-3 w-3" aria-hidden />
                          </button>
                          <button
                            type="button"
                            disabled={index === items.length - 1}
                            title="Move right"
                            aria-label={`Move ${fileName} later`}
                            onClick={() => handleMoveItem(index, 1)}
                            className="rounded p-1 text-fg-secondary hover:bg-hover hover:text-fg disabled:opacity-30"
                          >
                            <ChevronRight className="h-3 w-3" aria-hidden />
                          </button>
                          <button
                            type="button"
                            title="Remove from folder"
                            aria-label={`Remove ${fileName} from folder`}
                            onClick={() => handleRemoveItem(index)}
                            className="rounded p-1 text-danger-fg hover:bg-danger-subtle"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-1.5 p-2">
                    <div>
                      <p className="truncate text-xs font-medium text-fg" title={fileName}>
                        {fileName}
                      </p>
                      <p className="mt-0.5 text-[10.5px] text-fg-tertiary">
                        {record ? `${formatFileSize(record.size_bytes)} · ${getFileExt(fileName)}` : 'Unavailable'}
                      </p>
                    </div>

                    {categories.length > 0 && (
                      <select
                        value={item.category ?? ''}
                        disabled={readOnly}
                        aria-label={`Category for ${fileName}`}
                        onChange={(e) => handleItemCategoryChange(index, e.target.value)}
                        className="w-full rounded border border-line bg-sidebar px-1.5 py-0.5 text-[11px] text-fg-secondary outline-none focus:border-accent"
                      >
                        <option value="">Uncategorized</option>
                        {categories.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : view === 'list' ? (
          <div className="divide-y divide-line overflow-hidden rounded-md border border-line">
            {visibleItems.map(({ item, index, record, kind }) => {
              const fileName = record?.name || 'Missing file';
              const inlineUrl = record
                ? `/api/v1/files/${record.id}/download?inline=1&v=${encodeURIComponent(record.updated_at || '')}`
                : null;
              return (
                <div
                  key={`${item.file_id}-${index}`}
                  className="flex items-center gap-2.5 bg-surface px-2.5 py-2 hover:bg-hover/40"
                >
                  <button
                    type="button"
                    onClick={() => record && setLightboxFileId(record.id)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded border border-line bg-sidebar text-fg-secondary"
                  >
                    {kind === 'image' && inlineUrl ? (
                      <img src={inlineUrl} alt={fileName} className="h-full w-full object-cover" />
                    ) : (
                      <KindIcon kind={kind} className="h-4 w-4" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => record && setLightboxFileId(record.id)}
                      className="block max-w-full truncate text-left text-xs font-medium text-fg hover:text-accent"
                    >
                      {fileName}
                    </button>
                    <p className="text-[11px] text-fg-tertiary">
                      {record ? `${formatFileSize(record.size_bytes)} · ${record.mime_type}` : 'Missing file'}
                    </p>
                  </div>

                  {categories.length > 0 && (
                    <select
                      value={item.category ?? ''}
                      disabled={readOnly}
                      aria-label={`Category for ${fileName}`}
                      onChange={(e) => handleItemCategoryChange(index, e.target.value)}
                      className="max-w-[120px] rounded border border-line bg-sidebar px-1.5 py-1 text-[11px] text-fg-secondary outline-none focus:border-accent"
                    >
                      <option value="">Uncategorized</option>
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  )}

                  <div className="flex shrink-0 items-center gap-0.5">
                    {record && (
                      <>
                        <button
                          type="button"
                          title="Preview"
                          aria-label={`Preview ${fileName}`}
                          onClick={() => setLightboxFileId(record.id)}
                          className="rounded p-1.5 text-fg-secondary hover:bg-hover hover:text-fg"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden />
                        </button>
                        <a
                          href={`/api/v1/files/${record.id}/download`}
                          download={record.name}
                          title="Download"
                          aria-label={`Download ${fileName}`}
                          className="rounded p-1.5 text-fg-secondary hover:bg-hover hover:text-fg"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden />
                        </a>
                      </>
                    )}
                    {!readOnly && (
                      <>
                        <button
                          type="button"
                          disabled={index === 0}
                          title="Move up"
                          aria-label={`Move ${fileName} up`}
                          onClick={() => handleMoveItem(index, -1)}
                          className="rounded p-1 text-fg-secondary hover:bg-hover hover:text-fg disabled:opacity-30"
                        >
                          <ChevronUp className="h-3.5 w-3.5" aria-hidden />
                        </button>
                        <button
                          type="button"
                          disabled={index === items.length - 1}
                          title="Move down"
                          aria-label={`Move ${fileName} down`}
                          onClick={() => handleMoveItem(index, 1)}
                          className="rounded p-1 text-fg-secondary hover:bg-hover hover:text-fg disabled:opacity-30"
                        >
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                        </button>
                        <button
                          type="button"
                          title="Remove from folder"
                          aria-label={`Remove ${fileName} from folder`}
                          onClick={() => handleRemoveItem(index)}
                          className="rounded p-1.5 text-danger-fg hover:bg-danger-subtle"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Compact directory view */
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {visibleItems.map(({ item, index, record, kind }) => {
              const fileName = record?.name || 'Missing file';
              return (
                <div
                  key={`${item.file_id}-${index}`}
                  className="flex items-center gap-2 rounded-md border border-line bg-sidebar/40 px-2.5 py-1.5 hover:bg-hover/60"
                >
                  <KindIcon kind={kind} className="h-4 w-4 shrink-0 text-fg-secondary" />
                  <button
                    type="button"
                    onClick={() => record && setLightboxFileId(record.id)}
                    className="min-w-0 flex-1 truncate text-left text-xs font-medium text-fg hover:text-accent"
                  >
                    {fileName}
                  </button>
                  {item.category && (
                    <span className="shrink-0 rounded bg-surface px-1.5 py-0.5 text-[10px] text-fg-secondary border border-line">
                      {item.category}
                    </span>
                  )}
                  {record && (
                    <a
                      href={`/api/v1/files/${record.id}/download`}
                      download={record.name}
                      title="Download"
                      aria-label={`Download ${fileName}`}
                      className="rounded p-1 text-fg-secondary hover:bg-surface hover:text-fg"
                    >
                      <Download className="h-3 w-3" aria-hidden />
                    </a>
                  )}
                  {!readOnly && (
                    <button
                      type="button"
                      title="Remove from folder"
                      aria-label={`Remove ${fileName} from folder`}
                      onClick={() => handleRemoveItem(index)}
                      className="rounded p-1 text-fg-tertiary hover:bg-danger-subtle hover:text-danger-fg"
                    >
                      <X className="h-3 w-3" aria-hidden />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Preview Lightbox */}
      {activeLightbox?.record && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${activeLightbox.record.name}`}
          onClick={() => setLightboxFileId(null)}
          className="anim-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-scrim/60 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="anim-modal-in n-surface n-border flex w-full max-w-5xl flex-col overflow-hidden rounded-[8px] border shadow-2xl"
          >
            <div className="n-border flex items-center justify-between gap-3 border-b px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-fg">{activeLightbox.record.name}</p>
                <p className="text-[11px] text-fg-secondary">
                  {activeLightbox.record.mime_type} · {formatFileSize(activeLightbox.record.size_bytes)}
                  {activeLightbox.item.category ? ` · ${activeLightbox.item.category}` : ''}
                </p>
              </div>

              <div className="flex items-center gap-1.5">
                {visibleItems.length > 1 && (
                  <>
                    <button
                      type="button"
                      aria-label="Previous file"
                      onClick={() => {
                        const prev = visibleItems[(lightboxIdx - 1 + visibleItems.length) % visibleItems.length];
                        if (prev) setLightboxFileId(prev.item.file_id);
                      }}
                      className="btn-press rounded border border-line p-1 text-fg-secondary hover:bg-hover hover:text-fg"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden />
                    </button>
                    <span className="text-xs text-fg-tertiary">
                      {lightboxIdx + 1} / {visibleItems.length}
                    </span>
                    <button
                      type="button"
                      aria-label="Next file"
                      onClick={() => {
                        const next = visibleItems[(lightboxIdx + 1) % visibleItems.length];
                        if (next) setLightboxFileId(next.item.file_id);
                      }}
                      className="btn-press rounded border border-line p-1 text-fg-secondary hover:bg-hover hover:text-fg"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden />
                    </button>
                  </>
                )}
                <a
                  href={`/api/v1/files/${activeLightbox.record.id}/download`}
                  download={activeLightbox.record.name}
                  className="btn-press inline-flex items-center gap-1 rounded border border-line px-2.5 py-1 text-xs font-medium text-fg hover:bg-hover"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden />
                  <span>Download</span>
                </a>
                <button
                  type="button"
                  aria-label="Close preview"
                  onClick={() => setLightboxFileId(null)}
                  className="btn-press rounded p-1 text-fg-secondary hover:bg-hover"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>
            </div>

            <div className="flex max-h-[78vh] items-center justify-center overflow-auto p-4">
              {activeLightbox.kind === 'image' ? (
                <img
                  src={`/api/v1/files/${activeLightbox.record.id}/download?inline=1&v=${encodeURIComponent(
                    activeLightbox.record.updated_at || ''
                  )}`}
                  alt={activeLightbox.record.name}
                  className="max-h-[72vh] w-auto rounded object-contain"
                />
              ) : activeLightbox.kind === 'pdf' ? (
                <iframe
                  title={`PDF ${activeLightbox.record.name}`}
                  src={`/api/v1/files/${activeLightbox.record.id}/download?inline=1#view=FitH`}
                  className="h-[72vh] w-full rounded border border-line bg-surface"
                />
              ) : activeLightbox.kind === 'video' ? (
                <video
                  src={`/api/v1/files/${activeLightbox.record.id}/download?inline=1`}
                  controls
                  className="max-h-[72vh] w-full rounded"
                />
              ) : activeLightbox.kind === 'audio' ? (
                <audio
                  src={`/api/v1/files/${activeLightbox.record.id}/download?inline=1`}
                  controls
                  className="w-full max-w-md"
                />
              ) : (
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                  <FileCode2 className="h-10 w-10 text-fg-tertiary" aria-hidden />
                  <div>
                    <p className="text-sm font-medium text-fg">{activeLightbox.record.name}</p>
                    <p className="mt-0.5 text-xs text-fg-secondary">
                      {formatFileSize(activeLightbox.record.size_bytes)} · {activeLightbox.record.mime_type}
                    </p>
                  </div>
                  <a
                    href={`/api/v1/files/${activeLightbox.record.id}/download`}
                    download={activeLightbox.record.name}
                    className="btn-press inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-on-accent"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden />
                    <span>Download file</span>
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
