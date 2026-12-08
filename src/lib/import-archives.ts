import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { FILES_BUCKET } from './files';
import { getServiceClient } from './supabase';
import { HttpError, sanitizeFilename } from './types';

export interface ImportArchiveRecord {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  storage_path: string;
  status: string;
  summary: Record<string, unknown>;
  created_by: string | null;
  created_at: string;
  last_processed_at: string | null;
}

const ARCHIVE_PATH_RE =
  /^imports\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[^/\x00-\x1f\x7f]+$/i;

export async function createImportArchiveUploadUrl(
  fileName: string,
  db?: SupabaseClient
): Promise<{ storage_path: string; signed_url: string; token: string }> {
  const client = db ?? getServiceClient();
  const safeName = sanitizeFilename(fileName || 'notion-export.zip');
  const storagePath = `imports/${crypto.randomUUID()}/${safeName}`;

  const { data, error } = await client.storage
    .from(FILES_BUCKET)
    .createSignedUploadUrl(storagePath);

  if (error || !data) {
    throw new HttpError(
      500,
      `Failed to create archive upload URL: ${error?.message ?? 'Unknown error'}`,
      'STORAGE_ERROR'
    );
  }

  return {
    storage_path: data.path,
    signed_url: data.signedUrl,
    token: data.token,
  };
}

export async function uploadImportArchiveBuffer(
  input: {
    file_name: string;
    mime_type?: string;
    buffer: Buffer;
    status?: string;
    summary?: Record<string, unknown>;
    actor: string;
  },
  db?: SupabaseClient
): Promise<ImportArchiveRecord> {
  const client = db ?? getServiceClient();
  const safeName = sanitizeFilename(input.file_name || 'notion-export.zip');
  const storagePath = `imports/${crypto.randomUUID()}/${safeName}`;
  const mimeType = (input.mime_type ?? '').trim() || 'application/zip';

  const { error: uploadErr } = await client.storage
    .from(FILES_BUCKET)
    .upload(storagePath, input.buffer, { contentType: mimeType, upsert: false });

  if (uploadErr) {
    throw new HttpError(500, `Failed to upload archive: ${uploadErr.message}`, 'STORAGE_ERROR');
  }

  const { data, error } = await client
    .from('import_archives')
    .insert({
      file_name: safeName,
      mime_type: mimeType,
      size_bytes: input.buffer.byteLength,
      storage_path: storagePath,
      status: input.status ?? 'stored',
      summary: input.summary ?? {},
      created_by: input.actor,
    })
    .select('*')
    .single();

  if (error || !data) {
    await client.storage.from(FILES_BUCKET).remove([storagePath]).catch(() => undefined);
    throw new HttpError(500, `Failed to save archive metadata: ${error?.message ?? 'DB error'}`, 'DB_ERROR');
  }

  return data as ImportArchiveRecord;
}

export async function finalizeImportArchive(
  input: {
    file_name: string;
    mime_type?: string;
    size_bytes: number;
    storage_path: string;
    actor: string;
  },
  db?: SupabaseClient
): Promise<ImportArchiveRecord> {
  const client = db ?? getServiceClient();
  const storagePath = (input.storage_path ?? '').trim();
  if (!ARCHIVE_PATH_RE.test(storagePath) || storagePath.includes('..')) {
    throw new HttpError(400, 'Invalid archive storage_path', 'VALIDATION_ERROR');
  }

  const { data, error } = await client
    .from('import_archives')
    .insert({
      file_name: sanitizeFilename(input.file_name || 'notion-export.zip'),
      mime_type: (input.mime_type ?? '').trim() || 'application/zip',
      size_bytes: Math.max(0, Math.floor(Number(input.size_bytes) || 0)),
      storage_path: storagePath,
      status: 'stored',
      summary: {},
      created_by: input.actor,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new HttpError(500, `Failed to save archive record: ${error?.message ?? 'DB error'}`, 'DB_ERROR');
  }

  return data as ImportArchiveRecord;
}

export async function listImportArchives(db?: SupabaseClient): Promise<ImportArchiveRecord[]> {
  const client = db ?? getServiceClient();
  const { data, error } = await client
    .from('import_archives')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(25);

  if (error) {
    throw new HttpError(500, `Failed to list import archives: ${error.message}`, 'DB_ERROR');
  }
  return (data ?? []) as ImportArchiveRecord[];
}

export async function getImportArchive(
  id: string,
  db?: SupabaseClient
): Promise<ImportArchiveRecord> {
  const client = db ?? getServiceClient();
  const { data, error } = await client
    .from('import_archives')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error) {
    throw new HttpError(500, `Failed to load archive: ${error.message}`, 'DB_ERROR');
  }
  if (!data) {
    throw new HttpError(404, 'Import archive not found', 'NOT_FOUND');
  }
  return data as ImportArchiveRecord;
}

export async function updateImportArchiveStatus(
  id: string,
  patch: { status?: string; summary?: Record<string, unknown> },
  db?: SupabaseClient
): Promise<ImportArchiveRecord> {
  const client = db ?? getServiceClient();
  const updates: Record<string, unknown> = {
    last_processed_at: new Date().toISOString(),
  };
  if (patch.status !== undefined) updates.status = patch.status;
  if (patch.summary !== undefined) updates.summary = patch.summary;

  const { data, error } = await client
    .from('import_archives')
    .update(updates)
    .eq('id', id)
    .select('*')
    .single();

  if (error || !data) {
    throw new HttpError(500, `Failed to update archive: ${error?.message ?? 'DB error'}`, 'DB_ERROR');
  }
  return data as ImportArchiveRecord;
}

export async function downloadImportArchiveBuffer(
  id: string,
  db?: SupabaseClient
): Promise<{ archive: ImportArchiveRecord; buffer: Buffer }> {
  const client = db ?? getServiceClient();
  const archive = await getImportArchive(id, client);

  const { data, error } = await client.storage.from(FILES_BUCKET).download(archive.storage_path);
  if (error || !data) {
    throw new HttpError(404, 'Archive bytes not found in storage', 'NOT_FOUND');
  }

  const ab = await data.arrayBuffer();
  return { archive, buffer: Buffer.from(ab) };
}

export async function deleteImportArchive(id: string, db?: SupabaseClient): Promise<void> {
  const client = db ?? getServiceClient();
  const archive = await getImportArchive(id, client);
  await client.storage.from(FILES_BUCKET).remove([archive.storage_path]).catch(() => undefined);

  const { error } = await client.from('import_archives').delete().eq('id', id);
  if (error) {
    throw new HttpError(500, `Failed to delete archive: ${error.message}`, 'DB_ERROR');
  }
}
