'use client';

import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, Upload } from 'lucide-react';
import { isTextEditableFile, type FileRecord, type Page } from '@/lib/types';
import { formatFileSize, TextFileEditorModal, uploadFileViaSignedUrl } from '../FileBlock';

/**
 * All workspace files (the former "Files" drawer), now reached from Search: upload, download,
 * edit text files and delete. `filter` narrows the list by file name.
 */
export function FilesManager({
  files,
  pagesById,
  filter = '',
  onFilesChange,
  onFileDeleted,
  onFileSaved,
  onOpenPage,
  onError,
}: {
  files: FileRecord[];
  pagesById: ReadonlyMap<string, Page>;
  filter?: string;
  onFilesChange: (updater: (prev: FileRecord[]) => FileRecord[]) => void;
  /** Called after a file was deleted so open pages can drop it too. */
  onFileDeleted?: (fileId: string) => void;
  onFileSaved?: (file: FileRecord) => void;
  onOpenPage: (pageId: string) => void;
  onError: (message: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [editing, setEditing] = useState<FileRecord | null>(null);

  const needle = filter.trim().toLowerCase();
  const visible = needle ? files.filter((f) => f.name.toLowerCase().includes(needle)) : files;

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const uploaded = await uploadFileViaSignedUrl(file, { pageId: null, blockId: null });
      onFilesChange((prev) => [uploaded, ...prev]);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'File upload failed');
    } finally {
      setUploading(false);
    }
  };

  const remove = async (fileId: string) => {
    try {
      const res = await fetch(`/api/v1/files/${fileId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete file');
      onFilesChange((prev) => prev.filter((f) => f.id !== fileId));
      onFileDeleted?.(fileId);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to delete file');
    }
  };

  const actionCls =
    'btn-press rounded-md border border-line px-2 py-0.5 text-[12px] font-medium outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50';

  return (
    <div>
      <div className="flex items-center justify-between px-2 pb-2">
        <p className="text-[12.5px] text-fg-secondary">
          {files.length} stored file{files.length === 1 ? '' : 's'}
        </p>
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          aria-label="Choose a file to upload"
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            e.target.value = '';
            if (chosen) void upload(chosen);
          }}
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className={`${actionCls} inline-flex items-center gap-1 disabled:opacity-50`}
        >
          <Upload className="h-3 w-3" aria-hidden="true" />
          {uploading ? 'Uploading…' : 'Upload'}
        </button>
      </div>

      {visible.length === 0 ? (
        <p className="px-3 py-8 text-center text-[13px] text-fg-secondary">
          {needle ? 'No files match your search.' : 'No files uploaded yet.'}
        </p>
      ) : (
        <ul className="space-y-1">
          {visible.map((f) => {
            const editable = isTextEditableFile(f.name, f.mime_type);
            const linked = f.page_id ? pagesById.get(f.page_id) : undefined;
            return (
              <li key={f.id} className="rounded-lg border border-line px-3 py-2 text-[13px]">
                <div className="flex items-start gap-2.5">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-fg-tertiary" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{f.name}</p>
                    <p className="truncate text-[12px] text-fg-secondary">
                      {formatFileSize(f.size_bytes)} · {f.mime_type}
                    </p>
                    {linked && (
                      <button
                        type="button"
                        onClick={() => onOpenPage(linked.id)}
                        className="mt-0.5 max-w-full truncate rounded text-[12px] text-fg-secondary underline outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/50"
                      >
                        ↗ {linked.title || 'Untitled'}
                      </button>
                    )}
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <a href={`/api/v1/files/${f.id}/download`} download={f.name} className={actionCls}>
                        Download
                      </a>
                      {editable && (
                        <button type="button" onClick={() => setEditing(f)} className={actionCls}>
                          Edit
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void remove(f.id)}
                        className="btn-press rounded-md border border-danger/30 px-2 py-0.5 text-[12px] font-medium text-danger-fg outline-none hover:bg-danger-subtle focus-visible:ring-2 focus-visible:ring-accent/50"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editing &&
        createPortal(
        <TextFileEditorModal
          file={editing}
          onClose={() => setEditing(null)}
          onSaved={(updated) => {
            onFilesChange((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
            onFileSaved?.(updated);
          }}
        />,
        document.body,
      )}
    </div>
  );
}
