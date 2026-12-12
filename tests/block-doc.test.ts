import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getSchema } from '@tiptap/core';
import { BLOCK_TYPES } from '../src/lib/types';
import {
  blocksToDoc,
  diffBlocks,
  diffDocument,
  docToBlocks,
  getBlockText,
  isEmptyOps,
  normalizeRichText,
  parseInlineMarkdownToSpans,
  richTextToPlain,
  summarizeOps,
  type BlockLike,
  type PMDoc,
  type PMNode,
  type RichTextSpan,
} from '../src/lib/editor/blockDoc';
import { createEditorExtensions } from '../src/lib/editor/extensions';
import { SAMPLE_BLOCKS, span } from '../src/lib/editor/sampleBlocks';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

function seqIds(prefix = 'new') {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

function strip(b: BlockLike) {
  return { id: b.id, type: b.type, content: b.content, rich_text: b.rich_text ?? null };
}

const para = (id: string, text: string): BlockLike => ({ id, type: 'paragraph', content: { text } });

describe('blocksToDoc / docToBlocks', () => {
  it('sample page covers every BlockType', () => {
    const covered = new Set(SAMPLE_BLOCKS.map((b) => b.type));
    for (const t of BLOCK_TYPES) assert.ok(covered.has(t), `sample page is missing ${t}`);
  });

  it('emits one top-level node per block, carrying the block id', () => {
    const doc = blocksToDoc(SAMPLE_BLOCKS);
    assert.equal(doc.type, 'doc');
    assert.equal(doc.content.length, SAMPLE_BLOCKS.length);
    doc.content.forEach((node, i) => assert.equal(node.attrs?.blockId, SAMPLE_BLOCKS[i].id));
  });

  it('round-trips ids, order, types, text and rich_text for every type', () => {
    const back = docToBlocks(blocksToDoc(SAMPLE_BLOCKS));
    assert.deepEqual(
      back.map((b) => b.id),
      SAMPLE_BLOCKS.map((b) => b.id),
    );
    assert.deepEqual(
      back.map((b) => b.type),
      SAMPLE_BLOCKS.map((b) => b.type),
    );
    for (let i = 0; i < back.length; i++) {
      assert.deepEqual(back[i].content, SAMPLE_BLOCKS[i].content, `content of ${SAMPLE_BLOCKS[i].type}`);
      assert.deepEqual(back[i].rich_text, SAMPLE_BLOCKS[i].rich_text ?? null, `rich_text of ${SAMPLE_BLOCKS[i].type}`);
    }
  });

  it('is idempotent: a second trip changes nothing and the diff is empty', () => {
    const once = docToBlocks(blocksToDoc(SAMPLE_BLOCKS));
    const twice = docToBlocks(blocksToDoc(once));
    assert.deepEqual(twice, once);
    assert.ok(isEmptyOps(diffBlocks(SAMPLE_BLOCKS, once)));
  });

  it('plain text equals the concatenated span text (what agents read)', () => {
    const rich = SAMPLE_BLOCKS[1];
    const back = docToBlocks(blocksToDoc(SAMPLE_BLOCKS))[1];
    assert.equal(getBlockText(back), richTextToPlain(back.rich_text));
    assert.equal(getBlockText(back), getBlockText(rich));
    assert.ok(back.rich_text && back.rich_text.length > 1);
  });

  it('preserves annotations: bold, italic, underline, strike, code, color, link', () => {
    const back = docToBlocks(blocksToDoc(SAMPLE_BLOCKS))[1].rich_text as RichTextSpan[];
    const by = (t: string) => back.find((s) => s.text === t);
    assert.equal(by('hangat, praktis, dan percaya diri')?.annotations.bold, true);
    assert.deepEqual(
      [by('jargon teknis')?.annotations.italic, by('jargon teknis')?.annotations.underline],
      [true, true],
    );
    assert.equal(by('catatan')?.annotations.code, true);
    assert.equal(by('dihapus')?.annotations.strikethrough, true);
    assert.equal(by('dihapus')?.annotations.color, 'red_background');
    assert.equal(by('panduan merek')?.href, 'https://example.com/brand');
    assert.equal(by('panduan merek')?.annotations.color, 'blue');
  });

  it('keeps hard breaks as "\\n" in text and in spans', () => {
    const blocks: BlockLike[] = [
      { id: 'a', type: 'paragraph', content: { text: 'one\ntwo' } },
      {
        id: 'b',
        type: 'paragraph',
        content: { text: 'x\ny' },
        rich_text: [span('x\ny', { bold: true })],
      },
    ];
    const back = docToBlocks(blocksToDoc(blocks));
    assert.equal(back[0].content.text, 'one\ntwo');
    assert.deepEqual(back[1].rich_text, [span('x\ny', { bold: true })]);
  });

  it('ignores a stale rich_text whose text no longer matches (agent edited text only)', () => {
    const stale: BlockLike = {
      id: 'a',
      type: 'paragraph',
      content: { text: 'edited by agent' },
      rich_text: [span('old text', { bold: true })],
    };
    const back = docToBlocks(blocksToDoc([stale]))[0];
    assert.equal(back.content.text, 'edited by agent');
    assert.equal(back.rich_text, null);
    assert.equal(normalizeRichText('edited by agent', stale.rich_text), null);
  });

  it('stores null rich_text for plain text', () => {
    const back = docToBlocks(blocksToDoc([{ id: 'a', type: 'paragraph', content: { text: 'hi' }, rich_text: [span('hi')] }]));
    assert.equal(back[0].rich_text, null);
  });

  it('keeps non-text blocks untouched (atom nodes) including nested content', () => {
    const atoms = SAMPLE_BLOCKS.filter((b) => ['kanban', 'reminder', 'file', 'child_page', 'database_view'].includes(b.type));
    assert.equal(atoms.length, 5);
    const doc = blocksToDoc(atoms);
    assert.ok(doc.content.every((n) => n.type === 'atomBlock'));
    const back = docToBlocks(doc);
    atoms.forEach((a, i) => {
      assert.equal(back[i].type, a.type);
      assert.deepEqual(back[i].content, a.content);
      assert.equal(back[i].rich_text, null);
    });
    assert.ok(isEmptyOps(diffBlocks(atoms, back)));
  });

  it('preserves unknown content keys and unknown block types', () => {
    const blocks: BlockLike[] = [
      { id: 'a', type: 'paragraph', content: { text: 'hi', future_flag: { x: 1 } } },
      { id: 'b', type: 'embed', content: { url: 'https://example.com' } },
    ];
    const back = docToBlocks(blocksToDoc(blocks));
    assert.deepEqual(back[0].content, { text: 'hi', future_flag: { x: 1 } });
    assert.equal(back[1].type, 'embed');
    assert.deepEqual(back[1].content, { url: 'https://example.com' });
  });

  it('handles an empty page (editor needs one paragraph) and legacy content without defaults', () => {
    const doc = blocksToDoc([]);
    assert.equal(doc.content.length, 1);
    assert.equal(doc.content[0].type, 'paragraph');
    // todo without `checked` must not diff against its normalized form
    const legacy: BlockLike[] = [{ id: 'a', type: 'todo', content: { text: 'x' } }];
    assert.ok(isEmptyOps(diffBlocks(legacy, docToBlocks(blocksToDoc(legacy)))));
  });

  it('produces docs that are valid for the real TipTap schema (marks in rank order, attrs known)', () => {
    const schema = getSchema(createEditorExtensions());
    const doc = blocksToDoc(SAMPLE_BLOCKS);
    // an extra span with every mark at once exercises the mark ordering rules
    doc.content.push(
      ...blocksToDoc([
        {
          id: 'zz',
          type: 'paragraph',
          content: { text: 'all' },
          rich_text: [
            span('all', {
              bold: true,
              italic: true,
              underline: true,
              strikethrough: true,
              code: true,
              color: 'green',
              href: 'https://example.com',
            }),
          ],
        },
      ]).content,
    );
    const pm = schema.nodeFromJSON(doc);
    pm.check();
    assert.equal(pm.childCount, SAMPLE_BLOCKS.length + 1);
    // and PM -> JSON -> blocks is lossless for the last block
    const last = docToBlocks(pm.toJSON() as PMDoc).at(-1);
    assert.equal(last?.rich_text?.[0].annotations.code, true);
    assert.equal(last?.rich_text?.[0].href, 'https://example.com');
  });
});

describe('diffBlocks: minimal save operations', () => {
  const prev = SAMPLE_BLOCKS;

  it('no changes -> no ops', () => {
    assert.ok(isEmptyOps(diffDocument(prev, blocksToDoc(prev))));
  });

  it('typing in one block updates exactly that block', () => {
    const doc = clone(blocksToDoc(prev));
    doc.content[3].content = [{ type: 'text', text: 'Prioritas utama' }];
    const ops = diffDocument(prev, doc);
    assert.equal(ops.create.length + ops.delete.length, 0);
    assert.equal(ops.reorder, null);
    assert.equal(ops.update.length, 1);
    assert.equal(ops.update[0].id, prev[3].id);
    assert.deepEqual(ops.update[0].patch, { content: { text: 'Prioritas utama' } });
  });

  it('formatting only: patches rich_text, leaves content out', () => {
    const doc = clone(blocksToDoc(prev));
    // make the heading_3 text bold
    doc.content[3].content = [{ type: 'text', text: 'Prioritas', marks: [{ type: 'bold' }] }];
    const ops = diffDocument(prev, doc);
    assert.equal(ops.update.length, 1);
    assert.deepEqual(Object.keys(ops.update[0].patch), ['rich_text']);
    assert.deepEqual(ops.update[0].patch.rich_text, [span('Prioritas', { bold: true })]);
  });

  it('removing all formatting resets rich_text to null', () => {
    const doc = clone(blocksToDoc(prev));
    doc.content[1].content = [{ type: 'text', text: getBlockText(prev[1]) }];
    const ops = diffDocument(prev, doc);
    assert.equal(ops.update.length, 1);
    assert.deepEqual(ops.update[0].patch, { rich_text: null });
  });

  it('split: first half keeps the id (update), second half is a new block (create)', () => {
    const before = [para('p1', 'Hello world'), para('p2', 'tail')];
    const doc = clone(blocksToDoc(before));
    // ProseMirror split copies attrs, so both halves carry p1
    const split: PMNode[] = [
      { type: 'paragraph', attrs: { blockId: 'p1', extra: null }, content: [{ type: 'text', text: 'Hello ' }] },
      { type: 'paragraph', attrs: { blockId: 'p1', extra: null }, content: [{ type: 'text', text: 'world' }] },
    ];
    doc.content.splice(0, 1, ...split);
    const ops = diffDocument(before, doc, { newId: seqIds() });
    assert.deepEqual(ops.update, [{ id: 'p1', patch: { content: { text: 'Hello ' } } }]);
    assert.equal(ops.create.length, 1);
    assert.deepEqual(
      { ...ops.create[0] },
      {
        id: 'new-1',
        type: 'paragraph',
        content: { text: 'world' },
        rich_text: null,
        index: 1,
        afterId: 'p1',
      },
    );
    assert.deepEqual(ops.delete, []);
    assert.equal(ops.reorder, null);
  });

  it('split with a fresh (null) id on the second half behaves the same', () => {
    const before = [para('p1', 'ab')];
    const doc = clone(blocksToDoc(before));
    doc.content = [
      { type: 'paragraph', attrs: { blockId: 'p1', extra: null }, content: [{ type: 'text', text: 'a' }] },
      { type: 'paragraph', attrs: { blockId: null, extra: null }, content: [{ type: 'text', text: 'b' }] },
    ];
    const ops = diffDocument(before, doc, { newId: seqIds() });
    assert.equal(ops.update.length, 1);
    assert.equal(ops.create.length, 1);
    assert.equal(ops.create[0].content.text, 'b');
  });

  it('merge: surviving block is updated, the absorbed one deleted', () => {
    const before = [para('p1', 'Hello '), para('p2', 'world'), para('p3', 'x')];
    const doc = clone(blocksToDoc(before));
    doc.content.splice(0, 2, {
      type: 'paragraph',
      attrs: { blockId: 'p1', extra: null },
      content: [{ type: 'text', text: 'Hello world' }],
    });
    const ops = diffDocument(before, doc);
    assert.deepEqual(ops.update, [{ id: 'p1', patch: { content: { text: 'Hello world' } } }]);
    assert.deepEqual(ops.delete, ['p2']);
    assert.deepEqual(ops.create, []);
    assert.equal(ops.reorder, null);
  });

  it('delete: removed blocks are listed, nothing else is touched', () => {
    const doc = clone(blocksToDoc(prev));
    doc.content.splice(4, 2);
    const ops = diffDocument(prev, doc);
    assert.deepEqual(ops.delete, [prev[4].id, prev[5].id]);
    assert.equal(ops.update.length + ops.create.length, 0);
    assert.equal(ops.reorder, null);
  });

  it('create: a new node gets a new id and its final position', () => {
    const doc = clone(blocksToDoc(prev));
    doc.content.splice(2, 0, { type: 'paragraph', attrs: { blockId: null, extra: null }, content: [{ type: 'text', text: 'inserted' }] });
    const ops = diffDocument(prev, doc, { newId: seqIds() });
    assert.equal(ops.create.length, 1);
    assert.equal(ops.create[0].id, 'new-1');
    assert.equal(ops.create[0].index, 2);
    assert.equal(ops.create[0].afterId, prev[1].id);
    assert.equal(ops.update.length + ops.delete.length, 0);
    assert.equal(ops.reorder, null, 'inserting does not reorder survivors');
  });

  it('reorder: moving one block reports exactly that block as moved', () => {
    const doc = clone(blocksToDoc(prev));
    const [moved] = doc.content.splice(10, 1);
    doc.content.splice(1, 0, moved);
    const ops = diffDocument(prev, doc);
    assert.ok(ops.reorder);
    assert.deepEqual(ops.reorder.moved, [prev[10].id]);
    assert.equal(ops.reorder.order.length, prev.length);
    assert.equal(ops.reorder.order[1], prev[10].id);
    assert.equal(ops.update.length + ops.create.length + ops.delete.length, 0);
  });

  it('reorder: swapping two blocks moves one of them', () => {
    const before = ['a', 'b', 'c', 'd'].map((id) => para(id, id));
    const doc = clone(blocksToDoc(before));
    [doc.content[1], doc.content[2]] = [doc.content[2], doc.content[1]];
    const ops = diffDocument(before, doc);
    assert.deepEqual(ops.reorder?.order, ['a', 'c', 'b', 'd']);
    assert.equal(ops.reorder?.moved.length, 1);
  });

  it('delete + create + move together stay independent', () => {
    const before = ['a', 'b', 'c', 'd', 'e'].map((id) => para(id, id));
    const doc = clone(blocksToDoc(before));
    doc.content.splice(1, 1); // delete b
    const [d] = doc.content.splice(2, 1); // take d
    doc.content.unshift(d); // move d to top
    doc.content.push({ type: 'paragraph', attrs: { blockId: null, extra: null }, content: [{ type: 'text', text: 'n' }] });
    const ops = diffDocument(before, doc, { newId: seqIds() });
    assert.deepEqual(ops.delete, ['b']);
    assert.equal(ops.create.length, 1);
    assert.deepEqual(ops.reorder?.moved, ['d']);
    assert.deepEqual(ops.reorder?.order, ['d', 'a', 'c', 'e', 'new-1']);
    assert.equal(ops.update.length, 0);
  });

  it('type change keeps the id and patches type (and content if shape changed)', () => {
    const before = [para('p1', 'task')];
    const doc = clone(blocksToDoc(before));
    doc.content[0] = {
      type: 'todoItem',
      attrs: { blockId: 'p1', extra: null, checked: false },
      content: [{ type: 'text', text: 'task' }],
    };
    const ops = diffDocument(before, doc);
    assert.deepEqual(ops.update, [{ id: 'p1', patch: { type: 'todo', content: { text: 'task', checked: false } } }]);
    assert.equal(ops.create.length + ops.delete.length, 0);

    doc.content[0] = {
      type: 'heading',
      attrs: { blockId: 'p1', extra: null, level: 2 },
      content: [{ type: 'text', text: 'task' }],
    };
    const ops2 = diffDocument(before, doc);
    assert.deepEqual(ops2.update, [{ id: 'p1', patch: { type: 'heading_2' } }]);
  });

  it('checking a to-do or opening a toggle patches only content', () => {
    const doc = clone(blocksToDoc(prev));
    doc.content[5].attrs = { ...doc.content[5].attrs, checked: true };
    doc.content[12].attrs = { ...doc.content[12].attrs, open: true };
    const ops = diffDocument(prev, doc);
    assert.equal(ops.update.length, 2);
    assert.deepEqual(ops.update[0].patch, { content: { text: 'Kirim draf copy ke Rina', checked: true } });
    assert.equal((ops.update[1].patch.content as Record<string, unknown>).open, true);
  });

  it('non-text atoms: untouched atoms produce no ops, moved atoms only reorder, deleted atoms delete', () => {
    const doc = clone(blocksToDoc(prev));
    const kanbanIdx = prev.findIndex((b) => b.type === 'kanban');
    // move kanban to the top
    const [k] = doc.content.splice(kanbanIdx, 1);
    doc.content.unshift(k);
    let ops = diffDocument(prev, doc);
    assert.deepEqual(ops.reorder?.moved, [prev[kanbanIdx].id]);
    assert.equal(ops.update.length, 0);

    // delete the file + database_view atoms
    const doc2 = clone(blocksToDoc(prev));
    const keep = doc2.content.filter((n) => !['file', 'database_view'].includes(String(n.attrs?.blockType)));
    doc2.content = keep;
    ops = diffDocument(prev, doc2);
    assert.equal(ops.delete.length, 2);
    assert.equal(ops.update.length + ops.create.length, 0);
  });

  it('duplicate ids in the doc never produce duplicate ops', () => {
    const before = [para('p1', 'a')];
    const doc = clone(blocksToDoc(before));
    doc.content.push(clone(doc.content[0]));
    const blocks = docToBlocks(doc, { newId: seqIds() });
    assert.equal(new Set(blocks.map((b) => b.id)).size, 2);
    const ops = diffBlocks(before, blocks);
    assert.equal(ops.create.length, 1);
  });

  it('agent-style edit (text only) is visible to the editor and does not leave stale formatting', () => {
    const rich = SAMPLE_BLOCKS[1];
    // Agent PATCHes content.text and (per the proposal) the server resets rich_text to null.
    const afterAgent: BlockLike[] = [{ ...rich, content: { text: 'agent rewrote this' }, rich_text: null }];
    const doc = blocksToDoc(afterAgent);
    assert.equal(doc.content[0].content?.length, 1);
    assert.equal(doc.content[0].content?.[0].text, 'agent rewrote this');
    assert.ok(isEmptyOps(diffDocument(afterAgent, doc)));
  });

  it('summarizeOps is readable', () => {
    const doc = clone(blocksToDoc(prev));
    doc.content.splice(0, 1);
    assert.match(summarizeOps(diffDocument(prev, doc)).join('\n'), /delete 11111111/);
  });
});

describe('performance: 1,000-block page', () => {
  const BUDGET_MS = 50;
  const N = 1000;
  const types: Array<[string, Record<string, unknown>]> = [
    ['paragraph', { text: 'The quick brown fox jumps over the lazy dog.' }],
    ['heading_2', { text: 'A heading' }],
    ['bullet_list', { text: 'Bullet item with some words' }],
    ['todo', { text: 'Task', checked: false }],
    ['kanban', { title: 'Board', columns: [{ id: 'c', title: 'To do', cards: [{ id: 'k', title: 'x' }] }] }],
  ];
  const big: BlockLike[] = Array.from({ length: N }, (_, i) => {
    const [type, content] = types[i % types.length];
    const b: BlockLike = { id: `blk-${i}`, type, content: { ...content } };
    if (i % 7 === 0 && type === 'paragraph') {
      b.rich_text = [span('The quick ', { bold: true }), span('brown fox jumps over the lazy dog.')];
      b.content = { text: richTextToPlain(b.rich_text) };
    }
    return b;
  });

  function time<T>(fn: () => T, runs = 5): { ms: number; value: T } {
    let best = Infinity;
    let value!: T;
    for (let i = 0; i < runs; i++) {
      const t0 = performance.now();
      value = fn();
      best = Math.min(best, performance.now() - t0);
    }
    return { ms: best, value };
  }

  it(`blocksToDoc, docToBlocks and diff each take < ${BUDGET_MS} ms for ${N} blocks`, () => {
    const a = time(() => blocksToDoc(big));
    const b = time(() => docToBlocks(a.value));
    // worst realistic save: one edit in the middle of a 1,000-block page
    const edited = clone(a.value);
    edited.content[500].content = [{ type: 'text', text: 'edited' }];
    const c = time(() => diffDocument(big, edited));
    // worst case for the order check: reverse the whole page
    const reversed: PMDoc = { ...a.value, content: [...a.value.content].reverse() };
    const d = time(() => diffDocument(big, reversed));

    console.log(
      `  [perf ${N} blocks] blocksToDoc=${a.ms.toFixed(2)}ms docToBlocks=${b.ms.toFixed(2)}ms ` +
        `diff(one edit)=${c.ms.toFixed(2)}ms diff(full reverse)=${d.ms.toFixed(2)}ms`,
    );

    assert.equal(a.value.content.length, N);
    assert.equal(b.value.length, N);
    assert.equal(c.value.update.length, 1);
    assert.equal(d.value.reorder?.moved.length, N - 1);
    for (const [name, ms] of [
      ['blocksToDoc', a.ms],
      ['docToBlocks', b.ms],
      ['diff (one edit)', c.ms],
      ['diff (reverse)', d.ms],
    ] as const) {
      assert.ok(ms < BUDGET_MS, `${name} took ${ms.toFixed(1)} ms (budget ${BUDGET_MS} ms)`);
    }
  });

  it('round trip of 1,000 blocks is lossless', () => {
    const back = docToBlocks(blocksToDoc(big));
    assert.deepEqual(back.map((b) => b.id), big.map((b) => b.id));
    assert.deepEqual(back.map(strip).map((b) => b.content), big.map(strip).map((b) => b.content));
    assert.ok(isEmptyOps(diffBlocks(big, back)));
  });
});

describe('parseInlineMarkdownToSpans and blocksToDoc fallback', () => {
  it('renders user-reported TAKTIS inline markdown examples as formatted TipTap marks', () => {
    const inputBlocks: BlockLike[] = [
      { id: 'm1', type: 'paragraph', content: { text: '**Prinsip Operasional & Pricing:**' } },
      {
        id: 'm2',
        type: 'paragraph',
        content: {
          text: '**Standar Arsitektur:** *Near-Free & Commercial-Safe* (Cloudflare Pages/R2 + Supabase + Self-hosted n8n/FFmpeg).',
        },
      },
      {
        id: 'm3',
        type: 'paragraph',
        content: {
          text: '**Standar Markup Komersial:** **25% – 30%** di atas Skema Aktual (surplus dialokasikan untuk profit & modal langganan AI Tools).',
        },
      },
      {
        id: 'm4',
        type: 'paragraph',
        content: {
          text: '**Format Penomoran Proposal:** `[CC/MM/YY/NN]` sesuai file standar di *Templates & Assets*.',
        },
      },
    ];

    const doc = blocksToDoc(inputBlocks);
    const out = docToBlocks(doc);

    assert.equal(out[0].content.text, 'Prinsip Operasional & Pricing:');
    assert.deepEqual(out[0].rich_text, [span('Prinsip Operasional & Pricing:', { bold: true })]);

    assert.equal(
      out[1].content.text,
      'Standar Arsitektur: Near-Free & Commercial-Safe (Cloudflare Pages/R2 + Supabase + Self-hosted n8n/FFmpeg).',
    );
    assert.equal(out[1].rich_text?.[0].annotations.bold, true);
    assert.equal(out[1].rich_text?.[2].text, 'Near-Free & Commercial-Safe');
    assert.equal(out[1].rich_text?.[2].annotations.italic, true);

    assert.equal(
      out[2].content.text,
      'Standar Markup Komersial: 25% – 30% di atas Skema Aktual (surplus dialokasikan untuk profit & modal langganan AI Tools).',
    );
    assert.equal(out[2].rich_text?.[0].annotations.bold, true);
    assert.equal(out[2].rich_text?.[2].text, '25% – 30%');
    assert.equal(out[2].rich_text?.[2].annotations.bold, true);

    assert.equal(
      out[3].content.text,
      'Format Penomoran Proposal: [CC/MM/YY/NN] sesuai file standar di Templates & Assets.',
    );
    assert.equal(out[3].rich_text?.find((s) => s.text === '[CC/MM/YY/NN]')?.annotations.code, true);
    assert.equal(out[3].rich_text?.find((s) => s.text === 'Templates & Assets')?.annotations.italic, true);

    for (const block of out) {
      assert.ok(!String(block.content.text).includes('**'));
      assert.ok(!String(block.content.text).includes('`'));
    }
  });

  it('supports links, strikethrough, bold+italic, and nested inline formatting', () => {
    const spans = parseInlineMarkdownToSpans(
      '***Urgent*** ~~old~~ **[Taktis Docs](https://example.com/docs)** and [**bold link**](https://example.com/b)',
    );
    assert.ok(spans);
    assert.equal(spans.find((s) => s.text === 'Urgent')?.annotations.bold, true);
    assert.equal(spans.find((s) => s.text === 'Urgent')?.annotations.italic, true);
    assert.equal(spans.find((s) => s.text === 'old')?.annotations.strikethrough, true);
    const docsSpan = spans.find((s) => s.text === 'Taktis Docs');
    assert.equal(docsSpan?.href, 'https://example.com/docs');
    assert.equal(docsSpan?.annotations.bold, true);
    const boldLinkSpan = spans.find((s) => s.text === 'bold link');
    assert.equal(boldLinkSpan?.href, 'https://example.com/b');
    assert.equal(boldLinkSpan?.annotations.bold, true);
  });

  it('leaves plain text, arithmetic, snake_case, unclosed markers, and code blocks untouched', () => {
    assert.equal(parseInlineMarkdownToSpans('Plain sentence without markdown.'), null);
    assert.equal(parseInlineMarkdownToSpans('Compute 2 * 3 * 4 today'), null);
    assert.equal(parseInlineMarkdownToSpans('snake_case_name stays literal'), null);
    assert.equal(parseInlineMarkdownToSpans('**Navigasi Hub Workspace:'), null);

    const blocks: BlockLike[] = [
      { id: 'c1', type: 'code', content: { text: '**not bold** *not italic*', language: 'markdown' } },
      { id: 'p1', type: 'paragraph', content: { text: '2 * 3 * 4 and snake_case_name' } },
      { id: 'p2', type: 'paragraph', content: { text: '**Navigasi Hub Workspace:' } },
    ];
    const doc = blocksToDoc(blocks);
    const back = docToBlocks(doc);
    assert.equal(back[0].content.text, '**not bold** *not italic*');
    assert.equal(back[1].content.text, '2 * 3 * 4 and snake_case_name');
    assert.equal(back[2].content.text, '**Navigasi Hub Workspace:');
    assert.ok(isEmptyOps(diffBlocks(blocks, back)));
  });

  it('prefers valid existing rich_text over markdown fallback', () => {
    const block: BlockLike = {
      id: 'rt1',
      type: 'paragraph',
      content: { text: '**literal**' },
      rich_text: [span('**literal**', { italic: true })],
    };
    const out = docToBlocks(blocksToDoc([block]))[0];
    assert.equal(out.content.text, '**literal**');
    assert.deepEqual(out.rich_text, [span('**literal**', { italic: true })]);
  });
});
