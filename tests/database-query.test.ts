import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import { createDefaultProjectDatabaseSchema } from '../src/lib/types';
import {
  createDatabaseItem,
  createPage,
  listActivity,
  listReminders,
  queryDatabaseItems,
  updatePageProperties,
  type WorkspaceDb,
} from '../src/lib/workspace';

function createMockDb(): WorkspaceDb {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    pages: [],
    blocks: [],
    files: [],
    database_views: [],
    activity_log: [],
  };

  return {
    from(table: string) {
      const rows = tables[table] ?? (tables[table] = []);
      let mode: 'select' | 'insert' | 'update' | 'delete' = 'select';
      let insertData: Array<Record<string, unknown>> = [];
      let updateData: Record<string, unknown> = {};
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let orderBy: { col: string; asc: boolean } | null = null;
      let wantSingle = false;
      let wantMaybeSingle = false;

      const exec = () => {
        if (mode === 'insert') {
          const inserted = insertData.map((d) => ({
            id: d.id ?? crypto.randomUUID(),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...d,
          }));
          rows.push(...inserted);
          return { data: wantSingle || wantMaybeSingle ? inserted[0] ?? null : inserted, error: null };
        }

        const matched = rows.filter((r) => filters.every((f) => f(r)));
        if (mode === 'update') {
          for (const r of matched) {
            Object.assign(r, updateData, { updated_at: new Date().toISOString() });
          }
          return { data: wantSingle || wantMaybeSingle ? matched[0] ?? null : matched, error: null };
        }
        if (mode === 'delete') {
          for (const m of matched) {
            const idx = rows.indexOf(m);
            if (idx >= 0) rows.splice(idx, 1);
          }
          return { data: matched, error: null };
        }

        let res = [...matched];
        if (orderBy) {
          const { col, asc } = orderBy;
          // Ties (e.g. rows inserted within the same millisecond) fall back to
          // insertion order so results are deterministic.
          const order = new Map(rows.map((r, i) => [r, i]));
          res.sort((a, b) => {
            const av = a[col] as string | number;
            const bv = b[col] as string | number;
            const cmp = av === bv ? (order.get(a) ?? 0) - (order.get(b) ?? 0) : av > bv ? 1 : -1;
            return cmp * (asc ? 1 : -1);
          });
        }
        if (wantSingle || wantMaybeSingle) {
          return { data: res[0] ?? null, error: null };
        }
        return { data: res, error: null };
      };

      const builder = {
        select() {
          return builder;
        },
        insert(values: Record<string, unknown> | Array<Record<string, unknown>>) {
          mode = 'insert';
          insertData = Array.isArray(values) ? values : [values];
          return builder;
        },
        update(values: Record<string, unknown>) {
          mode = 'update';
          updateData = values;
          return builder;
        },
        delete() {
          mode = 'delete';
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
          orderBy = { col, asc: opts?.ascending ?? true };
          return builder;
        },
        single() {
          wantSingle = true;
          return Promise.resolve(exec());
        },
        maybeSingle() {
          wantMaybeSingle = true;
          return Promise.resolve(exec());
        },
        then<TResult1 = unknown, TResult2 = never>(
          onfulfilled?: ((value: { data: unknown; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
        ) {
          return Promise.resolve(exec()).then(onfulfilled, onrejected);
        },
      };

      return builder as unknown as ReturnType<WorkspaceDb['from']>;
    },
  };
}

describe('database queries, property updates, and unified reminders', () => {
  it('filters, sorts, updates properties with activity log, and surfaces due_date in reminders', async () => {
    const db = createMockDb();
    const database = await createPage(
      {
        title: 'TAKTIS Projects',
        is_database: true,
        database_schema: createDefaultProjectDatabaseSchema(),
        actor: 'danis@taktis.id',
      },
      db
    );

    const item1 = await createDatabaseItem(
      database.id,
      {
        title: 'Build Warehouse Panel',
        properties: { status: 'in_progress', priority: 'high', due_date: '2026-12-10' },
        actor: 'danis@taktis.id',
      },
      db
    );

    await createDatabaseItem(
      database.id,
      {
        title: 'Write Docs',
        properties: { status: 'done', priority: 'low', due_date: '2026-12-08' },
        actor: 'agent:claude',
      },
      db
    );

    const filtered = await queryDatabaseItems(
      database.id,
      { filters: [{ property_id: 'status', operator: 'equals', value: 'in_progress' }] },
      db
    );
    assert.equal(filtered.items.length, 1);
    assert.equal(filtered.items[0].title, 'Build Warehouse Panel');

    const updated = await updatePageProperties(
      item1.page.id,
      { status: 'done' },
      'agent:claude',
      db
    );
    assert.equal(updated.properties?.status, 'done');
    assert.equal(updated.updated_by, 'agent:claude');

    const activity = await listActivity({ entity_id: item1.page.id }, db);
    assert.equal(activity.length, 2);
    assert.equal(activity[0].actor, 'agent:claude');

    const reminders = await listReminders({ completed: true }, db);
    assert.equal(reminders.length, 2);
    assert.ok(reminders.some((r) => r.page_title === 'Build Warehouse Panel'));
  });
});
