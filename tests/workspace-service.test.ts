import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  addBlocks,
  applyTemplate,
  batchSaveBlocks,
  createPage,
  createPagesBulk,
  deleteBlock,
  deletePage,
  getPageWithBlocks,
  listBlocks,
  listPages,
  listReminders,
  reorderBlocks,
  searchWorkspace,
  updateBlock,
  updatePage,
  type WorkspaceDb,
} from '../src/lib/workspace';
import { HttpError, type Block, type FileRecord, type Page } from '../src/lib/types';

type TableName = 'pages' | 'blocks' | 'files';

interface FakeTables {
  pages: Page[];
  blocks: Block[];
  files: FileRecord[];
}

function createFakeDb(seed: Partial<FakeTables> = {}): { db: WorkspaceDb; tables: FakeTables } {
  const tables: FakeTables = {
    pages: (seed.pages ?? []).map((p) => structuredClone(p)),
    blocks: (seed.blocks ?? []).map((b) => structuredClone(b)),
    files: (seed.files ?? []).map((f) => structuredClone(f)),
  };

  function makeBuilder(tableName: TableName) {
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let payload: unknown = null;
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    const orders: Array<{ column: string; ascending: boolean }> = [];

    const execute = async (mode: 'many' | 'single' | 'maybeSingle') => {
      const table = tables[tableName] as unknown as Array<Record<string, unknown>>;
      const now = new Date().toISOString();
      let resultRows: Array<Record<string, unknown>> = [];

      if (op === 'insert') {
        const items = (Array.isArray(payload) ? payload : [payload]) as Array<Record<string, unknown>>;
        resultRows = items.map((item) => {
          const base: Record<string, unknown> =
            tableName === 'pages'
              ? {
                  id: crypto.randomUUID(),
                  parent_id: null,
                  title: 'Untitled',
                  icon: null,
                  is_template: false,
                  archived: false,
                  position: 0,
                  created_by: null,
                  created_at: now,
                  updated_at: now,
                }
              : tableName === 'blocks'
                ? {
                    id: crypto.randomUUID(),
                    position: 0,
                    content: {},
                    created_at: now,
                    updated_at: now,
                  }
                : {
                    id: crypto.randomUUID(),
                    page_id: null,
                    block_id: null,
                    mime_type: 'application/octet-stream',
                    size_bytes: 0,
                    created_by: null,
                    created_at: now,
                    updated_at: now,
                  };
          const row = { ...base, ...structuredClone(item) };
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
            const av = a[column] as number | string | null;
            const bv = b[column] as number | string | null;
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
      in(col: string, vals: unknown[]) {
        filters.push((row) => vals.includes(row[col]));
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

  return {
    tables,
    db: {
      from(table: string) {
        if (table !== 'pages' && table !== 'blocks' && table !== 'files') {
          throw new Error(`Unknown table: ${table}`);
        }
        return makeBuilder(table);
      },
    },
  };
}

describe('workspace service: pages & bulk tree', () => {
  it('createPagesBulk creates nested trees of any depth', async () => {
    const { db, tables } = createFakeDb();

    const result = await createPagesBulk(
      [
        {
          title: 'Project Alpha',
          icon: '🚀',
          blocks: [
            { type: 'heading_1', content: { text: 'Overview' } },
            { type: 'todo', content: { text: 'Kickoff', checked: false } },
          ],
          children: [
            {
              title: 'Meeting Notes',
              blocks: [{ type: 'paragraph', content: { text: 'Day 1 notes' } }],
            },
          ],
        },
      ],
      'owner@example.com',
      db
    );

    assert.equal(result.pages.length, 2);
    assert.equal(result.blocksCreated, 3);

    const [root, child] = result.pages;
    assert.equal(root.title, 'Project Alpha');
    assert.equal(root.parent_id, null);
    assert.equal(root.created_by, 'owner@example.com');

    assert.equal(child.title, 'Meeting Notes');
    assert.equal(child.parent_id, root.id);

    // Nesting is unlimited, so a sub-sub-page is created normally.
    const deep = await createPagesBulk(
      [
        {
          title: 'Root',
          children: [{ title: 'Sub-page', children: [{ title: 'Sub-sub-page' }] }],
        },
      ],
      'owner@example.com',
      db
    );
    assert.equal(deep.pages.length, 3);
    assert.equal(deep.pages[2].parent_id, deep.pages[1].id);

    const rootBlocks = tables.blocks
      .filter((b) => b.page_id === root.id)
      .sort((a, b) => a.position - b.position);
    assert.equal(rootBlocks.length, 2);
    assert.equal(rootBlocks[0].type, 'heading_1');
    assert.equal(rootBlocks[0].position, 0);
    assert.equal(rootBlocks[1].type, 'todo');
    assert.equal(rootBlocks[1].position, 1);
  });

  it('createPagesBulk rejects empty array or missing/blank title with HttpError 400', async () => {
    const { db } = createFakeDb();

    await assert.rejects(
      () => createPagesBulk([], 'owner@example.com', db),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );

    await assert.rejects(
      () =>
        createPagesBulk(
          [
            {
              title: 'Valid Root',
              children: [{ title: '   ' }],
            },
          ],
          'owner@example.com',
          db
        ),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );

    // Upfront validation must prevent partial inserts
    const pages = await listPages({}, db);
    assert.equal(pages.length, 0);
  });

  it('updatePage rejects self-parenting and cycles with HttpError 400 and allows deeper nesting', async () => {
    const { db } = createFakeDb();
    const a = await createPage({ title: 'A', actor: 'owner@example.com' }, db);
    const b = await createPage({ title: 'B', parent_id: a.id, actor: 'owner@example.com' }, db);
    const c = await createPage({ title: 'C', actor: 'owner@example.com' }, db);

    await assert.rejects(
      () => updatePage(a.id, { parent_id: a.id }, db),
      (err: unknown) => err instanceof HttpError && err.code === 'CYCLIC_HIERARCHY'
    );

    await assert.rejects(
      () => updatePage(a.id, { parent_id: b.id }, db),
      (err: unknown) => err instanceof HttpError && err.code === 'CYCLIC_HIERARCHY'
    );

    // Nesting depth is unlimited: a sub-page can have sub-pages, and a page that already has
    // children can be moved under another root.
    const grandchild = await createPage(
      { title: 'TooDeep', parent_id: b.id, actor: 'owner@example.com' },
      db
    );
    assert.equal(grandchild.parent_id, b.id);
    const movedUnderC = await updatePage(a.id, { parent_id: c.id }, db);
    assert.equal(movedUnderC.parent_id, c.id);

    // ...but a page still cannot move under one of its own (now deeper) descendants.
    await assert.rejects(
      () => updatePage(c.id, { parent_id: grandchild.id }, db),
      (err: unknown) => err instanceof HttpError && err.status === 400 && err.code === 'CYCLIC_HIERARCHY'
    );

    // Non-existent parent throws 404
    await assert.rejects(
      () => updatePage(c.id, { parent_id: 'missing-id' }, db),
      (err: unknown) => err instanceof HttpError && err.status === 404
    );
  });

  it('listPages({ onlyTemplates: true }) returns only non-archived templates', async () => {
    const { db } = createFakeDb();
    await createPage({ title: 'Normal Page', is_template: false, actor: 'a' }, db);
    const activeTpl = await createPage({ title: 'Weekly Review', is_template: true, actor: 'a' }, db);
    const archivedTpl = await createPage({ title: 'Old Template', is_template: true, actor: 'a' }, db);
    await updatePage(archivedTpl.id, { archived: true }, db);

    const templates = await listPages({ onlyTemplates: true }, db);
    assert.deepEqual(
      templates.map((p) => p.id),
      [activeTpl.id]
    );
  });

  it('getPageWithBlocks returns page, ordered blocks, and linked files, and deletePage removes it', async () => {
    const { db, tables } = createFakeDb();
    const page = await createPage({ title: 'Home', actor: 'a' }, db);
    const [b1, b2] = await addBlocks(
      page.id,
      [
        { type: 'paragraph', content: { text: 'Second' }, position: 2 },
        { type: 'heading_1', content: { text: 'First' }, position: 1 },
      ],
      'a',
      db
    );
    tables.files.push({
      id: 'file-1',
      page_id: page.id,
      block_id: null,
      name: 'notes.md',
      mime_type: 'text/markdown',
      size_bytes: 120,
      storage_path: 'pages/notes.md',
      created_by: 'a',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    const loaded = await getPageWithBlocks(page.id, db);
    assert.equal(loaded.page.id, page.id);
    assert.deepEqual(
      loaded.blocks.map((b) => b.id),
      [b1.id, b2.id]
    );
    assert.deepEqual(
      loaded.blocks.map((b) => b.content.text),
      ['First', 'Second']
    );
    assert.equal(loaded.files.length, 1);
    assert.equal(loaded.files[0].name, 'notes.md');

    await deletePage(page.id, db);
    await assert.rejects(
      () => getPageWithBlocks(page.id, db),
      (err: unknown) => err instanceof HttpError && err.status === 404
    );
  });
});

describe('workspace service: blocks, templates, reminders & search', () => {
  it('addBlocks auto-creates child page when child_page block omits child_page_id', async () => {
    const { db } = createFakeDb();
    const parent = await createPage({ title: 'Parent', actor: 'agent' }, db);

    const added = await addBlocks(
      parent.id,
      [{ type: 'child_page', content: { title: 'Sub-doc' } }],
      'agent',
      db
    );

    assert.equal(added.length, 1);
    const childPageId = added[0].content.child_page_id;
    assert.equal(typeof childPageId, 'string');
    assert.ok(String(childPageId).length > 0);

    const { page: childPage } = await getPageWithBlocks(String(childPageId), db);
    assert.equal(childPage.parent_id, parent.id);
    assert.equal(childPage.title, 'Sub-doc');
  });

  it('updateBlock, deleteBlock, and reorderBlocks manage block order and content', async () => {
    const { db } = createFakeDb();
    const page = await createPage({ title: 'Doc', actor: 'u' }, db);
    const [b1, b2, b3] = await addBlocks(
      page.id,
      [
        { type: 'paragraph', content: { text: 'One' } },
        { type: 'paragraph', content: { text: 'Two' } },
        { type: 'todo', content: { text: 'Three', checked: false } },
      ],
      'u',
      db
    );

    const updated = await updateBlock(b3.id, { content: { text: 'Three done', checked: true } }, db);
    assert.deepEqual(updated.content, { text: 'Three done', checked: true });

    const reordered = await reorderBlocks(page.id, [b3.id, b1.id, b2.id], db);
    assert.deepEqual(
      reordered.map((b) => b.id),
      [b3.id, b1.id, b2.id]
    );
    assert.deepEqual(
      reordered.map((b) => b.position),
      [0, 1, 2]
    );

    await deleteBlock(b2.id, db);
    const remaining = await listBlocks(page.id, db);
    assert.deepEqual(
      remaining.map((b) => b.id),
      [b3.id, b1.id]
    );
  });

  it('applyTemplate clones blocks into existing page after existing blocks AND creates a new non-template page when page_id is omitted', async () => {
    const { db } = createFakeDb();
    const tpl = await createPage({ title: 'Meeting Template', icon: '📝', is_template: true, actor: 'u' }, db);
    await addBlocks(
      tpl.id,
      [
        { type: 'heading_2', content: { text: 'Agenda' } },
        { type: 'todo', content: { text: 'Follow up', checked: false } },
      ],
      'u',
      db
    );

    // 1. Existing target page
    const existing = await createPage({ title: 'Existing Notes', actor: 'u' }, db);
    await addBlocks(existing.id, [{ type: 'paragraph', content: { text: 'Intro' } }], 'u', db);

    const appliedExisting = await applyTemplate(tpl.id, { page_id: existing.id, actor: 'u' }, db);
    assert.equal(appliedExisting.page.id, existing.id);
    assert.equal(appliedExisting.blocks.length, 2);

    const allBlocks = await listBlocks(existing.id, db);
    assert.equal(allBlocks.length, 3);
    assert.equal(allBlocks[0].content.text, 'Intro');
    assert.equal(allBlocks[1].content.text, 'Agenda');
    assert.equal(allBlocks[2].content.text, 'Follow up');

    // 2. New page when page_id is omitted
    const appliedNew = await applyTemplate(
      tpl.id,
      { title: 'Standup 2026-12-06', actor: 'u' },
      db
    );
    assert.notEqual(appliedNew.page.id, tpl.id);
    assert.equal(appliedNew.page.is_template, false);
    assert.equal(appliedNew.page.title, 'Standup 2026-12-06');
    assert.equal(appliedNew.blocks.length, 2);
  });

  it('listReminders filters completed/date bounds and sorts by due_at ascending with nulls last', async () => {
    const { db } = createFakeDb();
    const activePage = await createPage({ title: 'Tasks', actor: 'u' }, db);
    const archivedPage = await createPage({ title: 'Archived Tasks', actor: 'u' }, db);

    await addBlocks(
      activePage.id,
      [
        { type: 'reminder', content: { title: 'No date', due_at: null, completed: false } },
        { type: 'reminder', content: { title: 'Later', due_at: '2026-12-20T10:00:00Z', completed: false } },
        { type: 'reminder', content: { title: 'Done', due_at: '2026-12-07T09:00:00Z', completed: true } },
        { type: 'reminder', content: { title: 'Soon', due_at: '2026-12-08T09:00:00Z', completed: false } },
      ],
      'u',
      db
    );
    await addBlocks(
      archivedPage.id,
      [{ type: 'reminder', content: { title: 'Hidden', due_at: '2026-12-07T08:00:00Z', completed: false } }],
      'u',
      db
    );
    await updatePage(archivedPage.id, { archived: true }, db);

    const openReminders = await listReminders({ completed: false }, db);
    assert.deepEqual(
      openReminders.map((r) => r.content.title),
      ['Soon', 'Later', 'No date']
    );
    assert.equal(openReminders[0].page_title, 'Tasks');

    const bounded = await listReminders(
      { completed: false, after: '2026-12-08T00:00:00Z', before: '2026-12-15T00:00:00Z' },
      db
    );
    assert.deepEqual(
      bounded.map((r) => r.content.title),
      ['Soon']
    );
  });

  it('searchWorkspace finds matching non-archived pages, blocks, and files case-insensitively', async () => {
    const { db, tables } = createFakeDb();
    const p1 = await createPage({ title: 'Architecture Roadmap', actor: 'u' }, db);
    const p2 = await createPage({ title: 'Groceries', actor: 'u' }, db);
    const archived = await createPage({ title: 'Roadmap Archive', actor: 'u' }, db);

    await addBlocks(
      p2.id,
      [
        { type: 'paragraph', content: { text: 'Review ARCHITECTURE doc' } },
        { type: 'paragraph', content: { text: 'Buy apples' } },
      ],
      'u',
      db
    );
    await addBlocks(
      archived.id,
      [{ type: 'paragraph', content: { text: 'Archived architecture note' } }],
      'u',
      db
    );
    await updatePage(archived.id, { archived: true }, db);

    tables.files.push(
      {
        id: 'f-match',
        page_id: p1.id,
        block_id: null,
        name: 'System-Architecture.pdf',
        mime_type: 'application/pdf',
        size_bytes: 500,
        storage_path: 'p1/sys.pdf',
        created_by: 'u',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: 'f-other',
        page_id: p2.id,
        block_id: null,
        name: 'receipt.png',
        mime_type: 'image/png',
        size_bytes: 100,
        storage_path: 'p2/r.png',
        created_by: 'u',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
    );

    const res = await searchWorkspace('architecture', db);
    assert.deepEqual(
      res.pages.map((p) => p.id),
      [p1.id]
    );
    assert.equal(res.blocks.length, 1);
    assert.equal(res.blocks[0].content.text, 'Review ARCHITECTURE doc');
    assert.deepEqual(
      res.files.map((f) => f.id),
      ['f-match']
    );
  });

  it('addBlocks auto-links unlinked files and getPageWithBlocks hydrates files referenced by file blocks', async () => {
    const { db, tables } = createFakeDb();
    const page = await createPage({ title: 'Imported Assets', actor: 'u' }, db);

    tables.files.push({
      id: 'imported-file-1',
      page_id: null,
      block_id: null,
      name: 'deck.pdf',
      mime_type: 'application/pdf',
      size_bytes: 128,
      storage_path: 'abc/deck.pdf',
      created_by: 'u',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    const added = await addBlocks(
      page.id,
      [{ type: 'file', content: { file_id: 'imported-file-1' } }],
      'u',
      db
    );
    assert.equal(tables.files[0].page_id, page.id);
    assert.equal(tables.files[0].block_id, added[0].id);

    // Even if page_id was null (legacy import), getPageWithBlocks still loads referenced file metadata
    tables.files.push({
      id: 'legacy-null-file',
      page_id: null,
      block_id: null,
      name: 'logo.svg',
      mime_type: 'image/svg+xml',
      size_bytes: 64,
      storage_path: 'def/logo.svg',
      created_by: 'u',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    tables.blocks.push({
      id: 'legacy-block-1',
      page_id: page.id,
      type: 'file',
      position: 1,
      content: { file_id: 'legacy-null-file' },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    const loaded = await getPageWithBlocks(page.id, db);
    assert.deepEqual(
      loaded.files.map((f) => f.id).sort(),
      ['imported-file-1', 'legacy-null-file']
    );
  });
});

describe('workspace service: rich_text & batchSaveBlocks', () => {
  it('honours matching rich_text, drops mismatched/plain rich_text, and resets on content-only update', async () => {
    const { db } = createFakeDb();
    const page = await createPage({ title: 'Rich Page', actor: 'u' }, db);
    const boldSpan = {
      text: 'Hello',
      annotations: { bold: true, italic: false, underline: false, strikethrough: false, code: false, color: 'default' },
    };
    const plainSpan = {
      text: ' world',
      annotations: { bold: false, italic: false, underline: false, strikethrough: false, code: false, color: 'default' },
    };

    const [b1, b2, b3] = await addBlocks(
      page.id,
      [
        { type: 'paragraph', content: { text: 'Hello world' }, rich_text: [boldSpan, plainSpan] },
        { type: 'paragraph', content: { text: 'Different' }, rich_text: [boldSpan] },
        { type: 'paragraph', content: { text: 'Plain' }, rich_text: [{ ...plainSpan, text: 'Plain' }] },
      ],
      'u',
      db
    );

    assert.equal(b1.rich_text?.length, 2);
    assert.equal(b1.rich_text?.[0].annotations.bold, true);
    assert.equal('rich_text' in b2, false);
    assert.equal('rich_text' in b3, false);

    // Updating content without rich_text resets rich_text to null (omitted on output)
    const afterAgentEdit = await updateBlock(b1.id, { content: { text: 'Agent edited' } }, db);
    assert.equal('rich_text' in afterAgentEdit, false);

    // Updating with matching rich_text restores formatted spans
    const afterFormat = await updateBlock(
      b1.id,
      {
        content: { text: 'Hello' },
        rich_text: [boldSpan],
      },
      db
    );
    assert.equal(afterFormat.rich_text?.length, 1);
    assert.equal(afterFormat.rich_text?.[0].text, 'Hello');
  });

  it('batchSaveBlocks applies delete, create with client id, update, and fractional reorder', async () => {
    const { db } = createFakeDb();
    const page = await createPage({ title: 'Batch Page', actor: 'u' }, db);
    const [b1, b2] = await addBlocks(
      page.id,
      [
        { type: 'paragraph', content: { text: 'First' }, position: 0 },
        { type: 'paragraph', content: { text: 'Second' }, position: 1 },
      ],
      'u',
      db
    );

    const clientCreatedId = crypto.randomUUID();
    const result = await batchSaveBlocks(
      page.id,
      {
        delete: [b2.id],
        create: [
          {
            id: clientCreatedId,
            type: 'heading_2',
            content: { text: 'Inserted' },
            position: 0.5,
          },
        ],
        update: [
          {
            id: b1.id,
            content: { text: 'First updated' },
          },
        ],
        reorder: [{ id: clientCreatedId, position: -1 }],
      },
      'u',
      db
    );

    assert.deepEqual(
      result.map((b) => ({ id: b.id, type: b.type, text: b.content.text, position: b.position })),
      [
        { id: clientCreatedId, type: 'heading_2', text: 'Inserted', position: -1 },
        { id: b1.id, type: 'paragraph', text: 'First updated', position: 0 },
      ]
    );
  });
});
