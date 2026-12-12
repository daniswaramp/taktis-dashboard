import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractMentionedEmails, splitCommentMentions } from '../src/lib/mentions';
import { createComment } from '../src/lib/comments';
import { deleteActivities, deleteActivity, updateBlock } from '../src/lib/workspace';
import { HttpError } from '../src/lib/types';

type Row = Record<string, unknown>;

function createFakeDb(seed: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = {
    pages: [],
    blocks: [],
    allowed_emails: [],
    activity_log: [],
    page_comments: [],
    ...Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, v.map((r) => structuredClone(r))])),
  };
  let seq = 0;

  return {
    tables,
    from(table: string) {
      if (!tables[table]) tables[table] = [];
      let filters: Array<(row: Row) => boolean> = [];
      let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
      let payload: unknown = null;
      let wantSingle = false;
      let wantMaybeSingle = false;

      const exec = (): { data: unknown; error: null } => {
        const rows = tables[table];
        if (op === 'insert') {
          const items = (Array.isArray(payload) ? payload : [payload]) as Row[];
          const inserted = items.map((item) => {
            const copy = {
              id: (item.id as string) ?? `row-${++seq}`,
              created_at: (item.created_at as string) ?? '2026-12-12T12:00:00.000Z',
              updated_at: (item.updated_at as string) ?? '2026-12-12T12:00:00.000Z',
              ...structuredClone(item),
            };
            rows.push(copy);
            return copy;
          });
          return { data: wantSingle ? inserted[0] : inserted, error: null };
        }
        if (op === 'update') {
          const updated: Row[] = [];
          for (let i = 0; i < rows.length; i++) {
            if (filters.every((f) => f(rows[i]))) {
              rows[i] = { ...rows[i], ...(payload as Row) };
              updated.push(rows[i]);
            }
          }
          return { data: wantSingle ? updated[0] ?? null : updated, error: null };
        }
        if (op === 'delete') {
          tables[table] = rows.filter((r) => !filters.every((f) => f(r)));
          return { data: [], error: null };
        }
        const matched = rows.filter((r) => filters.every((f) => f(r)));
        if (wantMaybeSingle || wantSingle) {
          return { data: matched[0] ?? null, error: null };
        }
        return { data: matched, error: null };
      };

      const builder: Record<string, unknown> = {
        select() { return builder; },
        insert(v: unknown) { op = 'insert'; payload = v; return builder; },
        update(v: unknown) { op = 'update'; payload = v; return builder; },
        delete() { op = 'delete'; return builder; },
        eq(col: string, val: unknown) { filters.push((r) => r[col] === val); return builder; },
        in(col: string, vals: unknown[]) { filters.push((r) => vals.includes(r[col])); return builder; },
        order() { return builder; },
        single() { wantSingle = true; return Promise.resolve(exec()); },
        maybeSingle() { wantMaybeSingle = true; return Promise.resolve(exec()); },
        then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) {
          return Promise.resolve(exec()).then(resolve, reject);
        },
      };
      return builder;
    },
  };
}

describe('@user mentions and Inbox notifications', () => {
  const members = ['rina.sari@taktis.id', 'budi@taktis.id', 'pemilik@taktis.id'];

  it('extracts mentions from rich_text mailto links, @DisplayName, @localpart, and @email', () => {
    const richResult = extractMentionedEmails(
      {
        text: 'Halo @Rina Sari tolong cek',
        richText: [
          { text: 'Halo ', annotations: { bold: false, italic: false, underline: false, strikethrough: false, code: false, color: 'default' } },
          { text: '@Rina Sari', href: 'mailto:rina.sari@taktis.id', annotations: { bold: false, italic: false, underline: false, strikethrough: false, code: false, color: 'default' } },
          { text: ' tolong cek', annotations: { bold: false, italic: false, underline: false, strikethrough: false, code: false, color: 'default' } },
        ],
      },
      members
    );
    assert.deepEqual(richResult, ['rina.sari@taktis.id']);

    const commentResult = extractMentionedEmails(
      { text: 'CC @Budi and @pemilik@taktis.id please review @Rina Sari' },
      members
    );
    assert.deepEqual(commentResult.sort(), ['budi@taktis.id', 'pemilik@taktis.id', 'rina.sari@taktis.id']);
  });

  it('splits comment text into plain segments and highlighted @mention segments', () => {
    const segments = splitCommentMentions('Hey @Rina Sari check with @budi@taktis.id!', members);
    assert.equal(segments.length, 5);
    assert.deepEqual(segments[1], { text: '@Rina Sari', email: 'rina.sari@taktis.id' });
    assert.deepEqual(segments[3], { text: '@budi@taktis.id', email: 'budi@taktis.id' });
  });

  it('logs mention_in_comment to activity_log when creating a comment mentioning teammates', async () => {
    const db = createFakeDb({
      pages: [{ id: 'p1', title: 'Roadmap', archived: false }],
      allowed_emails: [{ email: 'rina.sari@taktis.id' }, { email: 'pemilik@taktis.id' }],
    });

    await createComment(
      {
        page_id: 'p1',
        body: 'Hi @Rina Sari please review this draft',
        author_email: 'pemilik@taktis.id',
      },
      db as never
    );

    assert.equal(db.tables.page_comments.length, 1);
    assert.equal(db.tables.activity_log.length, 1);
    assert.equal(db.tables.activity_log[0].action, 'mention_in_comment');
    assert.equal(
      (db.tables.activity_log[0].diff as { mentioned_email?: string }).mentioned_email,
      'rina.sari@taktis.id'
    );
  });

  it('logs mention_in_page only for newly added mentions on block updates (no duplicates)', async () => {
    const db = createFakeDb({
      pages: [{ id: 'p1', title: 'Campaign', archived: false }],
      blocks: [
        {
          id: 'b1',
          page_id: 'p1',
          type: 'paragraph',
          position: 0,
          content: { text: 'Assigned to @Rina Sari' },
          rich_text: null,
        },
      ],
      allowed_emails: [{ email: 'rina.sari@taktis.id' }, { email: 'budi@taktis.id' }],
    });

    // Editing punctuation without adding a new mention should not create a notification
    await updateBlock(
      'b1',
      { content: { text: 'Assigned to @Rina Sari!' } },
      db as never,
      'pemilik@taktis.id'
    );
    assert.equal(db.tables.activity_log.length, 0);

    // Adding @Budi should notify ONLY budi@taktis.id
    await updateBlock(
      'b1',
      { content: { text: 'Assigned to @Rina Sari and @Budi' } },
      db as never,
      'pemilik@taktis.id'
    );
    assert.equal(db.tables.activity_log.length, 1);
    assert.equal(db.tables.activity_log[0].action, 'mention_in_page');
    assert.equal(
      (db.tables.activity_log[0].diff as { mentioned_email?: string }).mentioned_email,
      'budi@taktis.id'
    );
  });

  it('deletes single and bulk Inbox activity entries cleanly', async () => {
    const db = createFakeDb({
      activity_log: [
        { id: 'a1', entity_id: 'p1', action: 'mention_in_comment' },
        { id: 'a2', entity_id: 'p1', action: 'mention_in_page' },
        { id: 'a3', entity_id: 'p1', action: 'move_page' },
      ],
    });

    await deleteActivity('a1', db as never);
    assert.deepEqual(db.tables.activity_log.map((r) => r.id), ['a2', 'a3']);

    await assert.rejects(
      () => deleteActivity('missing-id', db as never),
      (err: unknown) => err instanceof HttpError && err.status === 404
    );

    const count = await deleteActivities(['a2', 'a3'], db as never);
    assert.equal(count, 2);
    assert.equal(db.tables.activity_log.length, 0);
  });
});
