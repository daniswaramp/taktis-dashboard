/**
 * Pure mapping between DB blocks and a ProseMirror (TipTap) JSON document.
 *
 * Design rules
 *  - One top-level PM node per DB block; the block id travels as the `blockId` node attribute.
 *  - The DB keeps plain text in `content.text` (`content.title` for toggles). Agents (REST/MCP) only
 *    ever see that. `rich_text` (spans) is an optional, editor-only enhancement and is used only while
 *    its concatenated text equals the plain text, so a stale `rich_text` can never override `text`.
 *  - Non-text blocks (kanban, file, database view, ...) are `atomBlock` nodes that carry their whole
 *    `content` untouched, so they survive a round trip byte-for-byte.
 *  - Nothing in this file imports TipTap/ProseMirror/React: it is plain JSON in, plain JSON out, and
 *    therefore unit-testable in node.
 */
import type { BlockType, RichTextAnnotations, RichTextSpan } from '../types';

export type { RichTextAnnotations, RichTextSpan };

// ---------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------

export interface PMMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface PMNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PMNode[];
  marks?: PMMark[];
  text?: string;
}

export interface PMDoc extends PMNode {
  type: 'doc';
  content: PMNode[];
}

/** The subset of a DB block the editor cares about (a full `Block` satisfies it). */
export interface BlockLike {
  id: string;
  type: BlockType | string;
  content: Record<string, unknown>;
  rich_text?: RichTextSpan[] | null;
}

export interface EditorBlock {
  id: string;
  type: BlockType | string;
  content: Record<string, unknown>;
  rich_text: RichTextSpan[] | null;
}

export interface BlockCreateOp {
  id: string;
  type: string;
  content: Record<string, unknown>;
  rich_text: RichTextSpan[] | null;
  /** Final index in the page after all ops are applied. */
  index: number;
  /** Id of the block that precedes it in the final order (null = first). */
  afterId: string | null;
}

export interface BlockUpdateOp {
  id: string;
  /** Only the fields that changed. `content` is always the full new content (the API replaces it). */
  patch: {
    type?: string;
    content?: Record<string, unknown>;
    /** `null` = reset to plain text. */
    rich_text?: RichTextSpan[] | null;
  };
}

export interface SaveOps {
  create: BlockCreateOp[];
  update: BlockUpdateOp[];
  delete: string[];
  /**
   * null when the relative order of surviving blocks is unchanged. Otherwise `order` is the full final id
   * order and `moved` the minimal set of surviving blocks that changed relative position (everything
   * outside a longest increasing subsequence), so a saver may touch only those rows.
   */
  reorder: { order: string[]; moved: string[] } | null;
}

export interface DocOptions {
  /** Id generator for nodes that have no (or a duplicated) blockId. Defaults to crypto.randomUUID. */
  newId?: () => string;
}

// ---------------------------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------------------------

export const PLAIN_ANNOTATIONS: Readonly<RichTextAnnotations> = Object.freeze({
  bold: false,
  italic: false,
  underline: false,
  strikethrough: false,
  code: false,
  color: 'default',
});

/** PM node names used by the editor schema (see ./extensions.ts). */
export const NODE = {
  paragraph: 'paragraph',
  heading: 'heading',
  bullet: 'bulletItem',
  numbered: 'numberedItem',
  todo: 'todoItem',
  quote: 'quote',
  callout: 'callout',
  toggle: 'toggle',
  code: 'codeBlock',
  divider: 'horizontalRule',
  atom: 'atomBlock',
} as const;

/**
 * Mark names, in the order a schema built from ./extensions.ts ranks them. PM requires marks on a node to
 * be sorted by rank for `Node.check()`, so we emit them in this order.
 */
export const MARK_ORDER = ['link', 'bold', 'italic', 'strike', 'underline', 'code', 'annotationColor'] as const;

const DEFAULT_CALLOUT_ICON = '💡';
const DEFAULT_CODE_LANGUAGE = 'plaintext';

/** Block types that carry editable inline text. */
export const RICH_TEXT_TYPES: ReadonlySet<string> = new Set([
  'paragraph',
  'heading_1',
  'heading_2',
  'heading_3',
  'bullet_list',
  'numbered_list',
  'todo',
  'quote',
  'callout',
  'toggle',
]);

function textKeyFor(type: string): 'text' | 'title' {
  return type === 'toggle' ? 'title' : 'text';
}

/** Known content keys per text-bearing type; anything else is kept verbatim in the `extra` attr. */
const KNOWN_KEYS: Record<string, readonly string[]> = {
  paragraph: ['text'],
  heading_1: ['text'],
  heading_2: ['text'],
  heading_3: ['text'],
  bullet_list: ['text'],
  numbered_list: ['text'],
  quote: ['text'],
  todo: ['text', 'checked'],
  callout: ['text', 'icon'],
  code: ['text', 'language'],
  toggle: ['title', 'body', 'open'],
  divider: [],
};

// ---------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------

export function defaultNewId(): string {
  return globalThis.crypto.randomUUID();
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao).filter((k) => ao[k] !== undefined);
  const bk = Object.keys(bo).filter((k) => bo[k] !== undefined);
  if (ak.length !== bk.length) return false;
  for (const k of ak) {
    if (!(k in bo) || !deepEqual(ao[k], bo[k])) return false;
  }
  return true;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function isPlainSpan(span: RichTextSpan): boolean {
  const a = span.annotations;
  return !span.href && !a.bold && !a.italic && !a.underline && !a.strikethrough && !a.code && a.color === 'default';
}

function sameFormat(a: RichTextSpan, b: RichTextSpan): boolean {
  const x = a.annotations;
  const y = b.annotations;
  return (
    (a.href ?? '') === (b.href ?? '') &&
    x.bold === y.bold &&
    x.italic === y.italic &&
    x.underline === y.underline &&
    x.strikethrough === y.strikethrough &&
    x.code === y.code &&
    x.color === y.color
  );
}

/** Drop empty spans and merge neighbours with identical formatting. */
export function normalizeSpans(spans: readonly RichTextSpan[]): RichTextSpan[] {
  const out: RichTextSpan[] = [];
  for (const span of spans) {
    if (!span.text) continue;
    const prev = out[out.length - 1];
    if (prev && sameFormat(prev, span)) {
      prev.text += span.text;
    } else {
      const next: RichTextSpan = { text: span.text, annotations: { ...PLAIN_ANNOTATIONS, ...span.annotations } };
      if (span.href) next.href = span.href;
      out.push(next);
    }
  }
  return out;
}

export function richTextToPlain(spans: readonly RichTextSpan[] | null | undefined): string {
  return spans ? spans.map((s) => s.text).join('') : '';
}

/**
 * The canonical stored form: `null` when there is no formatting at all, or when the spans no longer
 * match the authoritative plain text (e.g. an agent edited `text` without touching `rich_text`).
 */
export function normalizeRichText(
  text: string,
  spans: readonly RichTextSpan[] | null | undefined,
): RichTextSpan[] | null {
  if (!spans || spans.length === 0) return null;
  if (richTextToPlain(spans) !== text) return null;
  const merged = normalizeSpans(spans);
  if (merged.every(isPlainSpan)) return null;
  return merged;
}

/** Plain text of a block as agents see it (`content.text`, or `content.title` for toggles). */
export function getBlockText(block: Pick<BlockLike, 'type' | 'content'>): string {
  return str(block.content?.[textKeyFor(block.type)]);
}

/** Content with defaults applied and unknown keys preserved; the form docToBlocks produces. */
export function normalizeContent(type: string, content: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const src = isPlainObject(content) ? content : {};
  const known = KNOWN_KEYS[type];
  if (!known) return src; // atoms and unknown types are opaque
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(src)) if (!known.includes(k)) out[k] = src[k];
  switch (type) {
    case 'todo':
      out.text = str(src.text);
      out.checked = src.checked === true;
      break;
    case 'callout':
      out.text = str(src.text);
      out.icon = str(src.icon, DEFAULT_CALLOUT_ICON);
      break;
    case 'code':
      out.text = str(src.text);
      out.language = str(src.language, DEFAULT_CODE_LANGUAGE);
      break;
    case 'toggle':
      out.title = str(src.title);
      out.body = str(src.body);
      out.open = src.open === true;
      break;
    case 'divider':
      break;
    default:
      out.text = str(src.text);
  }
  return out;
}

function normalizeBlock(b: BlockLike): EditorBlock {
  const content = normalizeContent(b.type, b.content);
  const rich_text = RICH_TEXT_TYPES.has(b.type)
    ? normalizeRichText(getBlockText({ type: b.type, content }), b.rich_text)
    : null;
  return { id: b.id, type: b.type, content, rich_text };
}

// ---------------------------------------------------------------------------------------------
// Spans <-> PM inline content
// ---------------------------------------------------------------------------------------------

function marksFromSpan(span: RichTextSpan): PMMark[] {
  const a = span.annotations;
  const marks: PMMark[] = [];
  if (span.href) marks.push({ type: 'link', attrs: { href: span.href } });
  if (a.bold) marks.push({ type: 'bold' });
  if (a.italic) marks.push({ type: 'italic' });
  if (a.strikethrough) marks.push({ type: 'strike' });
  if (a.underline) marks.push({ type: 'underline' });
  if (a.code) marks.push({ type: 'code' });
  if (a.color && a.color !== 'default') marks.push({ type: 'annotationColor', attrs: { color: a.color } });
  return marks;
}

function pushSpan(
  out: RichTextSpan[],
  text: string,
  annotations: RichTextAnnotations,
  href?: string,
): void {
  if (!text) return;
  const span: RichTextSpan = { text, annotations: { ...annotations } };
  if (href) span.href = href;
  out.push(span);
}

const INLINE_MARKDOWN_RE =
  /(\[[^\]]+\]\((?:[^()\n]+|\([^()\n]*\))+\)|\*\*\*(?=\S)(?:(?!\*\*\*)[^\n])*?\S\*\*\*|\*\*(?=\S)(?:(?!\*\*)[^\n])*?\S\*\*|~~(?=\S)(?:(?!~~)[^\n])*?\S~~|`[^`\n]+`|(?<!\*)\*(?!\*)(?=\S)[^*\n]*[^\s*\n]\*(?!\*))/g;

function appendInlineMarkdown(
  text: string,
  baseAnnotations: RichTextAnnotations,
  baseHref: string | undefined,
  out: RichTextSpan[],
): boolean {
  if (!text) return false;
  const re = new RegExp(INLINE_MARKDOWN_RE.source, 'g');
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let matched = false;

  while ((match = re.exec(text)) !== null) {
    matched = true;
    if (match.index > lastIdx) {
      pushSpan(out, text.slice(lastIdx, match.index), baseAnnotations, baseHref);
    }
    const token = match[0];
    if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(((?:[^()\n]+|\([^()\n]*\))+)\)$/);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        appendInlineMarkdown(label, baseAnnotations, href, out);
      } else {
        pushSpan(out, token, baseAnnotations, baseHref);
      }
    } else if (token.startsWith('***') && token.endsWith('***')) {
      appendInlineMarkdown(
        token.slice(3, -3),
        { ...baseAnnotations, bold: true, italic: true },
        baseHref,
        out,
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      appendInlineMarkdown(token.slice(2, -2), { ...baseAnnotations, bold: true }, baseHref, out);
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      appendInlineMarkdown(
        token.slice(2, -2),
        { ...baseAnnotations, strikethrough: true },
        baseHref,
        out,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      pushSpan(out, token.slice(1, -1), { ...baseAnnotations, code: true }, baseHref);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      appendInlineMarkdown(token.slice(1, -1), { ...baseAnnotations, italic: true }, baseHref, out);
    }
    lastIdx = match.index + token.length;
  }

  if (!matched) {
    pushSpan(out, text, baseAnnotations, baseHref);
    return false;
  }

  if (lastIdx < text.length) {
    pushSpan(out, text.slice(lastIdx), baseAnnotations, baseHref);
  }
  return true;
}

/**
 * Parses inline Markdown (`**bold**`, `*italic*`, `***bold italic***`, `~~strike~~`, `` `code` ``,
 * `[label](href)`) and stray `<aside>` tags into normalized rich-text spans. Returns `null` when
 * the input has no inline Markdown syntax so plain strings stay unboxed.
 */
export function parseInlineMarkdownToSpans(rawText: string): RichTextSpan[] | null {
  const cleaned = rawText.replace(/<\/?aside[^>]*>/gi, '');
  const asideStripped = cleaned !== rawText;
  if (!asideStripped && !/[*~`[<]/.test(cleaned)) return null;

  const raw: RichTextSpan[] = [];
  const matched = appendInlineMarkdown(cleaned, PLAIN_ANNOTATIONS, undefined, raw);
  if (!matched && !asideStripped) return null;
  return normalizeSpans(raw);
}

export function inlineFromSpans(spans: readonly RichTextSpan[]): PMNode[] {
  const out: PMNode[] = [];
  for (const span of spans) {
    const marks = marksFromSpan(span);
    const parts = span.text.split('\n');
    parts.forEach((part, i) => {
      if (i > 0) out.push(marks.length ? { type: 'hardBreak', marks } : { type: 'hardBreak' });
      if (part) out.push(marks.length ? { type: 'text', text: part, marks } : { type: 'text', text: part });
    });
  }
  return out;
}

function spanFromMarks(text: string, marks: readonly PMMark[] | undefined): RichTextSpan {
  const annotations: RichTextAnnotations = { ...PLAIN_ANNOTATIONS };
  let href: string | undefined;
  for (const m of marks ?? []) {
    switch (m.type) {
      case 'bold':
        annotations.bold = true;
        break;
      case 'italic':
        annotations.italic = true;
        break;
      case 'underline':
        annotations.underline = true;
        break;
      case 'strike':
        annotations.strikethrough = true;
        break;
      case 'code':
        annotations.code = true;
        break;
      case 'link':
        if (typeof m.attrs?.href === 'string' && m.attrs.href) href = m.attrs.href;
        break;
      case 'annotationColor':
        if (typeof m.attrs?.color === 'string' && m.attrs.color) annotations.color = m.attrs.color;
        break;
    }
  }
  const span: RichTextSpan = { text, annotations };
  if (href) span.href = href;
  return span;
}

function spansFromInline(nodes: readonly PMNode[] | undefined): RichTextSpan[] {
  const raw: RichTextSpan[] = [];
  for (const n of nodes ?? []) {
    if (n.type === 'text' && n.text) raw.push(spanFromMarks(n.text, n.marks));
    else if (n.type === 'hardBreak') raw.push(spanFromMarks('\n', n.marks));
  }
  return normalizeSpans(raw);
}

/** Concatenated text of a node, hard breaks as "\n" (used for code blocks, where marks are meaningless). */
function plainTextOf(node: PMNode): string {
  let out = '';
  for (const c of node.content ?? []) {
    if (c.type === 'text') out += c.text ?? '';
    else if (c.type === 'hardBreak') out += '\n';
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// blocks -> doc
// ---------------------------------------------------------------------------------------------

function textNodeAttrs(id: string, extra: Record<string, unknown>, more: Record<string, unknown> = {}): Record<string, unknown> {
  return { blockId: id, ...more, extra: Object.keys(extra).length ? extra : null };
}

function splitExtra(type: string, content: Record<string, unknown>): Record<string, unknown> {
  const known = KNOWN_KEYS[type] ?? [];
  const extra: Record<string, unknown> = {};
  for (const k of Object.keys(content)) if (!known.includes(k)) extra[k] = content[k];
  return extra;
}

export function blockToNode(input: BlockLike): PMNode {
  const b = normalizeBlock(input);
  const { id, type, content } = b;
  const extra = splitExtra(type, content);

  const withInline = (node: PMNode, text: string): PMNode => {
    const spans = b.rich_text ?? (text ? parseInlineMarkdownToSpans(text) : null);
    const inline = spans
      ? inlineFromSpans(spans)
      : inlineFromSpans(text ? [{ text, annotations: PLAIN_ANNOTATIONS }] : []);
    if (inline.length) node.content = inline;
    return node;
  };

  switch (type) {
    case 'paragraph':
      return withInline({ type: NODE.paragraph, attrs: textNodeAttrs(id, extra) }, str(content.text));
    case 'heading_1':
    case 'heading_2':
    case 'heading_3':
      return withInline(
        { type: NODE.heading, attrs: textNodeAttrs(id, extra, { level: Number(type.slice(-1)) }) },
        str(content.text),
      );
    case 'bullet_list':
      return withInline({ type: NODE.bullet, attrs: textNodeAttrs(id, extra) }, str(content.text));
    case 'numbered_list':
      return withInline({ type: NODE.numbered, attrs: textNodeAttrs(id, extra) }, str(content.text));
    case 'todo':
      return withInline(
        { type: NODE.todo, attrs: textNodeAttrs(id, extra, { checked: content.checked === true }) },
        str(content.text),
      );
    case 'quote':
      return withInline({ type: NODE.quote, attrs: textNodeAttrs(id, extra) }, str(content.text));
    case 'callout':
      return withInline(
        { type: NODE.callout, attrs: textNodeAttrs(id, extra, { icon: str(content.icon, DEFAULT_CALLOUT_ICON) }) },
        str(content.text),
      );
    case 'toggle':
      return withInline(
        {
          type: NODE.toggle,
          attrs: textNodeAttrs(id, extra, { open: content.open === true, body: str(content.body) }),
        },
        str(content.title),
      );
    case 'code': {
      const node: PMNode = {
        type: NODE.code,
        attrs: textNodeAttrs(id, extra, { language: str(content.language, DEFAULT_CODE_LANGUAGE) }),
      };
      const text = str(content.text);
      if (text) node.content = [{ type: 'text', text }];
      return node;
    }
    case 'divider':
      return { type: NODE.divider, attrs: textNodeAttrs(id, extra) };
    default:
      // kanban, reminder, file, database_view, child_page and any future/unknown type: opaque atom.
      return { type: NODE.atom, attrs: { blockId: id, blockType: type, content } };
  }
}

export function blocksToDoc(blocks: readonly BlockLike[]): PMDoc {
  const content = blocks.map(blockToNode);
  // A PM doc needs at least one block; an empty page shows one empty (id-less) paragraph.
  if (content.length === 0) content.push({ type: NODE.paragraph, attrs: { blockId: null, extra: null } });
  return { type: 'doc', content };
}

// ---------------------------------------------------------------------------------------------
// doc -> blocks
// ---------------------------------------------------------------------------------------------

function nodeToBlock(node: PMNode, id: string): EditorBlock {
  const attrs = node.attrs ?? {};
  const extra = isPlainObject(attrs.extra) ? attrs.extra : {};

  const textBlock = (type: string, known: Record<string, unknown>): EditorBlock => {
    const spans = spansFromInline(node.content);
    const text = richTextToPlain(spans);
    const key = textKeyFor(type);
    return {
      id,
      type,
      content: { ...extra, ...known, [key]: text },
      rich_text: normalizeRichText(text, spans),
    };
  };

  switch (node.type) {
    case NODE.paragraph:
      return textBlock('paragraph', {});
    case NODE.heading: {
      const level = Math.min(3, Math.max(1, Number(attrs.level) || 1));
      return textBlock(`heading_${level}`, {});
    }
    case NODE.bullet:
      return textBlock('bullet_list', {});
    case NODE.numbered:
      return textBlock('numbered_list', {});
    case NODE.todo:
      return textBlock('todo', { checked: attrs.checked === true });
    case NODE.quote:
      return textBlock('quote', {});
    case NODE.callout:
      return textBlock('callout', { icon: str(attrs.icon, DEFAULT_CALLOUT_ICON) });
    case NODE.toggle:
      return textBlock('toggle', { body: str(attrs.body), open: attrs.open === true });
    case NODE.code:
      return {
        id,
        type: 'code',
        content: { ...extra, text: plainTextOf(node), language: str(attrs.language, DEFAULT_CODE_LANGUAGE) },
        rich_text: null,
      };
    case NODE.divider:
      return { id, type: 'divider', content: { ...extra }, rich_text: null };
    case NODE.atom:
      return {
        id,
        type: str(attrs.blockType, 'paragraph'),
        content: isPlainObject(attrs.content) ? attrs.content : {},
        rich_text: null,
      };
    default:
      // A node the schema does not map (should not happen): degrade to a plain paragraph of its text.
      return { id, type: 'paragraph', content: { text: plainTextOf(node) }, rich_text: null };
  }
}

export function docToBlocks(doc: PMNode, opts: DocOptions = {}): EditorBlock[] {
  const newId = opts.newId ?? defaultNewId;
  const seen = new Set<string>();
  const out: EditorBlock[] = [];
  for (const node of doc.content ?? []) {
    let id = typeof node.attrs?.blockId === 'string' ? node.attrs.blockId : '';
    // Missing or duplicated id (new node, or the second half of a split): mint a fresh one.
    if (!id || seen.has(id)) id = newId();
    seen.add(id);
    out.push(nodeToBlock(node, id));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// diff
// ---------------------------------------------------------------------------------------------

/** Indices (into `seq`) of one longest strictly increasing subsequence. O(n log n). */
function longestIncreasingSubsequence(seq: readonly number[]): Set<number> {
  const tails: number[] = []; // indices into seq
  const prev: number[] = new Array(seq.length).fill(-1);
  for (let i = 0; i < seq.length; i++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (seq[tails[mid]] < seq[i]) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  }
  const keep = new Set<number>();
  let k = tails.length ? tails[tails.length - 1] : -1;
  while (k >= 0) {
    keep.add(k);
    k = prev[k];
  }
  return keep;
}

/**
 * Minimal save operations to turn `prev` (what the DB has) into `next` (what the editor holds).
 * Unchanged blocks produce no op, so a keystroke in one block touches exactly one row.
 */
export function diffBlocks(prevBlocks: readonly BlockLike[], nextBlocks: readonly EditorBlock[]): SaveOps {
  const prev = prevBlocks.map(normalizeBlock);
  const prevById = new Map(prev.map((b) => [b.id, b]));
  const nextIds = new Set(nextBlocks.map((b) => b.id));

  const ops: SaveOps = { create: [], update: [], delete: [], reorder: null };

  for (const p of prev) if (!nextIds.has(p.id)) ops.delete.push(p.id);

  nextBlocks.forEach((n, index) => {
    const p = prevById.get(n.id);
    if (!p) {
      ops.create.push({
        id: n.id,
        type: n.type,
        content: n.content,
        rich_text: n.rich_text,
        index,
        afterId: index > 0 ? nextBlocks[index - 1].id : null,
      });
      return;
    }
    const patch: BlockUpdateOp['patch'] = {};
    if (p.type !== n.type) patch.type = n.type;
    if (p.content !== n.content && !deepEqual(p.content, n.content)) patch.content = n.content;
    if (!deepEqual(p.rich_text, n.rich_text)) patch.rich_text = n.rich_text;
    if (Object.keys(patch).length) ops.update.push({ id: n.id, patch });
  });

  // Order of survivors, compared as they sit in prev vs in next.
  const prevIndex = new Map(prev.map((b, i) => [b.id, i]));
  const survivorsNext = nextBlocks.filter((b) => prevIndex.has(b.id));
  const mapped = survivorsNext.map((b) => prevIndex.get(b.id) as number);
  let inOrder = true;
  for (let i = 1; i < mapped.length; i++) {
    if (mapped[i] < mapped[i - 1]) {
      inOrder = false;
      break;
    }
  }
  if (!inOrder) {
    const keep = longestIncreasingSubsequence(mapped);
    ops.reorder = {
      order: nextBlocks.map((b) => b.id),
      moved: survivorsNext.filter((_, i) => !keep.has(i)).map((b) => b.id),
    };
  }
  return ops;
}

/** Convenience: diff the DB rows against the editor document. */
export function diffDocument(prevBlocks: readonly BlockLike[], doc: PMNode, opts: DocOptions = {}): SaveOps {
  return diffBlocks(prevBlocks, docToBlocks(doc, opts));
}

export function isEmptyOps(ops: SaveOps): boolean {
  return ops.create.length === 0 && ops.update.length === 0 && ops.delete.length === 0 && ops.reorder === null;
}

/** Human-readable one-liner per op (debug panel, logs). */
export function summarizeOps(ops: SaveOps): string[] {
  const lines: string[] = [];
  for (const c of ops.create) lines.push(`create ${c.type} @${c.index} ${c.id.slice(0, 8)}`);
  for (const u of ops.update) lines.push(`update ${u.id.slice(0, 8)} {${Object.keys(u.patch).join(', ')}}`);
  for (const d of ops.delete) lines.push(`delete ${d.slice(0, 8)}`);
  if (ops.reorder) lines.push(`reorder moved=[${ops.reorder.moved.map((m) => m.slice(0, 8)).join(', ')}]`);
  return lines;
}
