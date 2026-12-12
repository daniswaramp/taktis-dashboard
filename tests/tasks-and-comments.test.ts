import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createTask, deleteTask, listTasks, updateTask } from '../src/lib/tasks';
import { createComment, deleteComment, listComments, resolveComment } from '../src/lib/comments';
import { createPage, duplicatePage, listBacklinks, addBlocks, type WorkspaceDb } from '../src/lib/workspace';
import { handleMcpHttpPost } from '../src/lib/mcp';
import type { AuthContext, Block, Page, PageComment, WorkspaceTask } from '../src/lib/types';

function createFakeDb(): {
  db: WorkspaceDb;
  tables: {
    pages: Page[];
    blocks: Block[];
    files: Record<string, unknown>[];
    workspace_tasks: WorkspaceTask[];
    page_comments: PageComment[];
    allowed_emails: Array<{ email: string }>;
  };
} {
  const tables = {
    pages: [] as Page[],
    blocks: [] as Block[],
    files: [] as Record<string, unknown>[],
    workspace_tasks: [] as WorkspaceTask[],
    page_comments: [] as PageComment[],
    allowed_emails: [{ email: 'pemilik@taktis.id' }],
  };

  function makeBuilder(tableName: keyof typeof tables) {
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
          const row = {
            id: crypto.randomUUID(),
            created_at: now,
            updated_at: now,
            ...structuredClone(item),
          };
          table.push(row);
          return structuredClone(row);
        });
      } else if (op === 'update') {
        const patch = payload as Record<string, unknown>;
        for (const row of table) {
          if (filters.every((fn) => fn(row))) {
            Object.assign(row, structuredClone(patch), { updated_at: now });
            resultRows.push(structuredClone(row));
          }
        }
      } else if (op === 'delete') {
        const kept: Array<Record<string, unknown>> = [];
        for (const row of table) {
          if (filters.every((fn) => fn(row))) resultRows.push(structuredClone(row));
          else kept.push(row);
        }
        table.splice(0, table.length, ...kept);
      } else {
        resultRows = table.filter((row) => filters.every((fn) => fn(row))).map((r) => structuredClone(r));
        if (orders.length > 0) {
          resultRows.sort((a, b) => {
            for (const o of orders) {
              const av = a[o.column];
              const bv = b[o.column];
              if (av === bv) continue;
              if (av === null || av === undefined) return 1;
              if (bv === null || bv === undefined) return -1;
              const cmp = av < bv ? -1 : 1;
              return o.ascending ? cmp : -cmp;
            }
            return 0;
          });
        }
      }

      if (mode === 'single') return { data: resultRows[0] ?? null, error: null };
      if (mode === 'maybeSingle') return { data: resultRows[0] ?? null, error: null };
      return { data: resultRows, error: null };
    };

    const builder = {
      select() {
        return builder;
      },
      insert(values: unknown) {
        op = 'insert';
        payload = values;
        return builder;
      },
      update(values: unknown) {
        op = 'update';
        payload = values;
        return builder;
      },
      delete() {
        op = 'delete';
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      in(col: string, vals: unknown[]) {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orders.push({ column: col, ascending: opts?.ascending ?? true });
        return builder;
      },
      single: () => execute('single'),
      maybeSingle: () => execute('maybeSingle'),
      then<TResult1 = unknown, TResult2 = never>(
        onfulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null,
        onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
      ) {
        return execute('many').then(onfulfilled, onrejected);
      },
    };

    return builder;
  }

  return {
    db: { from: (t: string) => makeBuilder(t as keyof typeof tables) } as unknown as WorkspaceDb,
    tables,
  };
}

const AUTH: AuthContext = {
  kind: 'user',
  actor: 'pemilik@taktis.id',
};

describe('workspace_tasks service', () => {
  it('creates, filters, updates, and deletes tasks independently of pages', async () => {
    const { db } = createFakeDb();
    const t1 = await createTask(
      {
        title: 'Launch campaign',
        status: 'todo',
        priority: 'high',
        due_date: '2026-12-20',
        tags: ['marketing'],
        actor: 'pemilik@taktis.id',
      },
      db
    );
    const t2 = await createTask(
      {
        title: 'Review budget',
        status: 'in_progress',
        priority: 'medium',
        assignee_email: 'rina@taktis.id',
        due_date: '2026-12-15',
        actor: 'pemilik@taktis.id',
      },
      db
    );

    assert.equal((await listTasks({}, db)).length, 2);
    assert.deepEqual(
      (await listTasks({ status: 'in_progress' }, db)).map((t) => t.id),
      [t2.id]
    );
    assert.deepEqual(
      (await listTasks({ q: 'campaign' }, db)).map((t) => t.id),
      [t1.id]
    );

    const moved = await updateTask(t1.id, { status: 'done', actor: 'pemilik@taktis.id' }, db);
    assert.equal(moved.status, 'done');

    await deleteTask(t2.id, db);
    assert.equal((await listTasks({}, db)).length, 1);
  });
});

describe('page comments, duplicatePage & backlinks', () => {
  it('creates, resolves, filters, and deletes comments', async () => {
    const { db } = createFakeDb();
    const page = await createPage({ title: 'Spec', actor: 'pemilik@taktis.id' }, db);

    const c1 = await createComment(
      { page_id: page.id, body: 'Check timeline', author_email: 'pemilik@taktis.id' },
      db
    );
    assert.equal(c1.resolved_at, null);

    const resolved = await resolveComment(c1.id, true, db);
    assert.ok(resolved.resolved_at);

    assert.equal((await listComments(page.id, { includeResolved: false }, db)).length, 0);
    assert.equal((await listComments(page.id, { includeResolved: true }, db)).length, 1);

    await deleteComment(c1.id, db);
    assert.equal((await listComments(page.id, {}, db)).length, 0);
  });

  it('duplicates a page with blocks and discovers backlinks', async () => {
    const { db } = createFakeDb();
    const target = await createPage({ title: 'Laporan Mingguan', actor: 'pemilik@taktis.id' }, db);
    const source = await createPage({ title: 'Roadmap', actor: 'pemilik@taktis.id' }, db);

    await addBlocks(
      source.id,
      [{ type: 'child_page', content: { child_page_id: target.id } }],
      'pemilik@taktis.id',
      db
    );

    const backlinks = await listBacklinks(target.id, db);
    assert.equal(backlinks.length, 1);
    assert.equal(backlinks[0].page_id, source.id);

    const dup = await duplicatePage(source.id, 'pemilik@taktis.id', db);
    assert.equal(dup.page.title, 'Roadmap (Copy)');
    assert.equal(dup.blocks.length, 1);
  });
});

describe('MCP tasks & comments routes', () => {
  it('exposes list_tasks, create_task, list_comments across all 3 MCP endpoints', async () => {
    for (const path of ['/api/mcp', '/mcp', '/api/mcp/gemini']) {
      const res = await handleMcpHttpPost(
        new Request(`http://localhost${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
        }),
        {
          authenticate: async () => AUTH,
          toolProfile: path.endsWith('/gemini') ? 'gemini' : undefined,
        }
      );
      assert.equal(res.status, 200);
      const data = (await res.json()) as { result: { tools: Array<{ name: string }> } };
      const names = new Set(data.result.tools.map((t) => t.name));
      for (const expected of [
        'list_tasks',
        'create_task',
        'update_task',
        'delete_task',
        'list_comments',
        'create_comment',
        'resolve_comment',
        'delete_comment',
      ]) {
        assert.ok(names.has(expected), `${path} missing ${expected}`);
      }
    }
  });
});
