'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  buildCsvImportPlan,
  buildNotionImportPlan,
  extractNotionZipEntries,
  normalizeNotionPathKey,
  stripNotionId,
  type NotionImportPlan,
  type ParsedBlockInput,
} from '@/lib/notion-import';
import type { FileRecord, Page } from '@/lib/types';

interface SavedImportArchive {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  status: string;
  created_at: string;
}

function formatArchiveBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${bytes || 0} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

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
  uploadedIds: Map<string, string>,
  importedPageIds: Map<string, string>
) {
  return blocks.map((b) => {
    if (b.type === 'file' && typeof b.content._import_path === 'string') {
      return {
        type: 'file',
        content: { file_id: uploadedIds.get(b.content._import_path) ?? null },
      };
    }
    if (b.type === 'child_page' && typeof b.content._import_page_path === 'string') {
      const childPageId = importedPageIds.get(b.content._import_page_path);
      if (childPageId) {
        return { type: 'child_page', content: { child_page_id: childPageId } };
      }
      const label = typeof b.content._label === 'string' ? b.content._label : 'Linked page';
      return { type: 'paragraph', content: { text: label } };
    }
    return { type: b.type, content: b.content };
  });
}

export function NotionImportModal({ open, onClose, onImported }: NotionImportModalProps) {
  const [plan, setPlan] = useState<NotionImportPlan | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [activeArchiveId, setActiveArchiveId] = useState<string | null>(null);
  const [archives, setArchives] = useState<SavedImportArchive[]>([]);
  const [loadingArchives, setLoadingArchives] = useState(false);
  const [fileName, setFileName] = useState<string>('');
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadArchives = useCallback(async () => {
    setLoadingArchives(true);
    try {
      const res = await fetch('/api/v1/import/archives');
      if (res.ok) {
        const data = (await res.json()) as { archives?: SavedImportArchive[] };
        setArchives(data.archives ?? []);
      }
    } catch {
      // Best-effort archive list load.
    } finally {
      setLoadingArchives(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void loadArchives();
    }
  }, [open, loadArchives]);

  if (!open) return null;

  const parseRawFileBytes = (name: string, bytes: Uint8Array): NotionImportPlan => {
    if (name.toLowerCase().endsWith('.csv')) {
      const text = new TextDecoder().decode(bytes);
      const parsed = buildCsvImportPlan(name, text);
      if (parsed.databases[0]?.items.length === 0 && parsed.databases[0]?.schema.properties.length === 0) {
        throw new Error('CSV file appears empty or has no readable columns.');
      }
      return parsed;
    }
    const entries = extractNotionZipEntries(bytes);
    return buildNotionImportPlan(entries);
  };

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setFileName(file.name);
    setSelectedFile(file);
    setActiveArchiveId(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      setPlan(parseRawFileBytes(file.name, bytes));
    } catch (err) {
      setPlan(null);
      setError(err instanceof Error ? err.message : 'Failed to parse .zip or .csv file');
    }
  };

  const handleLoadSavedArchive = async (archive: SavedImportArchive) => {
    setError(null);
    setProgress(`Loading saved file "${archive.file_name}"...`);
    try {
      const res = await fetch(`/api/v1/import/archives/${archive.id}/download`);
      if (!res.ok) {
        throw new Error(`Failed to download saved archive (${res.status})`);
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      const parsed = parseRawFileBytes(archive.file_name, bytes);
      setFileName(archive.file_name);
      setSelectedFile(null);
      setActiveArchiveId(archive.id);
      setPlan(parsed);
      setProgress(null);
    } catch (err) {
      setProgress(null);
      setError(err instanceof Error ? err.message : 'Failed to load saved archive');
    }
  };

  const handleDeleteArchive = async (archiveId: string) => {
    await fetch(`/api/v1/import/archives/${archiveId}`, { method: 'DELETE' }).catch(() => undefined);
    setArchives((prev) => prev.filter((a) => a.id !== archiveId));
    if (activeArchiveId === archiveId) {
      setActiveArchiveId(null);
    }
  };

  const saveRawArchiveFirst = async (file: File): Promise<string> => {
    const urlRes = await fetch('/api/v1/import/archives', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'upload-url', file_name: file.name }),
    });
    if (!urlRes.ok) {
      throw new Error('Failed to reserve archive upload URL');
    }
    const { storage_path, signed_url } = (await urlRes.json()) as {
      storage_path: string;
      signed_url: string;
    };
    const mimeType =
      file.type || (file.name.toLowerCase().endsWith('.csv') ? 'text/csv' : 'application/zip');
    const putRes = await fetch(signed_url, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: file,
    });
    if (!putRes.ok) {
      throw new Error(`Failed to store archive file (HTTP ${putRes.status})`);
    }
    const finRes = await fetch('/api/v1/import/archives', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        finalize: true,
        file_name: file.name,
        mime_type: mimeType,
        size_bytes: file.size,
        storage_path,
      }),
    });
    if (!finRes.ok) {
      throw new Error('Failed to save archive metadata');
    }
    const data = (await finRes.json()) as { archive: SavedImportArchive };
    setArchives((prev) => [data.archive, ...prev]);
    setActiveArchiveId(data.archive.id);
    return data.archive.id;
  };

  const handleImport = async () => {
    if (!plan) return;
    setImporting(true);
    setError(null);
    let archiveId = activeArchiveId;

    try {
      if (!archiveId && selectedFile) {
        setProgress(`Storing "${selectedFile.name}" first...`);
        archiveId = await saveRawArchiveFirst(selectedFile);
      }

      // Reuse already-stored attachments with identical name and byte size.
      const existingBySignature = new Map<string, FileRecord>();
      try {
        const listRes = await fetch('/api/v1/files');
        if (listRes.ok) {
          const listData = (await listRes.json()) as { files?: FileRecord[] };
          for (const f of listData.files ?? []) {
            existingBySignature.set(`${f.name}::${f.size_bytes}`, f);
          }
        }
      } catch {
        // Fallback to fresh upload if listing files fails.
      }

      const uploadedIds = new Map<string, string>();
      const totalAtt = plan.attachments.size;
      let attIdx = 0;

      for (const [attPath, att] of plan.attachments.entries()) {
        attIdx++;
        const sig = `${att.name}::${att.bytes.byteLength}`;
        const existingFile = existingBySignature.get(sig);
        if (existingFile) {
          uploadedIds.set(attPath, existingFile.id);
          continue;
        }
        setProgress(`Uploading attachments (${attIdx}/${totalAtt})...`);
        const record = await uploadAttachmentViaSignedUrl(
          att.name,
          att.mimeType,
          att.bytes,
          null
        );
        existingBySignature.set(sig, record);
        uploadedIds.set(attPath, record.id);
      }

      const folderIds = new Map<string, string>();
      const ensureFolder = async (folderPath: string | null): Promise<string | null> => {
        if (!folderPath) return null;
        const normKey = normalizeNotionPathKey(folderPath);
        const existing = folderIds.get(normKey) ?? folderIds.get(folderPath);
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
        if (normKey) folderIds.set(normKey, data.page.id);
        return data.page.id;
      };

      let firstPageId: string | null = null;
      const importedPageIds = new Map<string, string>();
      const pendingPageBlocks: Array<{ pageId: string; title: string; blocks: ParsedBlockInput[] }> = [];
      const pendingDbItems: Array<{
        dbId: string;
        dbTitle: string;
        items: typeof plan.databases[number]['items'];
      }> = [];

      // Process pages and databases together sorted by path depth ascending so parent pages and DB items exist before child folders.
      type ImportEntry =
        | { kind: 'page'; depth: number; path: string; page: (typeof plan.pages)[number] }
        | { kind: 'db'; depth: number; path: string; db: (typeof plan.databases)[number] };
      const entries: ImportEntry[] = [
        ...plan.pages.map((page) => ({
          kind: 'page' as const,
          depth: page.path.split('/').length,
          path: page.path,
          page,
        })),
        ...plan.databases.map((db) => ({
          kind: 'db' as const,
          depth: db.id.split('/').length,
          path: db.id,
          db,
        })),
      ].sort((a, b) => (a.depth !== b.depth ? a.depth - b.depth : a.path.localeCompare(b.path)));

      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (entry.kind === 'page') {
          const p = entry.page;
          setProgress(`Creating workspace (${i + 1}/${entries.length})...`);
          const parentId = await ensureFolder(p.parentPath);
          const res = await fetch('/api/v1/pages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: p.title, parent_id: parentId }),
          });
          if (!res.ok) throw new Error(`Failed to create page "${p.title}"`);
          const data = (await res.json()) as { page: Page };
          if (!firstPageId) firstPageId = data.page.id;
          importedPageIds.set(p.id, data.page.id);
          pendingPageBlocks.push({ pageId: data.page.id, title: p.title, blocks: p.blocks });

          folderIds.set(p.path.replace(/\.md$/i, ''), data.page.id);
          const normKey = normalizeNotionPathKey(p.path);
          if (normKey) folderIds.set(normKey, data.page.id);
        } else {
          const db = entry.db;
          setProgress(`Creating database "${db.title}"...`);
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
          if (!dbRes.ok) {
            let detail = '';
            try {
              const errData = (await dbRes.json()) as { error?: string };
              if (errData?.error) detail = `: ${errData.error}`;
            } catch {
              // ignore non-JSON body
            }
            throw new Error(`Failed to create database "${db.title}"${detail}`);
          }
          const dbData = (await dbRes.json()) as { page: Page };
          if (!firstPageId) firstPageId = dbData.page.id;
          importedPageIds.set(db.id, dbData.page.id);
          const dbNormKey = normalizeNotionPathKey(db.id);
          if (dbNormKey) folderIds.set(dbNormKey, dbData.page.id);

          // Create DB items immediately without blocks first so item pages are registered in folderIds for nested child DBs/pages.
          const createdItems: typeof db.items = [];
          for (let r = 0; r < db.items.length; r++) {
            const item = db.items[r];
            setProgress(`Creating "${db.title}" rows (${r + 1}/${db.items.length})...`);
            const itemRes = await fetch(`/api/v1/databases/${dbData.page.id}/items`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                title: item.title,
                properties: item.properties,
                blocks: [],
              }),
            });
            if (!itemRes.ok) {
              throw new Error(`Failed to import item "${item.title}" in "${db.title}"`);
            }
            const itemData = (await itemRes.json()) as { page: Page };
            if (item.sourcePath) {
              importedPageIds.set(item.sourcePath, itemData.page.id);
              const itemNormKey = normalizeNotionPathKey(item.sourcePath);
              if (itemNormKey) folderIds.set(itemNormKey, itemData.page.id);
            }
            createdItems.push(item);
            if (item.blocks.length > 0) {
              pendingPageBlocks.push({
                pageId: itemData.page.id,
                title: item.title,
                blocks: item.blocks,
              });
            }
          }
          void createdItems;
          void pendingDbItems;

          await fetch(`/api/v1/databases/${dbData.page.id}/views`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'Table', view_type: 'table' }),
          }).catch(() => undefined);
          const statusProp = db.schema.properties.find((pr) => pr.type === 'status');
          if (statusProp) {
            await fetch(`/api/v1/databases/${dbData.page.id}/views`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                name: 'Board',
                view_type: 'board',
                config: { group_by: statusProp.id },
              }),
            }).catch(() => undefined);
          }
        }
      }

      for (let i = 0; i < pendingPageBlocks.length; i++) {
        const pb = pendingPageBlocks[i];
        const resolvedBlocks = resolveBlocksForApi(pb.blocks, uploadedIds, importedPageIds);
        if (resolvedBlocks.length > 0) {
          setProgress(`Importing content (${i + 1}/${pendingPageBlocks.length})...`);
          const blocksRes = await fetch(`/api/v1/pages/${pb.pageId}/blocks`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ blocks: resolvedBlocks }),
          });
          if (!blocksRes.ok) {
            throw new Error(`Failed to import blocks for "${pb.title}"`);
          }
        }
      }

      if (archiveId) {
        await fetch(`/api/v1/import/archives/${archiveId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: 'imported',
            summary: {
              databases: plan.databases.length,
              pages: plan.pages.length,
              attachments: plan.attachments.size,
            },
          }),
        }).catch(() => undefined);
      }

      setProgress(null);
      setPlan(null);
      setSelectedFile(null);
      setActiveArchiveId(null);
      setFileName('');
      await onImported(firstPageId);
      onClose();
    } catch (err) {
      if (archiveId) {
        await fetch(`/api/v1/import/archives/${archiveId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: 'failed',
            summary: { error: err instanceof Error ? err.message : 'Import failed' },
          }),
        }).catch(() => undefined);
      }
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
      className="anim-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="anim-modal-in n-surface n-border w-full max-w-lg rounded-xl border p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
          <div>
            <h2 className="text-base font-semibold text-neutral-900">Import Notion (.zip) or CSV (.csv)</h2>
            <p className="text-xs text-neutral-500">
              Upload a Notion <strong>Markdown &amp; CSV</strong> .zip export or a standalone <strong>.csv</strong> file to create a database.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            className="btn-press n-muted n-hover rounded px-2 py-1 text-sm"
          >
            ×
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-neutral-200 bg-neutral-50 p-6 text-center hover:border-neutral-300 hover:bg-neutral-100/60">
            <span className="text-sm font-medium text-neutral-800">
              {fileName || 'Choose Notion .zip or .csv file'}
            </span>
            <span className="mt-1 text-xs text-neutral-500">
              Parsed locally in your browser — supports large Notion exports &amp; standalone CSV tables
            </span>
            <input
              type="file"
              accept=".zip,.csv,application/zip,text/csv"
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

          {archives.length > 0 && (
            <div className="rounded-lg border border-neutral-200 p-3 text-xs">
              <p className="mb-2 font-semibold text-neutral-800">
                Saved Import Files ({archives.length}) — reload anytime without re-uploading
              </p>
              <div className="max-h-36 space-y-1.5 overflow-y-auto">
                {archives.map((arch) => (
                  <div
                    key={arch.id}
                    className={`flex items-center justify-between gap-2 rounded border px-2.5 py-1.5 ${
                      activeArchiveId === arch.id
                        ? 'border-[#2383E2] bg-[#2383E2]/5'
                        : 'border-neutral-100 bg-neutral-50/70'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-neutral-800">{arch.file_name}</p>
                      <p className="text-[10.5px] text-neutral-500">
                        {formatArchiveBytes(arch.size_bytes)} · {arch.status}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={importing}
                        onClick={() => void handleLoadSavedArchive(arch)}
                        className="btn-press rounded border border-neutral-200 bg-white px-2 py-0.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-50"
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        disabled={importing}
                        onClick={() => void handleDeleteArchive(arch.id)}
                        className="btn-press rounded border border-red-200 px-1.5 py-0.5 text-[11px] text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {loadingArchives && archives.length === 0 && (
            <p className="text-[11px] text-neutral-400">Checking saved import archives...</p>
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
            className="btn-press n-border n-hover rounded-lg border px-4 py-1.5 text-xs font-medium disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleImport()}
            disabled={!plan || importing}
            className="btn-press rounded-lg bg-[#2383E2] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#1B6EC2] disabled:opacity-50"
          >
            {importing ? 'Importing...' : 'Start Import'}
          </button>
        </div>
      </div>
    </div>
  );
}
