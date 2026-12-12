import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPageTree,
  flattenVisible,
  getAncestorIds,
  getAncestors,
  getPagePath,
  treeDepth,
} from '../src/lib/page-tree';
import type { Page } from '../src/lib/types';

function page(id: string, parent: string | null, position = 0, extra: Partial<Page> = {}): Page {
  return {
    id,
    parent_id: parent,
    title: `Page ${id}`,
    icon: null,
    is_template: false,
    archived: false,
    position,
    created_by: null,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    ...extra,
  };
}

describe('buildPageTree', () => {
  it('nests pages to any depth (7 levels) and orders siblings by position', () => {
    const pages = [
      page('b', null, 2),
      page('a', null, 1),
      ...['a1', 'a2', 'a3', 'a4', 'a5', 'a6'].map((id, i, arr) => page(id, i === 0 ? 'a' : arr[i - 1], 0)),
      page('a1-late', 'a', 5),
      page('a1-early', 'a', -1),
    ];
    const { roots } = buildPageTree(pages);
    assert.deepEqual(roots.map((r) => r.page.id), ['a', 'b']);
    assert.deepEqual(roots[0].children.map((c) => c.page.id), ['a1-early', 'a1', 'a1-late']);
    assert.equal(treeDepth(roots[0]), 7);
  });

  it('leaves out templates and trashed pages, and promotes pages whose parent is gone', () => {
    const { roots, nodes } = buildPageTree([
      page('root', null),
      page('tpl', null, 1, { is_template: true }),
      page('trashed', 'root', 0, { archived: true }),
      page('orphan', 'trashed', 2),
    ]);
    assert.deepEqual(roots.map((r) => r.page.id), ['root', 'orphan']);
    assert.ok(!nodes.has('tpl') && !nodes.has('trashed'));
  });

  it('hides database items and their descendants from the sidebar but keeps them in nodes', () => {
    const { roots, nodes } = buildPageTree([
      page('db', null, 0, { is_database: true }),
      page('item', 'db'),
      page('item-sub', 'item'),
    ]);
    assert.equal(roots.length, 1);
    assert.equal(roots[0].children.length, 0);
    assert.ok(nodes.has('item') && nodes.has('item-sub'));
  });

  it('survives corrupt parent cycles without looping', () => {
    const { roots } = buildPageTree([page('x', 'y'), page('y', 'x'), page('self', 'self')]);
    assert.deepEqual(roots.map((r) => r.page.id), ['self']);
  });
});

describe('ancestor helpers', () => {
  const pages = [
    page('a', null, 0, { title: 'Proyek Klien' }),
    page('b', 'a', 0, { title: 'Kampanye Q1' }),
    page('c', 'b', 0, { title: 'Brief Kreatif' }),
  ];

  it('returns ancestors top-down, path text and ids', () => {
    assert.deepEqual(getAncestors(pages, 'c').map((p) => p.id), ['a', 'b']);
    assert.equal(getPagePath(pages, 'c'), 'Proyek Klien / Kampanye Q1');
    assert.equal(getPagePath(pages, 'a'), '');
    assert.deepEqual(getAncestorIds(pages, 'b'), ['a']);
    assert.deepEqual(getAncestors(pages, 'missing'), []);
  });

  it('does not loop on cyclic data', () => {
    const cyc = [page('x', 'y'), page('y', 'x')];
    assert.equal(getAncestors(cyc, 'x').length, 1);
  });

  it('flattenVisible lists only rows under expanded nodes', () => {
    const { roots } = buildPageTree(pages);
    assert.deepEqual(flattenVisible(roots, new Set()).map((n) => n.page.id), ['a']);
    assert.deepEqual(flattenVisible(roots, new Set(['a', 'b'])).map((n) => n.page.id), ['a', 'b', 'c']);
  });
});

describe('relative time and activity wording', () => {
  it('formats the compact "Edited Xm ago" text', async () => {
    const { formatRelativeTimeShort } = await import('../src/lib/relative-time');
    const now = new Date('2026-12-11T12:00:00.000Z');
    assert.equal(formatRelativeTimeShort('2026-12-11T11:59:40.000Z', now), 'just now');
    assert.equal(formatRelativeTimeShort('2026-12-11T11:55:00.000Z', now), '5m ago');
    assert.equal(formatRelativeTimeShort('2026-12-11T09:00:00.000Z', now), '3h ago');
    assert.equal(formatRelativeTimeShort('2026-12-07T12:00:00.000Z', now), '4d ago');
    assert.equal(formatRelativeTimeShort('2026-11-20T12:00:00.000Z', now), '3w ago');
    assert.equal(formatRelativeTimeShort('2026-12-12T12:00:00.000Z', now), 'just now');
    assert.equal(formatRelativeTimeShort('nope', now), '');
  });

  it('describes known activity actions and falls back to the raw action', async () => {
    const { describeActivity } = await import('../src/lib/activity');
    assert.equal(describeActivity({ action: 'trash_page', diff: {} }), 'moved this page to Trash');
    assert.equal(describeActivity({ action: 'move_page', diff: {} }, '"Brief"'), 'moved "Brief"');
    assert.equal(describeActivity({ action: 'some_new_action', diff: {} }), 'some new action');
  });
});
