import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  addBlocks,
  createDatabaseItem,
  createPage,
  createPagesBulk,
  deleteBlock,
  deletePage,
  getPageWithBlocks,
  listActivity,
  listBlocks,
  listPages,
  listReminders,
  listTrash,
  purgeExpiredTrash,
  purgePage,
  queryDatabaseItems,
  restorePage,
  searchWorkspace,
  updateBlock,
  updatePage,
  type WorkspaceDb,
} from '../src/lib/workspace';
import { listFiles, type FilesDb } from '../src/lib/files';
import { MCP_TOOLS, handleMcpHttpPost, handleMcpRequest, type McpServices } from '../src/lib/mcp';
import { GET as getTrashRoute } from '../src/app/api/v1/trash/route';
import { DELETE as purgeTrashRoute } from '../src/app/api/v1/trash/[id]/route';
import { POST as restoreTrashRoute } from '../src/app/api/v1/trash/[id]/restore/route';
import { DELETE as deletePageRoute } from '../src/app/api/v1/pages/[id]/route';
import { GET as getOpenApi } from '../src/app/api/v1/openapi.json/route';
import { HttpError, type AuthContext, type Page } from '../src/lib/types';

type Row = Record<string, unknown>;
const TABLES = ['pages', 'blocks', 'files', 'database_views', 'activity_log'] as const;

function createFakeDb(): { db: WorkspaceDb; tables: Record<string, Row[]> } {
  const tables: Record<string, Row[]> = {};
  for (const t of TABLES) tables[t] = [];

  function makeBuilder(name: string) {
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let payload: unknown = null;
    const filters: Array<(row: Row) => boolean> = [];
    const orders: Array<{ column: string; ascending: boolean }> = [];

    const execute = async (mode: 'many' | 'single' | 'maybeSingle') => {
      const table = tables[name];
      const now = new Date().toISOString();
      let rows: Row[] = [];
      if (op === 'insert') {
        const items = (Array.isArray(payload) ? payload : [payload]) as Row[];
        rows = items.map((item) => {
          const base: Row =
            name === 'pages'
              ? {
                  id: crypto.randomUUID(),
                  parent_id: null,
                  title: 'Untitled',
                  icon: null,
                  is_template: false,
                  archived: false,
                  deleted_at: null,
                  deleted_by: null,
                  position: 0,
                  created_at: now,
                  updated_at: now,
                }
              : { id: crypto.randomUUID(), position: 0, content: {}, created_at: now, updated_at: now };
          const row = { ...base, ...structuredClone(item) };
          table.push(row);
          return structuredClone(row);
        });
      } else if (op === 'update') {
        for (let i = 0; i < table.length; i++) {
          if (filters.every((f) => f(table[i]))) {
            table[i] = { ...table[i], ...structuredClone(payload as Row), updated_at: now };
            rows.push(structuredClone(table[i]));
          }
        }
      } else if (op === 'delete') {
        // Mirrors the ON DELETE CASCADE foreign keys of schema.sql.
        const doomed = table.filter((row) => filters.every((f) => f(row)));
        rows = doomed.map((r) => structuredClone(r));
        if (name === 'pages') {
          const ids = new Set(doomed.map((r) => r.id as string));
          let grew = true;
          while (grew) {
            grew = false;
            for (const p of table) {
              if (p.parent_id && ids.has(p.parent_id as string) && !ids.has(p.id as string)) {
                ids.add(p.id as string);
                grew = true;
              }
            }
          }
          tables.pages = table.filter((p) => !ids.has(p.id as string));
          tables.blocks = tables.blocks.filter((b) => !ids.has(b.page_id as string));
          tables.database_views = tables.database_views.filter((v) => !ids.has(v.database_id as string));
          for (const f of tables.files) {
            if (ids.has(f.page_id as string)) f.page_id = null;
          }
        } else {
          tables[name] = table.filter((row) => !filters.every((f) => f(row)));
        }
      } else {
        rows = table.filter((row) => filters.every((f) => f(row))).map((r) => structuredClone(r));
      }
      for (const { column, ascending } of [...orders].reverse()) {
        rows.sort((a, b) => {
          const av = a[column] as number | string;
          const bv = b[column] as number | string;
          if (av === bv) return 0;
          return (av < bv ? -1 : 1) * (ascending ? 1 : -1);
        });
      }
      if (mode === 'single') {
        return rows.length === 1
          ? { data: rows[0], error: null }
          : { data: null, error: { message: `Expected 1 row, got ${rows.length}` } };
      }
      if (mode === 'maybeSingle') return { data: rows[0] ?? null, error: null };
      return { data: rows, error: null };
    };

    const builder: any = {
      select: () => builder,
      insert(r: unknown) {
        op = 'insert';
        payload = r;
        return builder;
      },
      update(p: unknown) {
        op = 'update';
        payload = p;
        return builder;
      },
      delete() {
        op = 'delete';
        return builder;
      },
      eq(c: string, v: unknown) {
        filters.push((row) => row[c] === v);
        return builder;
      },
      in(c: string, vs: unknown[]) {
        filters.push((row) => vs.includes(row[c]));
        return builder;
      },
      order(column: string, o?: { ascending?: boolean }) {
        orders.push({ column, ascending: o?.ascending ?? true });
        return builder;
      },
      single: () => execute('single'),
      maybeSingle: () => execute('maybeSingle'),
      then: (ok: any, bad: any) => execute('many').then(ok, bad),
    };
    return builder;
  }

  return {
    tables,
    db: {
      from(table: string) {
        if (!(table in tables)) throw new Error(`Unknown table: ${table}`);
        return makeBuilder(table);
      },
    } as WorkspaceDb,
  };
}

async function expectHttp(fn: () => Promise<unknown>, status: number, code?: string): Promise<void> {
  await assert.rejects(fn, (err: unknown) => {
    assert.ok(err instanceof HttpError, `expected HttpError, got ${String(err)}`);
    assert.equal(err.status, status);
    if (code) assert.equal(err.code, code);
    return true;
  });
}

const DAY = 24 * 60 * 60 * 1000;

/** parent -> child -> (none); plus a sibling and a database with an item. */
async function seed() {
  const ctx = createFakeDb();
  const { db } = ctx;
  const parent = await createPage({ title: 'Parent', actor: 'a' }, db);
  const child = await createPage({ title: 'Child', parent_id: parent.id, actor: 'a' }, db);
  const sibling = await createPage({ title: 'Sibling', actor: 'a' }, db);
  await addBlocks(parent.id, [{ type: 'paragraph', content: { text: 'parent secret' } }], 'a', db);
  await addBlocks(child.id, [{ type: 'paragraph', content: { text: 'child secret' } }], 'a', db);
  return { ...ctx, parent, child, sibling };
}

describe('trash: soft delete', () => {
  it('deletePage trashes the page and every descendant with one shared timestamp', async () => {
    const { db, tables, parent, child, sibling } = await seed();
    const now = new Date('2026-12-01T10:00:00.000Z');
    const result = await deletePage(parent.id, db, 'agent-x', now);

    assert.equal(result.trashed_count, 2);
    assert.equal(result.deleted_at, now.toISOString());
    const rows = tables.pages;
    for (const id of [parent.id, child.id]) {
      const row = rows.find((r) => r.id === id)!;
      assert.equal(row.archived, true);
      assert.equal(row.deleted_at, now.toISOString());
      assert.equal(row.deleted_by, 'agent-x');
    }
    const sib = rows.find((r) => r.id === sibling.id)!;
    assert.equal(sib.archived, false);
    assert.equal(sib.deleted_at, null);
    // Rows and blocks are still there: nothing was hard deleted.
    assert.equal(tables.blocks.length, 2);
  });

  it('keeps an earlier trashed sub-page on its own timestamp', async () => {
    const { db, tables, parent, child } = await seed();
    await deletePage(child.id, db, 'a', new Date('2026-11-01T00:00:00.000Z'));
    await deletePage(parent.id, db, 'a', new Date('2026-12-01T00:00:00.000Z'));
    assert.equal(tables.pages.find((r) => r.id === child.id)!.deleted_at, '2026-11-01T00:00:00.000Z');
    await restorePage(parent.id, db);
    assert.equal(tables.pages.find((r) => r.id === child.id)!.archived, true);
  });

  it('records trash, restore and purge in the activity log', async () => {
    const { db, tables, parent } = await seed();
    await deletePage(parent.id, db, 'a');
    await restorePage(parent.id, db, 'a');
    await deletePage(parent.id, db, 'a');
    await purgePage(parent.id, db, 'a');
    assert.deepEqual(
      tables.activity_log.map((e) => e.action),
      ['trash_page', 'restore_page', 'trash_page', 'purge_page']
    );
  });

  it('updatePage({ archived: true }) is the same as deleting', async () => {
    const { db, tables, parent, child } = await seed();
    const page = await updatePage(parent.id, { archived: true, actor: 'a' }, db);
    assert.equal(page.archived, true);
    assert.ok(tables.pages.find((r) => r.id === child.id)!.deleted_at);
  });
});

describe('trash: read paths exclude trashed content', () => {
  it('hides pages, blocks, search hits, reminders, activity, templates and database items', async () => {
    const { db, tables, parent, child, sibling } = await seed();
    const tpl = await createPage({ title: 'Parent template', is_template: true, actor: 'a' }, db);
    await addBlocks(
      sibling.id,
      [{ type: 'reminder', content: { title: 'keep me', due_at: '2026-12-20T10:00:00Z', completed: false } }],
      'a',
      db
    );
    await addBlocks(
      parent.id,
      [{ type: 'reminder', content: { title: 'trashed reminder', due_at: '2026-12-21T10:00:00Z', completed: false } }],
      'a',
      db
    );
    const database = await createPage(
      { title: 'Tasks DB', is_database: true, actor: 'a', database_schema: { properties: [] } },
      db
    );
    const item = await createDatabaseItem(database.id, { title: 'Item 1', actor: 'a' }, db);
    tables.files.push({
      id: 'f1',
      page_id: parent.id,
      block_id: null,
      name: 'parent-doc.pdf',
      mime_type: 'application/pdf',
      size_bytes: 1,
      storage_path: 'x/parent-doc.pdf',
    });

    await deletePage(parent.id, db, 'a');
    await deletePage(tpl.id, db, 'a');
    await deletePage(item.page.id, db, 'a');
    await logActivityFor(db, parent.id);

    const live = await listPages({}, db);
    assert.deepEqual(live.map((p) => p.id).sort(), [database.id, sibling.id].sort());
    assert.deepEqual((await listPages({ onlyTemplates: true }, db)).length, 0);

    await expectHttp(() => getPageWithBlocks(parent.id, db), 404, 'PAGE_IN_TRASH');
    await expectHttp(() => getPageWithBlocks(child.id, db), 404, 'PAGE_IN_TRASH');
    await expectHttp(() => listBlocks(parent.id, db), 404, 'PAGE_IN_TRASH');
    const opened = await getPageWithBlocks(parent.id, db, { includeTrashed: true });
    assert.equal(opened.page.archived, true);
    assert.equal(opened.blocks.length, 2);

    const found = await searchWorkspace('secret', db);
    assert.equal(found.pages.length + found.blocks.length + found.files.length, 0);
    assert.equal((await searchWorkspace('parent-doc', db)).files.length, 0);

    const reminders = await listReminders({}, db);
    assert.deepEqual(reminders.map((r) => r.content.title), ['keep me']);

    const activity = await listActivity({}, db);
    assert.ok(activity.every((e) => e.entity_id !== parent.id));

    const { items } = await queryDatabaseItems(database.id, {}, db);
    assert.equal(items.length, 0);
  });

  it('listFiles drops files that belong to trashed pages', async () => {
    const { db, tables, parent, sibling } = await seed();
    const fileRows = [
      { id: 'f1', page_id: parent.id, name: 'a', created_at: '2026-01-01' },
      { id: 'f2', page_id: sibling.id, name: 'b', created_at: '2026-01-02' },
      { id: 'f3', page_id: null, name: 'c', created_at: '2026-01-03' },
    ];
    tables.files.push(...fileRows);
    await deletePage(parent.id, db);
    const filesDb = { from: (t: string) => (db as WorkspaceDb).from(t) } as unknown as FilesDb;
    const files = await listFiles({}, filesDb);
    assert.deepEqual(files.map((f) => f.id).sort(), ['f2', 'f3']);
  });
});

async function logActivityFor(db: WorkspaceDb, entityId: string): Promise<void> {
  await db.from('activity_log').insert({
    entity_type: 'page',
    entity_id: entityId,
    actor: 'a',
    action: 'update_properties',
    diff: {},
    created_at: new Date().toISOString(),
  });
}

describe('trash: writes to trashed pages are rejected with 409', () => {
  it('rejects every mutation except restore and purge', async () => {
    const { db, tables, parent, child } = await seed();
    const blockId = tables.blocks.find((b) => b.page_id === parent.id)!.id as string;
    await deletePage(parent.id, db, 'a');

    await expectHttp(() => updatePage(parent.id, { title: 'x' }, db), 409, 'PAGE_IN_TRASH');
    await expectHttp(() => updatePage(child.id, { title: 'x' }, db), 409, 'PAGE_IN_TRASH');
    await expectHttp(() => deletePage(parent.id, db), 409, 'PAGE_IN_TRASH');
    await expectHttp(
      () => addBlocks(parent.id, [{ type: 'paragraph', content: { text: 'x' } }], 'a', db),
      409,
      'PAGE_IN_TRASH'
    );
    await expectHttp(() => updateBlock(blockId, { content: { text: 'x' } }, db), 409, 'PAGE_IN_TRASH');
    await expectHttp(() => deleteBlock(blockId, db), 409, 'PAGE_IN_TRASH');
    await expectHttp(() => createPage({ title: 'n', parent_id: parent.id, actor: 'a' }, db), 409, 'PAGE_IN_TRASH');
    await expectHttp(
      () => createPagesBulk([{ title: 'n', parent_id: parent.id }], 'a', db),
      409,
      'PAGE_IN_TRASH'
    );
    const live = await createPage({ title: 'Live', actor: 'a' }, db);
    await expectHttp(() => updatePage(live.id, { parent_id: parent.id }, db), 409, 'PAGE_IN_TRASH');

    const restored = await restorePage(parent.id, db, 'a');
    assert.equal(restored.archived, false);
    await updatePage(parent.id, { title: 'Edited after restore' }, db);
  });

  it('updatePage({ archived: false }) restores a trashed page', async () => {
    const { db, parent } = await seed();
    await deletePage(parent.id, db);
    const page = await updatePage(parent.id, { archived: false, title: 'Back' }, db);
    assert.equal(page.archived, false);
    assert.equal(page.title, 'Back');
  });
});

describe('trash: listTrash and restore', () => {
  it('lists top-level items newest first with the original parent title and supports search', async () => {
    const { db, parent, child, sibling } = await seed();
    const lone = await createPage({ title: 'Lonely child', parent_id: sibling.id, actor: 'a' }, db);
    await deletePage(lone.id, db, 'agent', new Date());
    await deletePage(parent.id, db, 'human', new Date(Date.now() + 1000));

    const items = await listTrash({}, db);
    assert.deepEqual(items.map((i) => i.title), ['Parent', 'Lonely child']);
    assert.ok(!items.some((i) => i.id === child.id), 'sub-page is shown inside its parent');
    assert.equal(items[0].descendant_count, 1);
    assert.equal(items[0].deleted_by, 'human');
    assert.equal(items[0].parent_title, null);
    assert.equal(items[1].parent_title, 'Sibling');

    assert.deepEqual((await listTrash({ query: 'LONELY' }, db)).map((i) => i.title), ['Lonely child']);
    assert.equal((await listTrash({ query: 'zzz' }, db)).length, 0);
  });

  it('restore brings back the page and its sub-pages and keeps a live parent', async () => {
    const { db, tables, sibling } = await seed();
    const sub = await createPage({ title: 'Sub', parent_id: sibling.id, actor: 'a' }, db);
    await deletePage(sub.id, db);
    const restored = await restorePage(sub.id, db);
    assert.equal(restored.parent_id, sibling.id);
    assert.equal(restored.archived, false);
    assert.equal(restored.deleted_at, null);

    await deletePage(sibling.id, db);
    await restorePage(sibling.id, db);
    assert.equal(tables.pages.find((p) => p.id === sub.id)!.archived, false);
  });

  it('re-parents to the top level when the parent is still in Trash', async () => {
    const { db, parent, child } = await seed();
    await deletePage(child.id, db, 'a', new Date('2026-11-01T00:00:00.000Z'));
    await deletePage(parent.id, db, 'a', new Date('2026-12-01T00:00:00.000Z'));
    const restored = await restorePage(child.id, db);
    assert.equal(restored.parent_id, null);
    assert.equal(restored.archived, false);
    const page = await getPageWithBlocks(child.id, db);
    assert.equal(page.blocks.length, 1);
    // The parent is untouched and still in Trash.
    await expectHttp(() => getPageWithBlocks(parent.id, db), 404, 'PAGE_IN_TRASH');
  });

  it('restoring a page that is not in Trash is a 409', async () => {
    const { db, parent } = await seed();
    await expectHttp(() => restorePage(parent.id, db), 409, 'NOT_IN_TRASH');
    await expectHttp(() => restorePage(crypto.randomUUID(), db), 404);
  });
});

describe('trash: purge and expiry', () => {
  it('purgePage removes the page, sub-pages and blocks, and refuses live pages', async () => {
    const { db, tables, parent, child, sibling } = await seed();
    await expectHttp(() => purgePage(parent.id, db), 409, 'NOT_IN_TRASH');
    await deletePage(parent.id, db);
    const res = await purgePage(parent.id, db);
    assert.equal(res.purged_count, 2);
    assert.deepEqual(tables.pages.map((p) => p.id), [sibling.id]);
    assert.equal(tables.blocks.length, 0);
    assert.ok(!tables.pages.some((p) => p.id === child.id));
    // force keeps the legacy hard-delete behaviour available to internal callers.
    await purgePage(sibling.id, db, 'system', { force: true });
    assert.equal(tables.pages.length, 0);
  });

  it('purgeExpiredTrash only removes items trashed more than 30 days before the injected clock', async () => {
    const { db, tables, parent, sibling } = await seed();
    const now = new Date('2026-12-31T00:00:00.000Z');
    await deletePage(parent.id, db, 'a', new Date(now.getTime() - 31 * DAY));
    await deletePage(sibling.id, db, 'a', new Date(now.getTime() - 29 * DAY));

    const purged = await purgeExpiredTrash(30, db, now);
    assert.equal(purged, 1);
    const remaining = tables.pages.map((p) => p.title);
    assert.deepEqual(remaining, ['Sibling']);
    assert.equal(tables.blocks.length, 0, 'sub-pages and blocks of the expired item went with it');
  });

  it('listTrash purges expired items opportunistically and never purges legacy archived pages', async () => {
    const { db, tables, parent, sibling } = await seed();
    const now = new Date('2026-12-31T00:00:00.000Z');
    await deletePage(parent.id, db, 'a', new Date(now.getTime() - 40 * DAY));
    // A page archived before Trash existed: archived, but no deleted_at.
    tables.pages.find((p) => p.id === sibling.id)!.archived = true;

    const items = await listTrash({}, db, now);
    assert.deepEqual(items.map((i) => i.title), ['Sibling']);
    assert.equal(tables.pages.length, 1);
    await purgeExpiredTrash(30, db, new Date(now.getTime() + 365 * DAY));
    assert.equal(tables.pages.length, 1);
  });
});

const AUTH: AuthContext = { kind: 'api_key', actor: 'agent-1', keyId: 'k1' };

function mcpCall(name: string, args: Record<string, unknown>, services: McpServices) {
  return handleMcpRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    AUTH,
    services
  );
}

function toolJson(res: Awaited<ReturnType<typeof handleMcpRequest>>): any {
  assert.ok(res && 'result' in res, JSON.stringify(res));
  const result = res.result as { content: Array<{ text: string }>; isError?: boolean };
  return { isError: result.isError, body: JSON.parse(result.content[0].text) };
}

describe('trash: MCP contract', () => {
  it('delete_page keeps its { ok: true } shape and now passes the actor through', async () => {
    let seen: unknown[] = [];
    const out = toolJson(
      await mcpCall('delete_page', { page_id: 'p1' }, {
        deletePage: async (...args: unknown[]) => {
          seen = args;
          return { id: 'p1', trashed_count: 1, deleted_at: 'x' };
        },
      })
    );
    assert.deepEqual(out.body, { ok: true });
    assert.equal(seen[0], 'p1');
    assert.equal(seen[2], 'agent-1');
  });

  it('list_trash, restore_page and delete_page_permanently dispatch to the services', async () => {
    const item = { id: 'p1', title: 'Gone', deleted_at: '2026-12-01T00:00:00.000Z' };
    const calls: string[] = [];
    const services: McpServices = {
      listTrash: async (opts) => {
        calls.push(`list:${opts?.query ?? ''}`);
        return [item as never];
      },
      restorePage: async (id) => {
        calls.push(`restore:${id}`);
        return { id, title: 'Gone', archived: false } as Page;
      },
      purgePage: async (id) => {
        calls.push(`purge:${id}`);
        return { id, purged_count: 1 };
      },
    };
    assert.deepEqual(toolJson(await mcpCall('list_trash', { query: 'go' }, services)).body, { items: [item] });
    const restored = toolJson(await mcpCall('restore_page', { page_id: 'p1' }, services));
    assert.equal(restored.body.page.archived, false);
    assert.deepEqual(toolJson(await mcpCall('delete_page_permanently', { page_id: 'p1' }, services)).body, {
      ok: true,
    });
    assert.deepEqual(calls, ['list:go', 'restore:p1', 'purge:p1']);

    const bad = await mcpCall('restore_page', {}, services);
    assert.ok(bad && 'error' in bad, 'missing page_id is a JSON-RPC validation error');
  });

  it('surfaces the 409 PAGE_IN_TRASH error for writes to trashed pages', async () => {
    const out = toolJson(
      await mcpCall('add_blocks', { page_id: 'p1', blocks: [{ type: 'paragraph', content: { text: 'x' } }] }, {
        addBlocks: async () => {
          throw new HttpError(409, 'Page is in Trash and cannot be modified. Restore it first.', 'PAGE_IN_TRASH');
        },
      })
    );
    assert.equal(out.isError, true);
    assert.match(JSON.stringify(out.body), /Trash/);
  });
});

/** Snapshot of the tools (and their input schemas) that existed before Trash was added. */
const PRE_EXISTING_TOOLS: Record<string, { required: string[]; props: string[] }> = {
  list_pages: { required: [], props: ['include_archived'] },
  get_page: { required: ['page_id'], props: ['page_id'] },
  create_page: { required: [], props: ['title', 'parent_id', 'icon', 'is_template', 'position'] },
  create_pages_bulk: { required: ['pages'], props: ['pages'] },
  update_page: {
    required: ['page_id'],
    props: ['page_id', 'title', 'icon', 'parent_id', 'is_template', 'archived', 'position'],
  },
  delete_page: { required: ['page_id'], props: ['page_id'] },
  add_blocks: { required: ['page_id', 'blocks'], props: ['page_id', 'blocks'] },
  update_block: { required: ['block_id'], props: ['block_id', 'type', 'content', 'position'] },
  delete_block: { required: ['block_id'], props: ['block_id'] },
  reorder_blocks: { required: ['page_id', 'ordered_block_ids'], props: ['page_id', 'ordered_block_ids'] },
  search_workspace: { required: ['query'], props: ['query'] },
  list_reminders: { required: [], props: ['completed', 'before', 'after'] },
  list_templates: { required: [], props: [] },
  apply_template: { required: ['template_id'], props: ['template_id', 'page_id', 'parent_id', 'title'] },
  list_files: { required: [], props: ['page_id'] },
  create_or_upload_file: {
    required: ['name'],
    props: ['name', 'mime_type', 'text_content', 'base64_content', 'page_id', 'block_id'],
  },
  read_file: { required: ['file_id'], props: ['file_id', 'include_text', 'include_base64'] },
  edit_file: {
    required: ['file_id'],
    props: ['file_id', 'name', 'text_content', 'base64_content', 'mime_type'],
  },
  delete_file: { required: ['file_id'], props: ['file_id'] },
  query_database: { required: ['database_id'], props: ['database_id', 'filters', 'sorts', 'search', 'limit'] },
  create_database_item: {
    required: ['database_id', 'title'],
    props: ['database_id', 'title', 'icon', 'properties', 'blocks'],
  },
  update_item_properties: { required: ['page_id', 'properties'], props: ['page_id', 'properties'] },
  list_activity: { required: [], props: ['entity_id', 'limit'] },
};

describe('MCP backwards compatibility', () => {
  const variants: Array<{ label: string; url: string; toolProfile?: 'gemini' | 'standard' }> = [
    { label: '/api/mcp', url: 'http://localhost/api/mcp' },
    { label: '/mcp', url: 'http://localhost/mcp' },
    { label: '/api/mcp/gemini', url: 'http://localhost/api/mcp/gemini', toolProfile: 'gemini' },
  ];

  for (const variant of variants) {
    it(`${variant.label} tools/list still exposes every pre-existing tool with unchanged inputs`, async () => {
      const res = await handleMcpHttpPost(
        new Request(variant.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
        }),
        { authenticate: async () => AUTH, toolProfile: variant.toolProfile }
      );
      assert.equal(res.status, 200);
      const payload = (await res.json()) as {
        result: {
          tools: Array<{ name: string; inputSchema: { required?: string[]; properties: Record<string, unknown> } }>;
        };
      };
      const byName = new Map(payload.result.tools.map((t) => [t.name, t]));

      for (const [name, expected] of Object.entries(PRE_EXISTING_TOOLS)) {
        const tool = byName.get(name);
        assert.ok(tool, `${variant.label}: tool "${name}" disappeared`);
        const props = Object.keys(tool.inputSchema.properties);
        for (const prop of expected.props) {
          assert.ok(props.includes(prop), `${variant.label}: ${name} lost property "${prop}"`);
        }
        const required = tool.inputSchema.required ?? [];
        for (const req of required) {
          assert.ok(expected.required.includes(req), `${variant.label}: ${name} gained required "${req}"`);
        }
        for (const req of expected.required) {
          assert.ok(required.includes(req), `${variant.label}: ${name} lost required "${req}"`);
        }
      }
      for (const added of ['list_trash', 'restore_page', 'delete_page_permanently']) {
        assert.ok(byName.has(added), `${variant.label}: missing new tool ${added}`);
      }
    });
  }

  it('standard tool definitions only added optional fields to pre-existing tools', () => {
    for (const tool of MCP_TOOLS) {
      const expected = PRE_EXISTING_TOOLS[tool.name];
      if (!expected) continue;
      assert.deepEqual(tool.inputSchema.required ?? [], expected.required, tool.name);
      assert.deepEqual(Object.keys(tool.inputSchema.properties), expected.props, tool.name);
    }
  });

  it('gemini profile accepts the new tools (non-empty sanitized schemas)', async () => {
    const res = await handleMcpHttpPost(
      new Request('http://localhost/api/mcp/gemini', {
        method: 'POST',
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
      { authenticate: async () => AUTH, toolProfile: 'gemini' }
    );
    const payload = (await res.json()) as {
      result: { tools: Array<{ name: string; inputSchema: { properties: Record<string, unknown> } }> };
    };
    const listTrash = payload.result.tools.find((t) => t.name === 'list_trash');
    assert.ok(listTrash);
    assert.ok(Object.keys(listTrash.inputSchema.properties).length > 0);
  });
});

describe('trash: REST contract', () => {
  const ctx = { params: Promise.resolve({ id: 'p1' }) };
  const bad = { headers: { Authorization: 'Basic abc' } };

  it('requires authentication on every trash endpoint and on page delete', async () => {
    assert.equal((await getTrashRoute(new Request('http://localhost/api/v1/trash', bad))).status, 401);
    assert.equal(
      (await restoreTrashRoute(new Request('http://localhost/api/v1/trash/p1/restore', { method: 'POST', ...bad }), ctx))
        .status,
      401
    );
    assert.equal(
      (await purgeTrashRoute(new Request('http://localhost/api/v1/trash/p1', { method: 'DELETE', ...bad }), ctx))
        .status,
      401
    );
    assert.equal(
      (await deletePageRoute(new Request('http://localhost/api/v1/pages/p1', { method: 'DELETE', ...bad }), ctx))
        .status,
      401
    );
  });

  it('documents the trash endpoints in the OpenAPI spec', async () => {
    const spec = (await (await getOpenApi()).json()) as {
      paths: Record<string, Record<string, { summary?: string }>>;
      components: { schemas: Record<string, unknown> };
    };
    assert.ok(spec.paths['/api/v1/trash'].get);
    assert.ok(spec.paths['/api/v1/trash/{id}'].delete);
    assert.ok(spec.paths['/api/v1/trash/{id}/restore'].post);
    assert.match(spec.paths['/api/v1/pages/{id}'].delete.summary ?? '', /Trash/);
    assert.ok(spec.components.schemas.TrashItem);
  });
});

describe('formatRelativeTime', () => {
  it('formats recent and older times for the Trash list', async () => {
    const { formatRelativeTime } = await import('../src/lib/relative-time');
    const now = new Date('2026-12-11T12:00:00.000Z');
    assert.equal(formatRelativeTime('2026-12-11T11:59:40.000Z', now), 'just now');
    assert.equal(formatRelativeTime('2026-12-11T11:55:00.000Z', now), '5 minutes ago');
    assert.equal(formatRelativeTime('2026-12-11T09:00:00.000Z', now), '3 hours ago');
    assert.equal(formatRelativeTime('2026-12-07T12:00:00.000Z', now), '4 days ago');
    assert.equal(formatRelativeTime('2026-12-12T12:00:00.000Z', now), 'just now');
  });
});
