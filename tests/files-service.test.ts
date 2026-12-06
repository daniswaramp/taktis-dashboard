import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  FILES_BUCKET,
  createSignedUploadUrl,
  deleteFile,
  downloadFileBuffer,
  editFile,
  finalizeUploadedFile,
  getFileMeta,
  listFiles,
  uploadFileBuffer,
  type FilesDb,
} from '../src/lib/files';
import { HttpError, type FileRecord } from '../src/lib/types';

interface FakeStorageObject {
  buffer: Buffer;
  contentType: string;
}

interface FakeFilesState {
  files: FileRecord[];
  storage: Map<string, FakeStorageObject>;
  removedPaths: string[];
  failNextInsert?: string;
  failNextRemove?: { message: string; statusCode?: number };
  returnBlobOnDownload?: boolean;
}

function createFakeFilesDb(seed: Partial<FakeFilesState> = {}): {
  db: FilesDb;
  state: FakeFilesState;
} {
  const state: FakeFilesState = {
    files: (seed.files ?? []).map((f) => structuredClone(f)),
    storage: new Map(
      Array.from(seed.storage?.entries() ?? []).map(([k, v]) => [
        k,
        { buffer: Buffer.from(v.buffer), contentType: v.contentType },
      ])
    ),
    removedPaths: [],
  };

  function makeTableBuilder() {
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let payload: unknown = null;
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    const orders: Array<{ column: string; ascending: boolean }> = [];

    const execute = async (mode: 'many' | 'single' | 'maybeSingle') => {
      const table = state.files as unknown as Array<Record<string, unknown>>;
      const now = new Date().toISOString();
      let resultRows: Array<Record<string, unknown>> = [];

      if (op === 'insert') {
        if (state.failNextInsert) {
          const msg = state.failNextInsert;
          state.failNextInsert = undefined;
          return { data: null, error: { message: msg } };
        }
        const items = (Array.isArray(payload) ? payload : [payload]) as Array<
          Record<string, unknown>
        >;
        resultRows = items.map((item) => {
          const row: Record<string, unknown> = {
            id: crypto.randomUUID(),
            page_id: null,
            block_id: null,
            mime_type: 'application/octet-stream',
            size_bytes: 0,
            created_by: null,
            created_at: now,
            updated_at: now,
            ...structuredClone(item),
          };
          table.push(row);
          return structuredClone(row);
        });
      } else if (op === 'update') {
        const patch = structuredClone(payload) as Record<string, unknown>;
        for (let i = 0; i < table.length; i++) {
          if (filters.every((fn) => fn(table[i]))) {
            table[i] = { ...table[i], ...patch, updated_at: now };
            resultRows.push(structuredClone(table[i]));
          }
        }
      } else if (op === 'delete') {
        const kept: Array<Record<string, unknown>> = [];
        for (const row of table) {
          if (filters.every((fn) => fn(row))) {
            resultRows.push(structuredClone(row));
          } else {
            kept.push(row);
          }
        }
        table.length = 0;
        table.push(...kept);
      } else {
        resultRows = table
          .filter((row) => filters.every((fn) => fn(row)))
          .map((row) => structuredClone(row));
      }

      if (orders.length > 0) {
        resultRows.sort((a, b) => {
          for (const { column, ascending } of orders) {
            const av = a[column] as string | number | null;
            const bv = b[column] as string | number | null;
            if (av === bv) continue;
            if (av === null || av === undefined) return ascending ? 1 : -1;
            if (bv === null || bv === undefined) return ascending ? -1 : 1;
            const cmp = av < bv ? -1 : 1;
            return ascending ? cmp : -cmp;
          }
          return 0;
        });
      }

      if (mode === 'single') {
        if (resultRows.length !== 1) {
          return { data: null, error: { message: `Expected 1 row, got ${resultRows.length}` } };
        }
        return { data: resultRows[0], error: null };
      }
      if (mode === 'maybeSingle') {
        if (resultRows.length > 1) {
          return { data: null, error: { message: `Expected <=1 row, got ${resultRows.length}` } };
        }
        return { data: resultRows[0] ?? null, error: null };
      }
      return { data: resultRows, error: null };
    };

    const builder: any = {
      select() {
        return builder;
      },
      insert(rows: unknown) {
        op = 'insert';
        payload = rows;
        return builder;
      },
      update(patch: unknown) {
        op = 'update';
        payload = patch;
        return builder;
      },
      delete() {
        op = 'delete';
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push((row) => row[col] === val);
        return builder;
      },
      order(column: string, opts?: { ascending?: boolean }) {
        orders.push({ column, ascending: opts?.ascending ?? true });
        return builder;
      },
      single() {
        return execute('single');
      },
      maybeSingle() {
        return execute('maybeSingle');
      },
      then(onfulfilled: any, onrejected: any) {
        return execute('many').then(onfulfilled, onrejected);
      },
    };

    return builder;
  }

  const db: FilesDb = {
    from(table: string) {
      if (table !== 'files') {
        throw new Error(`Unexpected table: ${table}`);
      }
      return makeTableBuilder();
    },
    storage: {
      from(bucket: string) {
        assert.equal(bucket, FILES_BUCKET);
        return {
          async upload(path, fileBody, fileOptions) {
            if (!fileOptions?.upsert && state.storage.has(path)) {
              return { data: null, error: { message: 'The resource already exists', statusCode: 409 } };
            }
            const buf = Buffer.isBuffer(fileBody)
              ? Buffer.from(fileBody)
              : Buffer.from(fileBody as Uint8Array);
            state.storage.set(path, {
              buffer: buf,
              contentType: fileOptions?.contentType ?? 'application/octet-stream',
            });
            return { data: { path }, error: null };
          },
          async download(path) {
            const obj = state.storage.get(path);
            if (!obj) {
              return { data: null, error: { message: 'Object not found', statusCode: 404 } };
            }
            if (state.returnBlobOnDownload) {
              return {
                data: new Blob([new Uint8Array(obj.buffer)], { type: obj.contentType }),
                error: null,
              };
            }
            return { data: Buffer.from(obj.buffer), error: null };
          },
          async createSignedUploadUrl(path) {
            return {
              data: {
                signedUrl: `https://storage.example.com/upload/${path}?token=tok-123`,
                token: 'tok-123',
                path,
              },
              error: null,
            };
          },
          async remove(paths) {
            if (state.failNextRemove) {
              const err = state.failNextRemove;
              state.failNextRemove = undefined;
              return { data: null, error: err };
            }
            const missing: string[] = [];
            for (const p of paths) {
              state.removedPaths.push(p);
              if (!state.storage.delete(p)) {
                missing.push(p);
              }
            }
            if (missing.length === paths.length && paths.length > 0) {
              return { data: null, error: { message: 'Object not found', statusCode: 404 } };
            }
            return { data: [], error: null };
          },
        };
      },
    },
  };

  return { db, state };
}

describe('files service', () => {
  it('sanitizes filenames and uses safe UUID folder paths on uploadFileBuffer', async () => {
    const { db, state } = createFakeFilesDb();

    const record = await uploadFileBuffer(
      {
        name: '../../secret.txt',
        mime_type: 'text/plain',
        buffer: Buffer.from('hi', 'utf8'),
        actor: 'u@example.com',
      },
      db
    );

    assert.equal(record.name, 'secret.txt');
    assert.equal(record.mime_type, 'text/plain');
    assert.equal(record.size_bytes, 2);
    assert.equal(record.created_by, 'u@example.com');
    assert.ok(!record.storage_path.includes('..'));
    assert.match(
      record.storage_path,
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/secret\.txt$/i
    );
    assert.equal(state.storage.get(record.storage_path)?.buffer.toString('utf8'), 'hi');
  });

  it('rolls back uploaded storage object if DB insert fails in uploadFileBuffer', async () => {
    const { db, state } = createFakeFilesDb();
    state.failNextInsert = 'duplicate key';

    await assert.rejects(
      () =>
        uploadFileBuffer(
          {
            name: 'notes.txt',
            mime_type: 'text/plain',
            buffer: Buffer.from('hello'),
            actor: 'u@example.com',
          },
          db
        ),
      (err: unknown) => err instanceof HttpError && err.status === 500
    );

    assert.equal(state.storage.size, 0);
    assert.equal(state.removedPaths.length, 1);
  });

  it('lists files with optional page_id filter and throws 404 on missing getFileMeta', async () => {
    const { db } = createFakeFilesDb();
    const f1 = await uploadFileBuffer(
      {
        name: 'a.txt',
        mime_type: 'text/plain',
        buffer: Buffer.from('a'),
        page_id: 'page-1',
        actor: 'u@example.com',
      },
      db
    );
    await uploadFileBuffer(
      {
        name: 'b.txt',
        mime_type: 'text/plain',
        buffer: Buffer.from('b'),
        page_id: 'page-2',
        actor: 'u@example.com',
      },
      db
    );

    const all = await listFiles({}, db);
    assert.equal(all.length, 2);

    const page1Files = await listFiles({ page_id: 'page-1' }, db);
    assert.equal(page1Files.length, 1);
    assert.equal(page1Files[0].id, f1.id);

    await assert.rejects(
      () => getFileMeta('does-not-exist', db),
      (err: unknown) => err instanceof HttpError && err.status === 404
    );
  });

  it('edits text files inline via text_content and downloads updated content', async () => {
    const { db, state } = createFakeFilesDb();
    const created = await uploadFileBuffer(
      {
        name: 'readme.md',
        mime_type: 'text/markdown',
        buffer: Buffer.from('initial', 'utf8'),
        actor: 'u@example.com',
      },
      db
    );

    const updated = await editFile(created.id, { text_content: 'updated line' }, db);
    assert.equal(updated.size_bytes, Buffer.byteLength('updated line', 'utf8'));

    state.returnBlobOnDownload = true;
    const downloaded = await downloadFileBuffer(created.id, db);
    assert.equal(downloaded.meta.id, created.id);
    assert.equal(downloaded.buffer.toString('utf8'), 'updated line');
  });

  it('rejects text_content edits on binary files without modifying storage', async () => {
    const { db, state } = createFakeFilesDb();
    const pdf = await uploadFileBuffer(
      {
        name: 'spec.pdf',
        mime_type: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4'),
        actor: 'u@example.com',
      },
      db
    );

    await assert.rejects(
      () => editFile(pdf.id, { text_content: 'corrupt' }, db),
      (err: unknown) =>
        err instanceof HttpError && err.status === 400 && err.code === 'NOT_TEXT_EDITABLE'
    );

    // Also guard if someone tries to rename to .txt in the same PATCH.
    await assert.rejects(
      () => editFile(pdf.id, { name: 'tricky.txt', text_content: 'corrupt' }, db),
      (err: unknown) =>
        err instanceof HttpError && err.status === 400 && err.code === 'NOT_TEXT_EDITABLE'
    );

    assert.equal(state.storage.get(pdf.storage_path)?.buffer.toString('utf8'), '%PDF-1.4');
    const current = await getFileMeta(pdf.id, db);
    assert.equal(current.name, 'spec.pdf');
  });

  it('rejects ambiguous editFile patch with both text_content and buffer', async () => {
    const { db } = createFakeFilesDb();
    const txt = await uploadFileBuffer(
      {
        name: 'note.txt',
        mime_type: 'text/plain',
        buffer: Buffer.from('hello'),
        actor: 'u@example.com',
      },
      db
    );

    await assert.rejects(
      () => editFile(txt.id, { text_content: 'abc', buffer: Buffer.from('def') }, db),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );
  });

  it('sanitizes filename on rename and supports binary replacement via buffer', async () => {
    const { db, state } = createFakeFilesDb();
    const pdf = await uploadFileBuffer(
      {
        name: 'doc.pdf',
        mime_type: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4'),
        actor: 'u@example.com',
      },
      db
    );

    const renamed = await editFile(pdf.id, { name: '../renamed.pdf' }, db);
    assert.equal(renamed.name, 'renamed.pdf');
    assert.equal(state.storage.get(pdf.storage_path)?.buffer.toString('utf8'), '%PDF-1.4');

    const replaced = await editFile(
      pdf.id,
      { buffer: Buffer.from('%PDF-1.7'), mime_type: 'application/pdf' },
      db
    );
    assert.equal(replaced.size_bytes, Buffer.byteLength('%PDF-1.7'));
    assert.equal(state.storage.get(pdf.storage_path)?.buffer.toString('utf8'), '%PDF-1.7');
  });

  it('creates signed upload URLs and validates storage_path on finalizeUploadedFile', async () => {
    const { db } = createFakeFilesDb();

    const signed = await createSignedUploadUrl(
      { name: '../uploads/report.csv', mime_type: 'text/csv', page_id: 'page-9' },
      db
    );

    assert.equal(signed.safe_name, 'report.csv');
    assert.equal(signed.token, 'tok-123');
    assert.ok(signed.signed_url.includes(signed.storage_path));
    assert.match(
      signed.storage_path,
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/report\.csv$/i
    );

    const finalized = await finalizeUploadedFile(
      {
        storage_path: signed.storage_path,
        name: '../uploads/report.csv',
        mime_type: 'text/csv',
        size_bytes: 1024,
        page_id: 'page-9',
        actor: 'u@example.com',
      },
      db
    );

    assert.equal(finalized.name, 'report.csv');
    assert.equal(finalized.storage_path, signed.storage_path);
    assert.equal(finalized.size_bytes, 1024);
    assert.equal(finalized.page_id, 'page-9');

    for (const badPath of [
      '../bad',
      '/leading-slash/report.csv',
      'not-a-uuid/report.csv',
      '11111111-1111-1111-1111-111111111111/nested/report.csv',
      '11111111-1111-1111-1111-111111111111\\report.csv',
      '11111111-1111-1111-1111-111111111111/',
    ]) {
      await assert.rejects(
        () =>
          finalizeUploadedFile(
            {
              storage_path: badPath,
              name: 'report.csv',
              size_bytes: 10,
              actor: 'u@example.com',
            },
            db
          ),
        (err: unknown) => err instanceof HttpError && err.status === 400
      );
    }

    await assert.rejects(
      () =>
        finalizeUploadedFile(
          {
            storage_path: signed.storage_path,
            name: 'report.csv',
            size_bytes: -1,
            actor: 'u@example.com',
          },
          db
        ),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );
  });

  it('allows valid filenames containing double dots while still rejecting traversal paths', async () => {
    const { db } = createFakeFilesDb();

    const signed = await createSignedUploadUrl(
      { name: 'notes..v2.txt', mime_type: 'text/plain', page_id: 'page-10' },
      db
    );
    assert.equal(signed.safe_name, 'notes..v2.txt');
    assert.match(
      signed.storage_path,
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/notes\.\.v2\.txt$/i
    );

    const finalized = await finalizeUploadedFile(
      {
        storage_path: signed.storage_path,
        name: 'notes..v2.txt',
        mime_type: 'text/plain',
        size_bytes: 42,
        page_id: 'page-10',
        actor: 'u@example.com',
      },
      db
    );
    assert.equal(finalized.name, 'notes..v2.txt');
    assert.equal(finalized.storage_path, signed.storage_path);

    for (const traversalPath of [
      '../secret.txt',
      '11111111-1111-1111-1111-111111111111/..',
      '11111111-1111-1111-1111-111111111111/.',
      'uuid/..',
      'uuid/.',
    ]) {
      await assert.rejects(
        () =>
          finalizeUploadedFile(
            {
              storage_path: traversalPath,
              name: 'notes..v2.txt',
              size_bytes: 42,
              actor: 'u@example.com',
            },
            db
          ),
        (err: unknown) => err instanceof HttpError && err.status === 400
      );
    }
  });

  it('deletes both Storage object and DB row in deleteFile, ignoring already-missing storage objects', async () => {
    const { db, state } = createFakeFilesDb();
    const f1 = await uploadFileBuffer(
      {
        name: 'temp.txt',
        mime_type: 'text/plain',
        buffer: Buffer.from('bye'),
        actor: 'u@example.com',
      },
      db
    );

    await deleteFile(f1.id, db);
    assert.equal(state.storage.has(f1.storage_path), false);
    await assert.rejects(
      () => getFileMeta(f1.id, db),
      (err: unknown) => err instanceof HttpError && err.status === 404
    );

    // Already missing in Storage -> still deletes DB row cleanly.
    const f2 = await uploadFileBuffer(
      {
        name: 'ghost.txt',
        mime_type: 'text/plain',
        buffer: Buffer.from('boo'),
        actor: 'u@example.com',
      },
      db
    );
    state.storage.delete(f2.storage_path);
    await deleteFile(f2.id, db);
    await assert.rejects(
      () => getFileMeta(f2.id, db),
      (err: unknown) => err instanceof HttpError && err.status === 404
    );

    // Unexpected Storage error -> throws 500 and preserves DB row.
    const f3 = await uploadFileBuffer(
      {
        name: 'locked.txt',
        mime_type: 'text/plain',
        buffer: Buffer.from('stay'),
        actor: 'u@example.com',
      },
      db
    );
    state.failNextRemove = { message: 'Storage unavailable', statusCode: 503 };
    await assert.rejects(
      () => deleteFile(f3.id, db),
      (err: unknown) => err instanceof HttpError && err.status === 500
    );
    const stillThere = await getFileMeta(f3.id, db);
    assert.equal(stillThere.id, f3.id);
  });
});
