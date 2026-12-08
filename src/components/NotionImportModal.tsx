'use client';

import { useState } from 'react';
import {
  buildNotionImportPlan,
  extractNotionZipEntries,
  stripNotionId,
  type NotionImportPlan,
  type ParsedBlockInput,
} from '@/lib/notion-import';
import type { FileRecord, Page } from '@/lib/types';

interface NotionImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: (firstPageId: string | null) => Promise<void>;
}

async function uploadAttachmentViaSignedUrl(
  name: string,
  mimeType: string,
  bytes: Uint8Array,
  pageId: string | null
): Promise<FileRecord> {
  const urlRes = await fetch('/api/v1/files/upload-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mime_type: mimeType }),
  });
  if (!urlRes.ok) {
    let detail = '';
    try {
      const errData = (await urlRes.json()) as { error?: string };
      if (errData?.error) detail = `: ${errData.error}`;
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(`Failed to prepare upload for ${name}${detail}`);
  }
  const { signed_url, storage_path } = (await urlRes.json()) as {
    signed_url: string;
    storage_path: string;
  };

  const putRes = await fetch(signed_url, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType },
    body: new Blob([new Uint8Array(bytes)], { type: mimeType }),
  });
  if (!putRes.ok) {
    throw new Error(`Failed to upload ${name} (HTTP ${putRes.status})`);
  }

  const finRes = await fetch('/api/v1/files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      finalize: true,
      name,
      mime_type: mimeType,
      size_bytes: bytes.byteLength,
      storage_path,
      page_id: pageId,
    }),
  });
  if (!finRes.ok) {
    let detail = '';
    try {
      const errData = (await finRes.json()) as { error?: string };
      if (errData?.error) detail = `: ${errData.error}`;
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(`Failed to finalize ${name}${detail}`);
  }
  const data = (await finRes.json()) as { file: FileRecord };
  return data.file;
}

function resolveBlocksForApi(
  blocks: ParsedBlockInput[],
  uploadedIds: Map<string, string>
) {
  return blocks.map((b) => {
    if (b.type === 'file' && typeof b.content._import_path === 'string') {
      return {
        type: 'file',
        content: { file_id: uploadedIds.get(b.content._import_path) ?? null },
      };
    }
    return { type: b.type, content: b.content };
  });
}

export function NotionImportModal({ open, onClose, onImported }: NotionImportModalProps) {
  const [plan, setPlan] = useState<NotionImportPlan | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setFileName(file.name);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const entries = extractNotionZipEntries(bytes);
      const parsed = buildNotionImportPlan(entries);
      setPlan(parsed);
    } catch (err) {
      setPlan(null);
      setError(err instanceof Error ? err.message : 'Failed to parse Notion .zip file');
    }
  };

  const handleImport = async () => {
    if (!plan) return;
    setImporting(true);
    setError(null);

    try {
      const uploadedIds = new Map<string, string>();
      const totalAtt = plan.attachments.size;
      let attIdx = 0;

      for (const [attPath, att] of plan.attachments.entries()) {
        attIdx++;
        setProgress(`Uploading attachments (${attIdx}/${totalAtt})...`);
        const record = await uploadAttachmentViaSignedUrl(
          att.name,
          att.mimeType,
          att.bytes,
          null
        );
        uploadedIds.set(attPath, record.id);
      }

      const folderIds = new Map<string, string>();
      const ensureFolder = async (folderPath: string | null): Promise<string | null> => {
        if (!folderPath) return null;
        const existing = folderIds.get(folderPath);
        if (existing) return existing;

        const parentDir = folderPath.includes('/')
          ? folderPath.slice(0, folderPath.lastIndexOf('/'))
          : null;
        const parentId = await ensureFolder(parentDir);
        const title = stripNotionId(folderPath.split('/').pop() ?? 'Folder');
        const res = await fetch('/api/v1/pages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, parent_id: parentId, icon: '📁' }),
        });
        if (!res.ok) throw new Error(`Failed to create folder "${title}"`);
        const data = (await res.json()) as { page: Page };
        folderIds.set(folderPath, data.page.id);
        return data.page.id;
      };

      let firstPageId: string | null = null;

      for (let i = 0; i < plan.pages.length; i++) {
        const p = plan.pages[i];
        setProgress(`Importing pages (${i + 1}/${plan.pages.length})...`);
        const parentId = await ensureFolder(p.parentPath);
        const res = await fetch('/api/v1/pages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: p.title, parent_id: parentId }),
        });
        if (!res.ok) throw new Error(`Failed to create page "${p.title}"`);
        const data = (await res.json()) as { page: Page };
        if (!firstPageId) firstPageId = data.page.id;

        const resolvedBlocks = resolveBlocksForApi(p.blocks, uploadedIds);
        if (resolvedBlocks.length > 0) {
          const blocksRes = await fetch(`/api/v1/pages/${data.page.id}/blocks`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ blocks: resolvedBlocks }),
          });
          if (!blocksRes.ok) {
            throw new Error(`Failed to import blocks for "${p.title}"`);
          }
        }
        folderIds.set(p.path.replace(/\.md$/i, ''), data.page.id);
      }

      for (let i = 0; i < plan.databases.length; i++) {
        const db = plan.databases[i];
        setProgress(`Importing database "${db.title}" (${db.items.length} items)...`);
        const parentId = await ensureFolder(db.parentPath);
        const dbRes = await fetch('/api/v1/pages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: db.title,
            parent_id: parentId,
            icon: '⊞',
            is_database: true,
            database_schema: db.schema,
          }),
        });
        if (!dbRes.ok) throw new Error(`Failed to create database "${db.title}"`);
        const dbData = (await dbRes.json()) as { page: Page };
        if (!firstPageId) firstPageId = dbData.page.id;

        for (const item of db.items) {
          const resolvedBlocks = resolveBlocksForApi(item.blocks, uploadedIds);
          const itemRes = await fetch(`/api/v1/databases/${dbData.page.id}/items`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: item.title,
              properties: item.properties,
              blocks: resolvedBlocks,
            }),
          });
          if (!itemRes.ok) {
            throw new Error(`Failed to import item "${item.title}" in "${db.title}"`);
          }
        }
      }

      setProgress(null);
      setPlan(null);
      setFileName('');
      await onImported(firstPageId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
      setProgress(null);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import from Notion"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="w-full max-w-lg rounded-xl border border-neutral-200 bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
          <div>
            <h2 className="text-base font-semibold text-neutral-900">Import from Notion (.zip)</h2>
            <p className="text-xs text-neutral-500">
              Export your Notion workspace as <strong>Markdown &amp; CSV</strong> and upload the .zip here.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            className="rounded px-2 py-1 text-sm text-neutral-500 hover:bg-neutral-100"
          >
            ×
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-neutral-200 bg-neutral-50 p-6 text-center hover:border-neutral-300 hover:bg-neutral-100/60">
            <span className="text-sm font-medium text-neutral-800">
              {fileName || 'Choose Notion export .zip'}
            </span>
            <span className="mt-1 text-xs text-neutral-500">
              Parsed locally in your browser — supports large exports with attachments
            </span>
            <input
              type="file"
              accept=".zip,application/zip"
              disabled={importing}
              onChange={(e) => void handleFileSelected(e.target.files?.[0] ?? null)}
              className="hidden"
            />
          </label>

          {plan && (
            <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-700">
              <p className="font-semibold text-neutral-900">Ready to import:</p>
              <ul className="mt-1.5 space-y-1">
                <li>
                  • <strong>{plan.databases.length}</strong> database(s) (
                  {plan.databases.reduce((sum, d) => sum + d.items.length, 0)} rows)
                </li>
                <li>
                  • <strong>{plan.pages.length}</strong> page(s)
                </li>
                <li>
                  • <strong>{plan.attachments.size}</strong> attachment(s)
                </li>
              </ul>
            </div>
          )}

          {progress && (
            <p className="text-xs font-medium text-neutral-600">{progress}</p>
          )}

          {error && (
            <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </p>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2 border-t border-neutral-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            className="rounded-lg border border-neutral-200 bg-white px-4 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleImport()}
            disabled={!plan || importing}
            className="rounded-lg bg-neutral-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
          >
            {importing ? 'Importing...' : 'Start Import'}
          </button>
        </div>
      </div>
    </div>
  );
}
