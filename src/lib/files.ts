import type { SupabaseClient } from '@supabase/supabase-js';
import { getServiceClient } from './supabase';
import {
  HttpError,
  isTextEditableFile,
  sanitizeFilename,
  type FileRecord,
} from './types';

export const FILES_BUCKET = 'workspace-files';

export interface FilesQueryError {
  message: string;
  code?: string;
}

export interface FilesQueryResult<T = unknown> {
  data: T;
  error: FilesQueryError | null;
}

export interface FilesFilterBuilder<T = unknown> extends PromiseLike<FilesQueryResult<T>> {
  select(columns?: string): FilesFilterBuilder<T>;
  eq(column: string, value: unknown): FilesFilterBuilder<T>;
  order(column: string, options?: { ascending?: boolean }): FilesFilterBuilder<T>;
  single(): PromiseLike<FilesQueryResult<T>>;
  maybeSingle(): PromiseLike<FilesQueryResult<T | null>>;
}

export interface FilesTableClient {
  select(columns?: string): FilesFilterBuilder;
  insert(
    values: Record<string, unknown> | Array<Record<string, unknown>>
  ): FilesFilterBuilder;
  update(values: Record<string, unknown>): FilesFilterBuilder;
  delete(): FilesFilterBuilder;
}

export interface FilesStorageError {
  message: string;
  statusCode?: string | number;
  status?: number;
}

export interface FilesBucketClient {
  upload(
    path: string,
    fileBody: Buffer | Uint8Array | ArrayBuffer | Blob | string,
    fileOptions?: { contentType?: string; upsert?: boolean }
  ): Promise<{ data: { path: string } | null; error: FilesStorageError | null }>;
  download(
    path: string
  ): Promise<{
    data: Blob | ArrayBuffer | Buffer | Uint8Array | null;
    error: FilesStorageError | null;
  }>;
  createSignedUploadUrl(path: string): Promise<{
    data: { signedUrl: string; token: string; path: string } | null;
    error: FilesStorageError | null;
  }>;
  remove(paths: string[]): Promise<{ data: unknown[] | null; error: FilesStorageError | null }>;
}

export interface FilesDb {
  from(table: string): FilesTableClient;
  storage: {
    from(bucket: string): FilesBucketClient;
  };
}

export type FilesClient = SupabaseClient | FilesDb;

const UUID_FOLDER_PATH_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[^/\x00-\x1f\x7f]+$/i;

function resolveDb(db?: FilesClient): FilesDb {
  const client = db ?? getServiceClient();
  return client as unknown as FilesDb;
}

function assertNoDbError(error: FilesQueryError | null, context: string): void {
  if (error) {
    throw new HttpError(500, `${context}: ${error.message}`, 'DB_ERROR');
  }
}

function isStorageNotFoundError(error: FilesStorageError | null | undefined): boolean {
  if (!error) {
    return false;
  }
  if (error.status === 404 || error.statusCode === 404 || error.statusCode === '404') {
    return true;
  }
  return /not\s*found/i.test(error.message);
}

function normalizeMimeType(mimeType?: string, fallback = 'application/octet-stream'): string {
  const trimmed = typeof mimeType === 'string' ? mimeType.trim() : '';
  return trimmed || fallback;
}

function assertSafeStoragePath(storagePath: unknown): string {
  if (typeof storagePath !== 'string' || storagePath.length === 0) {
    throw new HttpError(400, 'storage_path must be a non-empty string', 'VALIDATION_ERROR');
  }
  if (
    storagePath.startsWith('/') ||
    storagePath.includes('\\') ||
    !UUID_FOLDER_PATH_REGEX.test(storagePath)
  ) {
    throw new HttpError(
      400,
      'storage_path must be a safe single-folder UUID path',
      'VALIDATION_ERROR'
    );
  }
  const [, fileSegment] = storagePath.split('/');
  if (!fileSegment || fileSegment === '.' || fileSegment === '..') {
    throw new HttpError(
      400,
      'storage_path must be a safe single-folder UUID path',
      'VALIDATION_ERROR'
    );
  }
  return storagePath;
}

function assertValidSizeBytes(sizeBytes: unknown): number {
  if (typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) || sizeBytes < 0) {
    throw new HttpError(
      400,
      'size_bytes must be a non-negative finite number',
      'VALIDATION_ERROR'
    );
  }
  return sizeBytes;
}

async function uploadToStorage(
  client: FilesDb,
  storagePath: string,
  buffer: Buffer,
  contentType: string,
  upsert: boolean
): Promise<void> {
  const { error } = await client.storage
    .from(FILES_BUCKET)
    .upload(storagePath, buffer, { contentType, upsert });

  if (error) {
    throw new HttpError(
      500,
      `Failed to upload file to storage: ${error.message}`,
      'STORAGE_ERROR'
    );
  }
}

async function toBuffer(data: Blob | ArrayBuffer | Buffer | Uint8Array): Promise<Buffer> {
  if (Buffer.isBuffer(data)) {
    return data;
  }
  if (data instanceof ArrayBuffer) {
    return Buffer.from(data);
  }
  if (ArrayBuffer.isView(data)) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof data.arrayBuffer === 'function') {
    return Buffer.from(await data.arrayBuffer());
  }
  throw new HttpError(500, 'Unsupported storage download payload', 'STORAGE_ERROR');
}

/**
 * Lists file metadata rows, optionally filtered by page_id.
 */
export async function listFiles(
  opts: { page_id?: string } = {},
  db?: FilesClient
): Promise<FileRecord[]> {
  const client = resolveDb(db);
  let query = client.from('files').select('*');

  if (opts.page_id !== undefined) {
    query = query.eq('page_id', opts.page_id);
  }

  const { data, error } = await query.order('created_at', { ascending: false });
  assertNoDbError(error, 'Failed to list files');
  const files = (data ?? []) as FileRecord[];
  return excludeFilesOfTrashedPages(client, files);
}

/**
 * Drops files that belong to a page in Trash. Best-effort: when the pages table cannot be
 * queried the list is returned unchanged.
 */
async function excludeFilesOfTrashedPages(
  client: FilesDb,
  files: FileRecord[]
): Promise<FileRecord[]> {
  const pageIds = Array.from(
    new Set(files.map((f) => f.page_id).filter((id): id is string => typeof id === 'string'))
  );
  if (pageIds.length === 0) return files;
  try {
    const { data, error } = await client
      .from('pages')
      .select('id')
      .eq('archived', true);
    if (error || !Array.isArray(data)) return files;
    const trashed = new Set((data as Array<{ id: string }>).map((p) => p.id));
    return trashed.size === 0 ? files : files.filter((f) => !f.page_id || !trashed.has(f.page_id));
  } catch {
    return files;
  }
}

/**
 * Fetches metadata for a single file, throwing 404 when absent.
 */
export async function getFileMeta(fileId: string, db?: FilesClient): Promise<FileRecord> {
  const client = resolveDb(db);
  const { data, error } = await client
    .from('files')
    .select('*')
    .eq('id', fileId)
    .maybeSingle();

  assertNoDbError(error, 'Failed to fetch file metadata');
  if (!data) {
    throw new HttpError(404, 'File not found', 'NOT_FOUND');
  }
  return data as FileRecord;
}

/**
 * Generates a sanitized UUID-folder storage path and Supabase signed upload URL.
 */
export async function createSignedUploadUrl(
  input: { name: string; mime_type?: string; page_id?: string | null },
  db?: FilesClient
): Promise<{ storage_path: string; signed_url: string; token: string; safe_name: string }> {
  const client = resolveDb(db);
  const safeName = sanitizeFilename(input.name);
  const storagePath = `${crypto.randomUUID()}/${safeName}`;

  const { data, error } = await client.storage
    .from(FILES_BUCKET)
    .createSignedUploadUrl(storagePath);

  if (error || !data) {
    throw new HttpError(
      500,
      `Failed to create signed upload URL: ${error?.message ?? 'Unknown error'}`,
      'STORAGE_ERROR'
    );
  }

  return {
    storage_path: storagePath,
    signed_url: data.signedUrl,
    token: data.token,
    safe_name: safeName,
  };
}

/**
 * Validates a completed signed-URL upload and records its metadata in Postgres.
 */
export async function finalizeUploadedFile(
  input: {
    storage_path: string;
    name: string;
    mime_type?: string;
    size_bytes: number;
    page_id?: string | null;
    block_id?: string | null;
    actor: string;
  },
  db?: FilesClient
): Promise<FileRecord> {
  const storagePath = assertSafeStoragePath(input.storage_path);
  const sizeBytes = assertValidSizeBytes(input.size_bytes);
  const safeName = sanitizeFilename(input.name);
  const mimeType = normalizeMimeType(input.mime_type);

  const client = resolveDb(db);
  const { data, error } = await client
    .from('files')
    .insert({
      page_id: input.page_id ?? null,
      block_id: input.block_id ?? null,
      name: safeName,
      mime_type: mimeType,
      size_bytes: sizeBytes,
      storage_path: storagePath,
      created_by: input.actor,
    })
    .select('*')
    .single();

  assertNoDbError(error, 'Failed to finalize uploaded file');
  return data as FileRecord;
}

/**
 * Uploads a buffer directly to Storage and inserts its metadata row, rolling back on DB error.
 */
export async function uploadFileBuffer(
  input: {
    name: string;
    mime_type?: string;
    buffer: Buffer;
    page_id?: string | null;
    block_id?: string | null;
    actor: string;
  },
  db?: FilesClient
): Promise<FileRecord> {
  if (!Buffer.isBuffer(input.buffer)) {
    throw new HttpError(400, 'buffer must be a Buffer', 'VALIDATION_ERROR');
  }

  const client = resolveDb(db);
  const safeName = sanitizeFilename(input.name);
  const storagePath = `${crypto.randomUUID()}/${safeName}`;
  const mimeType = normalizeMimeType(input.mime_type);

  await uploadToStorage(client, storagePath, input.buffer, mimeType, false);

  const { data, error } = await client
    .from('files')
    .insert({
      page_id: input.page_id ?? null,
      block_id: input.block_id ?? null,
      name: safeName,
      mime_type: mimeType,
      size_bytes: input.buffer.byteLength,
      storage_path: storagePath,
      created_by: input.actor,
    })
    .select('*')
    .single();

  if (error) {
    try {
      await client.storage.from(FILES_BUCKET).remove([storagePath]);
    } catch {
      // Best-effort cleanup so failed metadata inserts do not orphan Storage objects.
    }
    throw new HttpError(500, `Failed to save file metadata: ${error.message}`, 'DB_ERROR');
  }

  return data as FileRecord;
}

/**
 * Downloads file bytes from Storage alongside its metadata record.
 */
export async function downloadFileBuffer(
  fileId: string,
  db?: FilesClient
): Promise<{ meta: FileRecord; buffer: Buffer }> {
  const client = resolveDb(db);
  const meta = await getFileMeta(fileId, client);

  const { data, error } = await client.storage.from(FILES_BUCKET).download(meta.storage_path);
  if (error || !data) {
    if (isStorageNotFoundError(error)) {
      throw new HttpError(404, 'File content not found in storage', 'NOT_FOUND');
    }
    throw new HttpError(
      500,
      `Failed to download file from storage: ${error?.message ?? 'Unknown error'}`,
      'STORAGE_ERROR'
    );
  }

  const buffer = await toBuffer(data);
  return { meta, buffer };
}

/**
 * Edits file metadata and/or replaces file content via UTF-8 text or binary Buffer.
 */
export async function editFile(
  fileId: string,
  patch: { name?: string; text_content?: string; buffer?: Buffer; mime_type?: string },
  db?: FilesClient
): Promise<FileRecord> {
  const client = resolveDb(db);
  const existing = await getFileMeta(fileId, client);

  if (patch.text_content !== undefined && patch.buffer !== undefined) {
    throw new HttpError(
      400,
      'Cannot specify both text_content and buffer in the same edit',
      'VALIDATION_ERROR'
    );
  }

  const updates: Record<string, unknown> = {};
  if (patch.name !== undefined) {
    updates.name = sanitizeFilename(patch.name);
  }

  if (patch.text_content !== undefined) {
    if (typeof patch.text_content !== 'string') {
      throw new HttpError(400, 'text_content must be a string', 'VALIDATION_ERROR');
    }
    // Check the existing file identity so a simultaneous rename cannot bypass the binary guard.
    if (!isTextEditableFile(existing.name, existing.mime_type)) {
      throw new HttpError(
        400,
        'File is not text-editable; use binary replace instead',
        'NOT_TEXT_EDITABLE'
      );
    }

    const contentBuffer = Buffer.from(patch.text_content, 'utf8');
    const contentType = normalizeMimeType(patch.mime_type, existing.mime_type);
    await uploadToStorage(client, existing.storage_path, contentBuffer, contentType, true);

    updates.size_bytes = contentBuffer.byteLength;
    if (patch.mime_type !== undefined) {
      updates.mime_type = contentType;
    }
  } else if (patch.buffer !== undefined) {
    if (!Buffer.isBuffer(patch.buffer)) {
      throw new HttpError(400, 'buffer must be a Buffer', 'VALIDATION_ERROR');
    }
    const contentType = normalizeMimeType(patch.mime_type, existing.mime_type);
    await uploadToStorage(client, existing.storage_path, patch.buffer, contentType, true);

    updates.size_bytes = patch.buffer.byteLength;
    if (patch.mime_type !== undefined) {
      updates.mime_type = contentType;
    }
  } else if (patch.mime_type !== undefined) {
    updates.mime_type = normalizeMimeType(patch.mime_type, existing.mime_type);
  }

  if (Object.keys(updates).length === 0) {
    return existing;
  }

  const { data, error } = await client
    .from('files')
    .update(updates)
    .eq('id', fileId)
    .select('*')
    .single();

  assertNoDbError(error, 'Failed to update file metadata');
  return data as FileRecord;
}

/**
 * Removes a file from Storage (ignoring already-absent objects) and deletes its DB row.
 */
export async function deleteFile(fileId: string, db?: FilesClient): Promise<void> {
  const client = resolveDb(db);
  const meta = await getFileMeta(fileId, client);

  const { error: storageError } = await client.storage
    .from(FILES_BUCKET)
    .remove([meta.storage_path]);

  if (storageError && !isStorageNotFoundError(storageError)) {
    throw new HttpError(
      500,
      `Failed to delete file from storage: ${storageError.message}`,
      'STORAGE_ERROR'
    );
  }

  const { error: dbError } = await client.from('files').delete().eq('id', fileId);
  assertNoDbError(dbError, 'Failed to delete file metadata');
}
