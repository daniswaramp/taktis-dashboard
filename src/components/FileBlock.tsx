'use client';

import { useEffect, useRef, useState } from 'react';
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl border border-neutral-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-neutral-900">{file.name}</h3>
            <p className="text-xs text-neutral-500">
              {file.mime_type} · {formatFileSize(file.size_bytes)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-sm text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800"
          >
            ×
          </button>
        </div>

        <div className="flex-1 overflow-hidden p-4">
          {error && (
            <div className="mb-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}
          {loading ? (
            <div className="py-16 text-center text-xs text-neutral-400">Loading file contents…</div>
          ) : (
            <textarea
              value={textContent}
              onChange={(e) => setTextContent(e.target.value)}
              rows={16}
              spellCheck={false}
              className="h-96 w-full resize-y rounded-lg border border-neutral-200 bg-neutral-50 p-3 font-mono text-xs text-neutral-900 outline-none focus:border-neutral-400 focus:bg-white"
            />
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-neutral-200 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading || saving}
            onClick={handleSave}
            className="rounded-md bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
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
}: FileBlockProps) {
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingText, setEditingText] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');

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
        className={`rounded-lg border border-dashed p-4 text-center transition-colors ${
          dragOver ? 'border-neutral-500 bg-neutral-100' : 'border-neutral-300 bg-neutral-50'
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
        <p className="text-xs text-neutral-600">
          {busy
            ? 'Uploading file…'
            : fileId
              ? 'Linked file unavailable. Upload a file to attach:'
              : 'Drop a file here or choose a file to upload'}
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => uploadInputRef.current?.click()}
          className="mt-2 rounded-md border border-neutral-200 bg-white px-3 py-1 text-xs font-medium text-neutral-800 hover:bg-neutral-100 disabled:opacity-50"
        >
          {busy ? 'Uploading…' : 'Choose file'}
        </button>
        {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
      </div>
    );
  }

  const editable = isTextEditableFile(fileRecord.name, fileRecord.mime_type);

  return (
    <div className="rounded-lg border border-neutral-200 bg-neutral-50/70 p-3">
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

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-neutral-200 bg-white text-sm">
            📎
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
                  className="min-w-0 flex-1 rounded border border-neutral-300 bg-white px-2 py-0.5 text-xs text-neutral-900 outline-none"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRenameSubmit()}
                  className="rounded bg-neutral-900 px-2 py-0.5 text-[11px] font-medium text-white"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setRenaming(false)}
                  className="rounded border border-neutral-200 bg-white px-2 py-0.5 text-[11px] text-neutral-600"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <p className="truncate text-sm font-medium text-neutral-900">{fileRecord.name}</p>
            )}
            <p className="truncate text-xs text-neutral-500">
              {formatFileSize(fileRecord.size_bytes)} · {fileRecord.mime_type}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <a
            href={`/api/v1/files/${fileRecord.id}/download`}
            download={fileRecord.name}
            className="rounded border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100"
          >
            Download
          </a>
          {editable && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditingText(true)}
              className="rounded border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-50"
            >
              Edit
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setRenameDraft(fileRecord.name);
              setRenaming(true);
            }}
            className="rounded border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-50"
          >
            Rename
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => replaceInputRef.current?.click()}
            className="rounded border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-50"
          >
            {busy ? 'Working…' : 'Replace'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleDelete()}
            className="rounded border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            Delete
          </button>
        </div>
      </div>

      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}

      {editingText && (
        <TextFileEditorModal
          file={fileRecord}
          onClose={() => setEditingText(false)}
          onSaved={(updated) => onFileUpdated(updated)}
        />
      )}
    </div>
  );
}
