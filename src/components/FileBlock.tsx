'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileText,
  Image as ImageIcon,
  Maximize2,
  Paperclip,
  Pencil,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { renderMarkdownDocument } from '@/lib/markdown';
import { parseCsvWithHeaders } from '@/lib/notion-import';
import { isTextEditableFile, type FileRecord } from '@/lib/types';

const MAX_DIRECT_FORMDATA_BYTES = 4 * 1024 * 1024;

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

type PreviewKind = 'image' | 'svg' | 'html' | 'markdown' | 'csv' | 'text' | 'pdf' | 'audio' | 'video' | 'none';

function getPreviewKind(name: string, mimeType: string): PreviewKind {
  const lowerName = name.toLowerCase();
  const lowerMime = (mimeType || '').toLowerCase();

  if (lowerMime === 'image/svg+xml' || lowerName.endsWith('.svg')) return 'svg';
  if (lowerMime.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif|bmp|ico)$/.test(lowerName)) {
    return 'image';
  }
  if (lowerMime === 'text/html' || /\.(html?|xhtml)$/.test(lowerName)) return 'html';
  if (lowerMime === 'text/markdown' || /\.(md|markdown|mdx)$/.test(lowerName)) return 'markdown';
  if (lowerMime === 'text/csv' || /\.(csv|tsv)$/.test(lowerName)) return 'csv';
  if (
    lowerMime === 'text/plain' ||
    lowerMime === 'application/json' ||
    /\.(txt|json|log|yaml|yml|toml|ini|sql|ts|tsx|js|jsx|py|sh|css)$/.test(lowerName)
  ) {
    return 'text';
  }
  if (lowerMime === 'application/pdf' || lowerName.endsWith('.pdf')) return 'pdf';
  if (lowerMime.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/.test(lowerName)) return 'video';
  if (lowerMime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)$/.test(lowerName)) return 'audio';
  return 'none';
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data?.error) return data.error;
  } catch {
    // Ignore non-JSON error body.
  }
  return fallback;
}

/**
 * Uploads a browser File directly to Supabase Storage via signed URL, then finalizes DB metadata.
 */
export async function uploadFileViaSignedUrl(
  file: File,
  opts: { pageId?: string | null; blockId?: string | null } = {}
): Promise<FileRecord> {
  const mimeType = file.type || 'application/octet-stream';

  const urlRes = await fetch('/api/v1/files/upload-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: file.name,
      mime_type: mimeType,
      page_id: opts.pageId ?? null,
    }),
  });

  if (!urlRes.ok) {
    throw new Error(await readErrorMessage(urlRes, 'Failed to request upload URL'));
  }

  const { storage_path, signed_url } = (await urlRes.json()) as {
    storage_path: string;
    signed_url: string;
  };

  const putRes = await fetch(signed_url, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType },
    body: file,
  });

  if (!putRes.ok) {
    throw new Error(`Storage upload failed (${putRes.status})`);
  }

  const finalizeRes = await fetch('/api/v1/files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      finalize: true,
      storage_path,
      name: file.name,
      mime_type: mimeType,
      size_bytes: file.size,
      page_id: opts.pageId ?? null,
      block_id: opts.blockId ?? null,
    }),
  });

  if (!finalizeRes.ok) {
    throw new Error(await readErrorMessage(finalizeRes, 'Failed to finalize uploaded file'));
  }

  const data = (await finalizeRes.json()) as { file: FileRecord };
  return data.file;
}

interface TextFileEditorModalProps {
  file: FileRecord;
  onClose: () => void;
  onSaved: (updated: FileRecord) => void;
}

export function TextFileEditorModal({ file, onClose, onSaved }: TextFileEditorModalProps) {
  const [textContent, setTextContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    fetch(`/api/v1/files/${file.id}?include_text=true`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(await readErrorMessage(res, 'Failed to load file contents'));
        }
        return (await res.json()) as { file: FileRecord; text_content?: string };
      })
      .then((data) => {
        if (!active) return;
        setTextContent(data.text_content ?? '');
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load file');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [file.id]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/files/${file.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text_content: textContent }),
      });
      if (!res.ok) {
        throw new Error(await readErrorMessage(res, 'Failed to save file'));
      }
      const data = (await res.json()) as { file: FileRecord };
      onSaved(data.file);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save file');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Edit ${file.name}`}
      className="anim-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-scrim/40 p-4"
    >
      <div className="anim-modal-in n-surface n-border flex max-h-[85vh] w-full max-w-2xl flex-col rounded-[8px] border shadow-2xl">
        <div className="n-border flex items-center justify-between border-b px-4 py-3">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold">{file.name}</h3>
            <p className="n-muted text-xs">
              {file.mime_type} · {formatFileSize(file.size_bytes)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-press n-muted n-hover rounded-[4px] p-1"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-hidden p-4">
          {error && (
            <div className="mb-3 rounded border border-danger/30 bg-danger-subtle px-3 py-2 text-xs text-danger-fg">
              {error}
            </div>
          )}
          {loading ? (
            <div className="n-muted py-16 text-center text-xs">Loading file contents…</div>
          ) : (
            <textarea
              value={textContent}
              onChange={(e) => setTextContent(e.target.value)}
              rows={16}
              spellCheck={false}
              className="n-border h-96 w-full resize-y rounded-[4px] border bg-transparent p-3 font-mono text-xs outline-none focus:border-accent"
            />
          )}
        </div>

        <div className="n-border flex items-center justify-end gap-2 border-t px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="btn-press n-border n-hover rounded-[4px] border px-3 py-1.5 text-xs font-medium"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading || saving}
            onClick={handleSave}
            className="btn-press rounded-[4px] bg-accent px-3 py-1.5 text-xs font-medium text-on-accent hover:bg-accent-hover disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </div>
    </div>
  );
}

interface FileBlockProps {
  blockId: string;
  pageId: string;
  fileId: string | null;
  fileRecord: FileRecord | null;
  onFileLinked: (file: FileRecord) => Promise<void> | void;
  onFileUpdated: (file: FileRecord) => void;
  onFileDeleted: (fileId: string) => void;
  onOldFileRemoved?: (oldFileId: string) => void;
  onInsertMarkdownToPage?: (markdown: string) => Promise<void>;
}

export function FileBlock({
  blockId,
  pageId,
  fileId,
  fileRecord,
  onFileLinked,
  onFileUpdated,
  onFileDeleted,
  onOldFileRemoved,
  onInsertMarkdownToPage,
}: FileBlockProps) {
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingText, setEditingText] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [showPreview, setShowPreview] = useState(true);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [textLoading, setTextLoading] = useState(false);

  const previewKind: PreviewKind = fileRecord
    ? getPreviewKind(fileRecord.name, fileRecord.mime_type)
    : 'none';

  const isTextPreview =
    previewKind === 'html' ||
    previewKind === 'markdown' ||
    previewKind === 'csv' ||
    previewKind === 'text';

  useEffect(() => {
    if (!fileRecord || !isTextPreview || (!showPreview && !lightboxOpen)) return;
    let active = true;
    setTextLoading(true);
    fetch(`/api/v1/files/${fileRecord.id}?include_text=true`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { text_content?: string } | null) => {
        if (active && data?.text_content !== undefined) {
          setTextPreview(data.text_content);
        }
      })
      .finally(() => {
        if (active) setTextLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fileRecord?.id, fileRecord?.updated_at, isTextPreview, showPreview, lightboxOpen]);

  const handleUploadNew = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const uploaded = await uploadFileViaSignedUrl(file, { pageId, blockId });
      await onFileLinked(uploaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const handleReplace = async (newFile: File) => {
    if (!fileRecord) return;
    setBusy(true);
    setError(null);
    try {
      if (newFile.size <= MAX_DIRECT_FORMDATA_BYTES) {
        const formData = new FormData();
        formData.append('file', newFile);
        formData.append('name', newFile.name);
        formData.append('mime_type', newFile.type || 'application/octet-stream');
        const res = await fetch(`/api/v1/files/${fileRecord.id}`, {
          method: 'PATCH',
          body: formData,
        });
        if (!res.ok) {
          throw new Error(await readErrorMessage(res, 'Failed to replace file'));
        }
        const data = (await res.json()) as { file: FileRecord };
        onFileUpdated(data.file);
      } else {
        const uploaded = await uploadFileViaSignedUrl(newFile, { pageId, blockId });
        await onFileLinked(uploaded);
        const delRes = await fetch(`/api/v1/files/${fileRecord.id}`, { method: 'DELETE' });
        if (!delRes.ok) {
          throw new Error(
            await readErrorMessage(
              delRes,
              'New file linked, but failed to delete previous file'
            )
          );
        }
        onOldFileRemoved?.(fileRecord.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to replace file');
    } finally {
      setBusy(false);
    }
  };

  const handleRenameSubmit = async () => {
    if (!fileRecord) return;
    const trimmed = renameDraft.trim();
    if (!trimmed || trimmed === fileRecord.name) {
      setRenaming(false);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/files/${fileRecord.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      if (!res.ok) {
        throw new Error(await readErrorMessage(res, 'Failed to rename file'));
      }
      const data = (await res.json()) as { file: FileRecord };
      onFileUpdated(data.file);
      setRenaming(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rename file');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!fileRecord) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/files/${fileRecord.id}`, { method: 'DELETE' });
      if (!res.ok) {
        throw new Error(await readErrorMessage(res, 'Failed to delete file'));
      }
      onFileDeleted(fileRecord.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete file');
    } finally {
      setBusy(false);
    }
  };

  if (!fileId || !fileRecord) {
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const dropped = e.dataTransfer.files?.[0];
          if (dropped) {
            void handleUploadNew(dropped);
          }
        }}
        className={`n-border rounded-[6px] border border-dashed p-4 text-center transition-colors ${
          dragOver ? 'border-accent bg-accent/5' : ''
        }`}
      >
        <input
          ref={uploadInputRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            e.target.value = '';
            if (chosen) {
              void handleUploadNew(chosen);
            }
          }}
        />
        <p className="n-muted text-xs">
          {busy
            ? 'Uploading file…'
            : fileId
              ? 'Linked file unavailable. Upload a file to attach:'
              : 'Drop a file here (images, SVG, HTML, PDF, docs) or choose a file'}
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => uploadInputRef.current?.click()}
          className="btn-press n-border n-hover mt-2 rounded-[4px] border px-3 py-1 text-xs font-medium disabled:opacity-50"
        >
          {busy ? 'Uploading…' : 'Choose file'}
        </button>
        {error && <p className="mt-2 text-xs text-danger-fg">{error}</p>}
      </div>
    );
  }

  const editable = isTextEditableFile(fileRecord.name, fileRecord.mime_type);
  const inlineUrl = `/api/v1/files/${fileRecord.id}/download?inline=1&v=${encodeURIComponent(
    fileRecord.updated_at || ''
  )}`;

  const renderPreviewBody = (fullscreen = false) => {
    if (previewKind === 'image' || previewKind === 'svg') {
      return (
        <div
          className={`flex items-center justify-center overflow-hidden rounded-[4px] border n-border ${
            fullscreen ? 'max-h-[78vh] p-4' : 'max-h-96 p-2'
          }`}
          style={{
            backgroundImage:
              previewKind === 'svg' || fileRecord.name.toLowerCase().endsWith('.png')
                ? 'radial-gradient(color-mix(in srgb, var(--text-secondary) 18%, transparent) 1px, transparent 1px)'
                : undefined,
            backgroundSize: '12px 12px',
          }}
        >
          <img
            src={inlineUrl}
            alt={fileRecord.name}
            onClick={() => !fullscreen && setLightboxOpen(true)}
            className={`rounded-[3px] object-contain ${
              fullscreen ? 'max-h-[74vh] w-auto' : 'max-h-80 w-auto cursor-zoom-in'
            }`}
          />
        </div>
      );
    }

    if (previewKind === 'html') {
      return (
        <div className="n-border overflow-hidden rounded-[4px] border bg-paper">
          {textLoading && textPreview === null ? (
            <div className="py-12 text-center text-xs text-fg-secondary">Loading HTML preview…</div>
          ) : (
            <iframe
              title={`Preview ${fileRecord.name}`}
              sandbox="allow-scripts"
              srcDoc={textPreview ?? ''}
              className={`w-full bg-paper ${fullscreen ? 'h-[76vh]' : 'h-80'}`}
            />
          )}
        </div>
      );
    }

    if (previewKind === 'markdown') {
      return (
        <div
          className={`n-border overflow-y-auto rounded-[4px] border bg-surface/70 px-4 py-3 text-fg ${
            fullscreen ? 'max-h-[76vh]' : 'max-h-96'
          }`}
        >
          {textLoading && textPreview === null ? (
            <div className="py-8 text-center text-xs opacity-60">Loading Markdown…</div>
          ) : (
            <div>{renderMarkdownDocument(textPreview ?? '')}</div>
          )}
        </div>
      );
    }

    if (previewKind === 'csv') {
      const parsed = textPreview ? parseCsvWithHeaders(textPreview) : { headers: [], rows: [] };
      return (
        <div
          className={`n-border overflow-auto rounded-[4px] border bg-surface/70 ${
            fullscreen ? 'max-h-[76vh]' : 'max-h-80'
          }`}
        >
          {textLoading && textPreview === null ? (
            <div className="py-8 text-center text-xs opacity-60">Loading CSV…</div>
          ) : parsed.headers.length === 0 ? (
            <div className="p-3 text-xs opacity-60">Empty CSV file.</div>
          ) : (
            <table className="min-w-full border-collapse text-left text-xs">
              <thead>
                <tr className="n-border border-b bg-sidebar">
                  {parsed.headers.map((h) => (
                    <th key={h} className="n-border border-r px-2.5 py-1.5 font-semibold last:border-r-0">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {parsed.rows.slice(0, 50).map((r, rIdx) => (
                  <tr key={rIdx} className="n-border border-b last:border-b-0">
                    {parsed.headers.map((h) => (
                      <td key={h} className="n-border border-r px-2.5 py-1 last:border-r-0">
                        {r[h] ?? ''}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      );
    }

    if (previewKind === 'text') {
      return (
        <div
          className={`n-border overflow-auto rounded-[4px] border bg-sidebar/70 p-3 font-mono text-xs whitespace-pre-wrap ${
            fullscreen ? 'max-h-[76vh]' : 'max-h-80'
          }`}
        >
          {textLoading && textPreview === null ? 'Loading file…' : textPreview ?? ''}
        </div>
      );
    }

    if (previewKind === 'pdf') {
      return (
        <iframe
          title={`PDF ${fileRecord.name}`}
          src={inlineUrl}
          className={`n-border w-full rounded-[4px] border bg-paper ${
            fullscreen ? 'h-[78vh]' : 'h-96'
          }`}
        />
      );
    }

    if (previewKind === 'video') {
      return (
        <video
          src={inlineUrl}
          controls
          className={`n-border w-full rounded-[4px] border bg-scrim ${
            fullscreen ? 'max-h-[78vh]' : 'max-h-80'
          }`}
        />
      );
    }

    if (previewKind === 'audio') {
      return <audio src={inlineUrl} controls className="w-full" />;
    }

    return null;
  };

  const isInlineImage =
    (previewKind === 'image' || previewKind === 'svg') &&
    showPreview &&
    !renaming &&
    !editingText;

  return (
    <div
      className={
        isInlineImage
          ? 'group/img relative my-1'
          : 'n-border n-card-surface rounded-[6px] border p-3'
      }
    >
      <input
        ref={replaceInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const chosen = e.target.files?.[0];
          e.target.value = '';
          if (chosen) {
            void handleReplace(chosen);
          }
        }}
      />

      {isInlineImage ? (
        <div
          className="relative inline-block max-w-full overflow-hidden rounded-md"
          style={{
            backgroundImage:
              previewKind === 'svg' || fileRecord.name.toLowerCase().endsWith('.png')
                ? 'radial-gradient(color-mix(in srgb, var(--text-secondary) 14%, transparent) 1px, transparent 1px)'
                : undefined,
            backgroundSize: '12px 12px',
          }}
        >
          <img
            src={inlineUrl}
            alt={fileRecord.name}
            onClick={() => setLightboxOpen(true)}
            className="block max-h-[520px] max-w-full cursor-zoom-in rounded-md object-contain"
          />
          <div className="absolute right-2 top-2 flex items-center gap-0.5 rounded-md border border-line bg-surface/95 p-0.5 text-fg opacity-0 shadow-sm transition-opacity group-hover/img:opacity-100 focus-within:opacity-100">
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              title="Expand preview"
              aria-label="Expand preview"
              className="btn-press rounded p-1.5 text-fg-secondary hover:bg-hover hover:text-fg"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <a
              href={`/api/v1/files/${fileRecord.id}/download`}
              download={fileRecord.name}
              title="Download"
              aria-label="Download"
              className="btn-press rounded p-1.5 text-fg-secondary hover:bg-hover hover:text-fg"
            >
              <Download className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setRenameDraft(fileRecord.name);
                setRenaming(true);
              }}
              title="Rename"
              aria-label="Rename"
              className="btn-press rounded p-1.5 text-fg-secondary hover:bg-hover hover:text-fg disabled:opacity-50"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => replaceInputRef.current?.click()}
              title="Replace file"
              aria-label="Replace file"
              className="btn-press rounded p-1.5 text-fg-secondary hover:bg-hover hover:text-fg disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowPreview(false)}
              title="Hide preview"
              aria-label="Hide preview"
              className="btn-press rounded p-1.5 text-fg-secondary hover:bg-hover hover:text-fg"
            >
              <EyeOff className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDelete()}
              title="Delete file"
              aria-label="Delete file"
              className="btn-press rounded p-1.5 text-danger-fg hover:bg-danger-subtle disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="n-border flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] border">
            {previewKind === 'image' || previewKind === 'svg' ? (
              <ImageIcon className="n-muted h-4 w-4" />
            ) : previewKind === 'html' ? (
              <FileCode2 className="n-muted h-4 w-4" />
            ) : previewKind === 'pdf' ? (
              <FileText className="n-muted h-4 w-4" />
            ) : (
              <Paperclip className="n-muted h-4 w-4" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            {renaming ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleRenameSubmit();
                    } else if (e.key === 'Escape') {
                      setRenaming(false);
                    }
                  }}
                  autoFocus
                  className="n-border min-w-0 flex-1 rounded-[4px] border bg-transparent px-2 py-0.5 text-xs outline-none focus:border-accent"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRenameSubmit()}
                  className="btn-press rounded-[4px] bg-accent px-2 py-0.5 text-[11px] font-medium text-on-accent"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setRenaming(false)}
                  className="btn-press n-border n-hover rounded-[4px] border px-2 py-0.5 text-[11px]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <p className="truncate text-[13.5px] font-medium">{fileRecord.name}</p>
            )}
            <p className="n-muted truncate text-[11.5px]">
              {formatFileSize(fileRecord.size_bytes)} · {fileRecord.mime_type}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {previewKind !== 'none' && (
            <>
              <button
                type="button"
                onClick={() => setShowPreview((p) => !p)}
                title={showPreview ? 'Hide preview' : 'Show preview'}
                className="btn-press n-border n-hover inline-flex items-center gap-1 rounded-[4px] border px-2 py-1 text-xs font-medium"
              >
                {showPreview ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                <span>{showPreview ? 'Hide' : 'Preview'}</span>
              </button>
              {(previewKind === 'image' ||
                previewKind === 'svg' ||
                isTextPreview ||
                previewKind === 'pdf') && (
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  title="Expand preview"
                  aria-label="Expand preview"
                  className="btn-press n-border n-hover rounded-[4px] border p-1.5"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
              )}
              {previewKind === 'markdown' && onInsertMarkdownToPage && textPreview !== null && (
                <button
                  type="button"
                  onClick={() => void onInsertMarkdownToPage(textPreview)}
                  title="Insert Markdown blocks into this page"
                  className="btn-press n-border n-hover rounded-[4px] border px-2 py-1 text-xs font-medium"
                >
                  Insert into page
                </button>
              )}
            </>
          )}
          <a
            href={`/api/v1/files/${fileRecord.id}/download`}
            download={fileRecord.name}
            title="Download"
            className="btn-press n-border n-hover inline-flex items-center gap-1 rounded-[4px] border px-2 py-1 text-xs font-medium"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download</span>
          </a>
          {editable && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditingText(true)}
              className="btn-press n-border n-hover inline-flex items-center gap-1 rounded-[4px] border px-2 py-1 text-xs font-medium disabled:opacity-50"
            >
              <Pencil className="h-3 w-3" />
              <span>Edit</span>
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setRenameDraft(fileRecord.name);
              setRenaming(true);
            }}
            className="btn-press n-border n-hover rounded-[4px] border px-2 py-1 text-xs font-medium disabled:opacity-50"
          >
            Rename
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => replaceInputRef.current?.click()}
            title="Replace file"
            className="btn-press n-border n-hover inline-flex items-center gap-1 rounded-[4px] border px-2 py-1 text-xs font-medium disabled:opacity-50"
          >
            <RefreshCw className="h-3 w-3" />
            <span>{busy ? 'Working…' : 'Replace'}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleDelete()}
            title="Delete file"
            aria-label="Delete file"
            className="btn-press rounded-[4px] border border-danger/30 px-2 py-1 text-xs font-medium text-danger-fg hover:bg-danger-subtle disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

          {previewKind !== 'none' && showPreview && (
            <div className="anim-view mt-3">{renderPreviewBody(false)}</div>
          )}
        </>
      )}

      {error && <p className="mt-2 text-xs text-danger-fg">{error}</p>}

      {editingText && (
        <TextFileEditorModal
          file={fileRecord}
          onClose={() => setEditingText(false)}
          onSaved={(updated) => onFileUpdated(updated)}
        />
      )}

      {lightboxOpen && previewKind !== 'none' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${fileRecord.name}`}
          onClick={() => setLightboxOpen(false)}
          className="anim-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-scrim/60 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="anim-modal-in n-surface n-border flex w-full max-w-5xl flex-col overflow-hidden rounded-[8px] border shadow-2xl"
          >
            <div className="n-border flex items-center justify-between border-b px-4 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{fileRecord.name}</p>
                <p className="n-muted text-[11px]">
                  {fileRecord.mime_type} · {formatFileSize(fileRecord.size_bytes)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                className="btn-press n-muted n-hover rounded-[4px] p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4">{renderPreviewBody(true)}</div>
          </div>
        </div>
      )}
    </div>
  );
}
