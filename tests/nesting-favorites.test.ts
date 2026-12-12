import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  createPage,
  createPagesBulk,
  deletePage,
  listActivity,
  listFavoritePages,
  listPages,
  movePage,
  setPageFavorite,
  updatePage,
  type WorkspaceDb,
} from '../src/lib/workspace';
import { MCP_TOOLS, handleMcpHttpPost, handleMcpRequest, type McpServices } from '../src/lib/mcp';
import { GET as getFavoritesRoute } from '../src/app/api/v1/favorites/route';
import { PATCH as patchPageRoute } from '../src/app/api/v1/pages/[id]/route';
import { GET as getOpenApi } from '../src/app/api/v1/openapi.json/route';
import { HttpError, type AuthContext, type Page } from '../src/lib/types';

type Row = Record<string, unknown>;

/** Minimal in-memory Supabase stand-in covering what the page tree services touch. */
function createFakeDb(): { db: WorkspaceDb; tables: Record<string, Row[]> } {
  const tables: Record<string, Row[]> = { pages: [], blocks: [], files: [], database_views: [], activity_log: [] };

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
                  favorited_at: null,
                  favorited_by: null,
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
            table[i] = { ...table[i], ...structuredClone(payload as Row) };
            rows.push(structuredClone(table[i]));
          }
        }
      } else if (op === 'delete') {
        tables[name] = table.filter((row) => !filters.every((f) => f(row)));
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
      insert: (rows: unknown) => {
        op = 'insert';
        payload = rows;
        return builder;
      },
      update: (patch: unknown) => {
        op = 'update';
        payload = patch;
        return builder;
      },
      delete: () => {
        op = 'delete';
        return builder;
      },
      eq: (col: string, val: unknown) => {
        filters.push((row) => row[col] === val);
        return builder;
      },
      in: (col: string, vals: unknown[]) => {
        filters.push((row) => vals.includes(row[col]));
        return builder;
      },
      order: (column: string, opts?: { ascending?: boolean }) => {
        orders.push({ column, ascending: opts?.ascending ?? true });
        return builder;
      },
      single: () => execute('single'),
      maybeSingle: () => execute('maybeSingle'),
      then: (ok: any, fail: any) => execute('many').then(ok, fail),
    };
    return builder;
  }

  return { tables, db: { from: (table: string) => makeBuilder(table) } as unknown as WorkspaceDb };
}

const ACTOR = 'owner@example.com';

async function chain(db: WorkspaceDb, depth: number): Promise<Page[]> {
  const pages: Page[] = [];
  for (let i = 0; i < depth; i++) {
    pages.push(
      await createPage({ title: `Level ${i}`, parent_id: pages[i - 1]?.id ?? null, actor: ACTOR }, db)
    );
  }
  return pages;
}

describe('unlimited page nesting', () => {
  it('createPage accepts parents at any depth (8 levels)', async () => {
    const { db } = createFakeDb();
    const pages = await chain(db, 8);
    assert.equal(pages.length, 8);
    for (let i = 1; i < pages.length; i++) assert.equal(pages[i].parent_id, pages[i - 1].id);
    assert.equal((await listPages({}, db)).length, 8);
  });

  it('createPagesBulk builds a 6-level tree in one call', async () => {
    const { db } = createFakeDb();
    let node: { title: string; children?: unknown[] } = { title: 'L5' };
    for (let i = 4; i >= 0; i--) node = { title: `L${i}`, children: [node] };
    const result = await createPagesBulk([node as never], ACTOR, db);
    assert.equal(result.pages.length, 6);
    assert.equal(result.pages[5].parent_id, result.pages[4].id);
  });

  it('updatePage can nest a page that already has sub-pages under a deep page', async () => {
    const { db } = createFakeDb();
    const deep = await chain(db, 5);
    const root = await createPage({ title: 'Other root', actor: ACTOR }, db);
    await createPage({ title: 'Its child', parent_id: root.id, actor: ACTOR }, db);
    const moved = await updatePage(root.id, { parent_id: deep[4].id }, db);
    assert.equal(moved.parent_id, deep[4].id);
  });
});

describe('movePage and cycle prevention', () => {
  it('moves a subtree deeper and back to the top level, appending after existing siblings', async () => {
    const { db } = createFakeDb();
    const [a, b, c] = await chain(db, 3);
    const target = await createPage({ title: 'Target', actor: ACTOR }, db);
    await createPage({ title: 'Existing child', parent_id: target.id, actor: ACTOR, position: 4 }, db);

    const moved = await movePage(a.id, { parent_id: target.id, actor: ACTOR }, db);
    assert.equal(moved.parent_id, target.id);
    assert.equal(moved.position, 5, 'appended after the highest sibling position');
    // The subtree travels with the page.
    const pages = await listPages({}, db);
    assert.equal(pages.find((p) => p.id === b.id)?.parent_id, a.id);
    assert.equal(pages.find((p) => p.id === c.id)?.parent_id, b.id);

    const top = await movePage(c.id, { parent_id: null, position: 0, actor: ACTOR }, db);
    assert.equal(top.parent_id, null);
    assert.equal(top.position, 0);
  });

  it('rejects moving a page under itself or any descendant with 400 CYCLIC_HIERARCHY', async () => {
    const { db } = createFakeDb();
    const pages = await chain(db, 6);
    for (const target of [pages[0], pages[1], pages[5]]) {
      await assert.rejects(
        () => movePage(pages[0].id, { parent_id: target.id, actor: ACTOR }, db),
        (err: unknown) => err instanceof HttpError && err.status === 400 && err.code === 'CYCLIC_HIERARCHY',
        `moving level 0 under level ${pages.indexOf(target)} must fail`
      );
    }
    // A middle page cannot go under its own grandchild either.
    await assert.rejects(
      () => updatePage(pages[2].id, { parent_id: pages[4].id }, db),
      (err: unknown) => err instanceof HttpError && err.code === 'CYCLIC_HIERARCHY'
    );
    // Sideways moves are still fine.
    const moved = await movePage(pages[5].id, { parent_id: pages[0].id, actor: ACTOR }, db);
    assert.equal(moved.parent_id, pages[0].id);
  });

  it('rejects trashed or missing parents and records moves in the activity log', async () => {
    const { db } = createFakeDb();
    const [a, b] = await chain(db, 2);
    const other = await createPage({ title: 'Other', actor: ACTOR }, db);
    await deletePage(other.id, db, ACTOR);
    await assert.rejects(
      () => movePage(b.id, { parent_id: other.id, actor: ACTOR }, db),
      (err: unknown) => err instanceof HttpError && err.status === 409
    );
    await assert.rejects(
      () => movePage(b.id, { parent_id: 'missing', actor: ACTOR }, db),
      (err: unknown) => err instanceof HttpError && err.status === 404
    );
    await movePage(b.id, { parent_id: null, actor: ACTOR }, db);
    const log = await listActivity({ entity_id: b.id }, db);
    assert.deepEqual(
      log.map((e) => e.action),
      ['move_page']
    );
    assert.equal(a.parent_id, null);
  });
});

describe('favorites service', () => {
  it('stars, keeps the original timestamp when starred twice, and un-stars', async () => {
    const { db, tables } = createFakeDb();
    const page = await createPage({ title: 'Roadmap', actor: ACTOR }, db);

    const first = await setPageFavorite(page.id, true, ACTOR, db, new Date('2026-12-01T10:00:00.000Z'));
    assert.equal(first.favorited_at, '2026-12-01T10:00:00.000Z');
    assert.equal(first.favorited_by, ACTOR);

    const again = await setPageFavorite(page.id, true, 'someone-else', db, new Date('2026-12-02T10:00:00.000Z'));
    assert.equal(again.favorited_at, '2026-12-01T10:00:00.000Z');
    assert.equal(again.favorited_by, ACTOR);

    const off = await setPageFavorite(page.id, false, ACTOR, db);
    assert.equal(off.favorited_at, null);
    assert.equal(off.favorited_by, null);
    // Un-starring an already un-starred page is a no-op rather than an error.
    assert.equal((await setPageFavorite(page.id, false, ACTOR, db)).favorited_at, null);
    assert.deepEqual(
      tables.activity_log.map((e) => e.action),
      ['favorite_page', 'unfavorite_page']
    );
  });

  it('listFavoritePages is ordered oldest first and skips trashed pages', async () => {
    const { db } = createFakeDb();
    const a = await createPage({ title: 'A', actor: ACTOR }, db);
    const b = await createPage({ title: 'B', actor: ACTOR }, db);
    const c = await createPage({ title: 'C', actor: ACTOR }, db);
    await createPage({ title: 'Not starred', actor: ACTOR }, db);
    await setPageFavorite(b.id, true, ACTOR, db, new Date('2026-12-01T00:00:00.000Z'));
    await setPageFavorite(a.id, true, ACTOR, db, new Date('2026-12-02T00:00:00.000Z'));
    await setPageFavorite(c.id, true, ACTOR, db, new Date('2026-12-03T00:00:00.000Z'));
    assert.deepEqual(
      (await listFavoritePages(db)).map((p) => p.title),
      ['B', 'A', 'C']
    );

    await deletePage(a.id, db, ACTOR);
    assert.deepEqual(
      (await listFavoritePages(db)).map((p) => p.title),
      ['B', 'C']
    );
    await assert.rejects(
      () => setPageFavorite(a.id, true, ACTOR, db),
      (err: unknown) => err instanceof HttpError && err.status === 409 && err.code === 'PAGE_IN_TRASH'
    );
    await assert.rejects(
      () => setPageFavorite('missing', true, ACTOR, db),
      (err: unknown) => err instanceof HttpError && err.status === 404
    );
  });
});

describe('favorites and move: REST contract', () => {
  const bad = { headers: { Authorization: 'Basic abc' } };

  it('requires authentication on GET /favorites and PATCH /pages/{id}', async () => {
    assert.equal((await getFavoritesRoute(new Request('http://localhost/api/v1/favorites', bad))).status, 401);
    const res = await patchPageRoute(
      new Request('http://localhost/api/v1/pages/p1', {
        method: 'PATCH',
        body: JSON.stringify({ is_favorite: true }),
        ...bad,
      }),
      { params: Promise.resolve({ id: 'p1' }) }
    );
    assert.equal(res.status, 401);
  });

  it('documents favorites, is_favorite, favorited_at and unlimited nesting in the OpenAPI spec', async () => {
    const spec = (await (await getOpenApi()).json()) as {
      paths: Record<string, Record<string, { description?: string; requestBody?: unknown }>>;
      components: { schemas: Record<string, { properties: Record<string, unknown> }> };
    };
    assert.ok(spec.paths['/api/v1/favorites'].get);
    const patch = spec.paths['/api/v1/pages/{id}'].patch;
    assert.match(JSON.stringify(patch.requestBody), /is_favorite/);
    assert.match(patch.description ?? '', /unlimited/i);
    assert.match(patch.description ?? '', /CYCLIC_HIERARCHY/);
    assert.ok(spec.components.schemas.Page.properties.favorited_at);
  });
});

const AUTH: AuthContext = { kind: 'api_key', actor: 'claude-desktop', keyId: 'k1' };

function page(overrides: Partial<Page> = {}): Page {
  return {
    id: 'p1',
    parent_id: null,
    title: 'Page',
    icon: null,
    is_template: false,
    archived: false,
    position: 0,
    created_by: null,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

async function call(name: string, args: Record<string, unknown>, services: McpServices) {
  return handleMcpRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    AUTH,
    services
  );
}

function payloadOf(res: Awaited<ReturnType<typeof handleMcpRequest>>): any {
  assert.ok(res && 'result' in res, JSON.stringify(res));
  return JSON.parse((res.result as { content: Array<{ text: string }> }).content[0].text);
}

describe('MCP: move_page, set_favorite, list_favorites', () => {
  it('exposes the three new tools on every endpoint profile', async () => {
    const names = ['move_page', 'set_favorite', 'list_favorites'];
    assert.ok(names.every((n) => MCP_TOOLS.some((t) => t.name === n)));
    for (const [url, toolProfile] of [
      ['http://localhost/api/mcp', undefined],
      ['http://localhost/mcp', undefined],
      ['http://localhost/api/mcp/gemini', 'gemini' as const],
    ] as const) {
      const res = await handleMcpHttpPost(
        new Request(url, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) }),
        { authenticate: async () => AUTH, toolProfile }
      );
      const { result } = (await res.json()) as { result: { tools: Array<{ name: string; inputSchema: { properties: object } }> } };
      for (const n of names) assert.ok(result.tools.some((t) => t.name === n), `${url} lacks ${n}`);
      const move = result.tools.find((t) => t.name === 'move_page');
      assert.ok(Object.keys(move!.inputSchema.properties).includes('parent_id'));
    }
  });

  it('move_page passes parent, position and actor to the service (null = top level)', async () => {
    const seen: unknown[] = [];
    const services: McpServices = {
      movePage: async (id, input) => {
        seen.push([id, input]);
        return page({ id, parent_id: input.parent_id });
      },
    };
    const res = await call('move_page', { page_id: 'p9', parent_id: 'deep-parent', position: 2 }, services);
    assert.equal(payloadOf(res).page.parent_id, 'deep-parent');
    await call('move_page', { page_id: 'p9', parent_id: null }, services);
    assert.deepEqual(seen, [
      ['p9', { parent_id: 'deep-parent', position: 2, actor: 'claude-desktop' }],
      ['p9', { parent_id: null, position: undefined, actor: 'claude-desktop' }],
    ]);
  });

  it('move_page requires parent_id and surfaces cycle errors as invalid params', async () => {
    const missing = await call('move_page', { page_id: 'p1' }, {});
    assert.ok(missing && 'error' in missing);
    assert.equal(missing.error.code, -32602);

    const cycle = await call('move_page', { page_id: 'p1', parent_id: 'child' }, {
      movePage: async () => {
        throw new HttpError(400, 'A page cannot be moved under one of its own sub-pages', 'CYCLIC_HIERARCHY');
      },
    });
    assert.ok(cycle && 'error' in cycle);
    assert.equal(cycle.error.code, -32602);
  });

  it('set_favorite validates arguments and calls the service', async () => {
    const calls: unknown[] = [];
    const services: McpServices = {
      setPageFavorite: async (id, fav, actor) => {
        calls.push([id, fav, actor]);
        return page({ id, favorited_at: fav ? '2026-12-01T00:00:00.000Z' : null });
      },
    };
    const on = payloadOf(await call('set_favorite', { page_id: 'p1', favorite: true }, services));
    assert.equal(on.page.favorited_at, '2026-12-01T00:00:00.000Z');
    const off = payloadOf(await call('set_favorite', { page_id: 'p1', favorite: false }, services));
    assert.equal(off.page.favorited_at, null);
    assert.deepEqual(calls, [
      ['p1', true, 'claude-desktop'],
      ['p1', false, 'claude-desktop'],
    ]);
    for (const args of [{ page_id: 'p1' }, { page_id: 'p1', favorite: 'yes' }, { favorite: true }]) {
      const res = await call('set_favorite', args, services);
      assert.ok(res && 'error' in res, JSON.stringify(args));
      assert.equal(res.error.code, -32602);
    }
  });

  it('list_favorites returns the favorite pages', async () => {
    const res = await call('list_favorites', {}, {
      listFavoritePages: async () => [page({ id: 'f1', favorited_at: '2026-12-01T00:00:00.000Z' })],
    });
    assert.deepEqual(
      payloadOf(res).pages.map((p: Page) => p.id),
      ['f1']
    );
  });
});
