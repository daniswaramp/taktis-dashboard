/**
 * TipTap schema + behaviour for the block editor spike. No React in here: the schema half is built
 * with `getSchema()` in unit tests (tests/block-doc.test.ts) to prove that docs produced by
 * ./blockDoc.ts are valid for this exact schema.
 *
 * Flat model: every DB block is ONE top-level node. Lists/quotes/callouts are NOT nested
 * (no <ul><li>): a "bullet" is a `bulletItem` textblock. This keeps the doc <-> rows mapping 1:1.
 */
import {
  Extension,
  InputRule,
  Mark,
  Node,
  mergeAttributes,
  type AnyExtension,
  type Editor,
  type NodeViewRendererProps,
} from '@tiptap/core';
import Code from '@tiptap/extension-code';
import CodeBlock from '@tiptap/extension-code-block';
import Heading from '@tiptap/extension-heading';
import HorizontalRule from '@tiptap/extension-horizontal-rule';
import Placeholder from '@tiptap/extension-placeholder';
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { Node as PMNodeType, NodeType } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import { defaultNewId, NODE } from './blockDoc';

/** Names of every top-level block node in the schema. */
export const BLOCK_NODE_NAMES = [
  NODE.paragraph,
  NODE.heading,
  NODE.bullet,
  NODE.numbered,
  NODE.todo,
  NODE.quote,
  NODE.callout,
  NODE.toggle,
  NODE.code,
  NODE.divider,
  NODE.atom,
] as const;

/** Textblocks whose type can be swapped in place (id is preserved). */
const SWAPPABLE: ReadonlySet<string> = new Set([
  NODE.paragraph,
  NODE.heading,
  NODE.bullet,
  NODE.numbered,
  NODE.todo,
  NODE.quote,
  NODE.callout,
  NODE.toggle,
  NODE.code,
]);

/** Enter continues these (and an empty one turns back into a paragraph), Notion style. */
const CONTINUING: ReadonlySet<string> = new Set([NODE.bullet, NODE.numbered, NODE.todo]);

/** Backspace at the very start turns these into a paragraph instead of merging upward. */
const UNWRAP_ON_BACKSPACE: ReadonlySet<string> = new Set([
  NODE.heading,
  NODE.bullet,
  NODE.numbered,
  NODE.todo,
  NODE.quote,
  NODE.callout,
  NODE.toggle,
  NODE.code,
]);

// ---------------------------------------------------------------------------------------------
// Block identity
// ---------------------------------------------------------------------------------------------

const blockIdKey = new PluginKey('blockId');

/**
 * `blockId` (DB row id) and `extra` (unknown content keys, preserved verbatim) on every block node, plus a
 * plugin that guarantees ids are present and unique: after any edit the first node holding an id keeps
 * it; a missing or duplicated one (split, paste, new line) gets a fresh id.
 */
export const BlockId = Extension.create<{ generateId: () => string }>({
  name: 'blockId',
  addOptions() {
    return { generateId: defaultNewId };
  },
  addGlobalAttributes() {
    return [
      {
        types: [...BLOCK_NODE_NAMES],
        attributes: {
          blockId: {
            default: null,
            keepOnSplit: false,
            // Never trust ids from pasted HTML (they may belong to another page's rows).
            parseHTML: () => null,
            renderHTML: (attrs: Record<string, unknown>) => (attrs.blockId ? { 'data-block-id': attrs.blockId } : {}),
          },
          extra: { default: null, keepOnSplit: false, rendered: false },
        },
      },
    ];
  },
  addProseMirrorPlugins() {
    const generateId = this.options.generateId;
    return [
      new Plugin({
        key: blockIdKey,
        appendTransaction(transactions, _old, state) {
          if (!transactions.some((t) => t.docChanged)) return null;
          const seen = new Set<string>();
          let tr: ReturnType<typeof state.tr.setMeta> | null = null;
          state.doc.forEach((node, offset) => {
            const id = node.attrs.blockId;
            if (typeof id === 'string' && id && !seen.has(id)) {
              seen.add(id);
              return;
            }
            const fresh = generateId();
            seen.add(fresh);
            tr = (tr ?? state.tr).setNodeMarkup(offset, undefined, { ...node.attrs, blockId: fresh });
          });
          // Id bookkeeping must not become its own undo step.
          return tr ? (tr as typeof state.tr).setMeta('addToHistory', false) : null;
        },
      }),
    ];
  },
});

// ---------------------------------------------------------------------------------------------
// Helpers: in-place type conversion that keeps the block id
// ---------------------------------------------------------------------------------------------

export interface BlockKind {
  node: string;
  attrs?: Record<string, unknown>;
}

function carry(node: PMNodeType): Record<string, unknown> {
  return { blockId: node.attrs.blockId ?? null, extra: node.attrs.extra ?? null };
}

/** Turn the textblock containing `pos` into `kind`, keeping its id, content and marks where valid. */
export function convertBlockAt(editor: Editor, pos: number, kind: BlockKind): boolean {
  const { state, view } = editor;
  const $pos = state.doc.resolve(pos);
  if ($pos.depth < 1) return false;
  const node = $pos.node(1);
  const type = state.schema.nodes[kind.node];
  if (!type || !node.isTextblock || !SWAPPABLE.has(node.type.name)) return false;
  const tr = state.tr.setBlockType($pos.start(1), $pos.start(1), type, { ...carry(node), ...kind.attrs });
  view.dispatch(tr);
  return true;
}

function blockInputRule(
  find: RegExp,
  nodeName: string,
  getAttrs?: (match: RegExpMatchArray) => Record<string, unknown>,
): InputRule {
  return new InputRule({
    find,
    handler: ({ state, range, match }) => {
      const $from = state.doc.resolve(range.from);
      const parent = $from.parent;
      if ($from.depth !== 1 || !parent.isTextblock || parent.type.name === NODE.code) return null;
      const type = state.schema.nodes[nodeName];
      if (!type || (type === parent.type && nodeName !== NODE.heading)) return null;
      state.tr
        .delete(range.from, range.to)
        .setBlockType($from.start(1), $from.start(1), type, { ...carry(parent), ...getAttrs?.(match) });
    },
  });
}

function dividerInputRule(): InputRule {
  return new InputRule({
    find: /^(?:---|—-|___\s|\*\*\*\s)$/,
    handler: ({ state, range }) => {
      const $from = state.doc.resolve(range.from);
      const parent = $from.parent;
      if ($from.depth !== 1 || parent.type.name === NODE.code) return null;
      // Only when the block would otherwise be empty (the rule text is the whole line).
      if (parent.content.size !== range.to - range.from) return null;
      const { schema } = state;
      const before = $from.before(1);
      const hr = schema.nodes[NODE.divider].create(carry(parent));
      const para = schema.nodes[NODE.paragraph].create({ blockId: null, extra: null });
      const tr = state.tr.replaceWith(before, before + parent.nodeSize, [hr, para]);
      tr.setSelection(TextSelection.create(tr.doc, before + hr.nodeSize + 1));
    },
  });
}

// ---------------------------------------------------------------------------------------------
// Block types
// ---------------------------------------------------------------------------------------------

/**
 * Pasted lists/quotes wrap their text in <p> (Google Docs, Word) or not (Notion, Slack). Our items are flat
 * textblocks, so parse the inner <p> when there is one; otherwise the element itself.
 */
const innerTextElement = (el: globalThis.Node): HTMLElement => {
  const node = el as HTMLElement;
  return (node.querySelector(':scope > p') as HTMLElement | null) ?? node;
};

const lineAttrs = (name: string) => ({ class: `tk-block tk-${name}`, 'data-block-type': name });

export const BulletItem = Node.create({
  name: NODE.bullet,
  group: 'block',
  content: 'inline*',
  parseHTML: () => [
    { tag: 'div[data-block-type="bulletItem"]', contentElement: '.tk-content' },
    { tag: 'ul > li', contentElement: innerTextElement },
  ],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, lineAttrs('bullet')), ['div', { class: 'tk-content' }, 0]],
  addInputRules() {
    return [blockInputRule(/^\s*[-*+]\s$/, NODE.bullet)];
  },
});

export const NumberedItem = Node.create({
  name: NODE.numbered,
  group: 'block',
  content: 'inline*',
  parseHTML: () => [
    { tag: 'div[data-block-type="numberedItem"]', contentElement: '.tk-content' },
    { tag: 'ol > li', contentElement: innerTextElement },
  ],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, lineAttrs('numbered')), ['div', { class: 'tk-content' }, 0]],
  addInputRules() {
    return [blockInputRule(/^\s*\d+[.)]\s$/, NODE.numbered)];
  },
});

export const Quote = Node.create({
  name: NODE.quote,
  group: 'block',
  content: 'inline*',
  parseHTML: () => [{ tag: 'blockquote', contentElement: innerTextElement }],
  renderHTML: ({ HTMLAttributes }) => ['blockquote', mergeAttributes(HTMLAttributes, lineAttrs('quote')), 0],
  addInputRules() {
    return [blockInputRule(/^\s*>\s$/, NODE.quote)];
  },
});

/** DOM node view shared by todo / callout / toggle: a non-editable "lead" element + the editable content. */
function leadNodeView(
  { node: initial, editor, getPos }: NodeViewRendererProps,
  className: string,
  buildLead: (ctx: {
    node: PMNodeType;
    setAttrs: (attrs: Record<string, unknown>) => void;
    dom: HTMLElement;
  }) => { el: HTMLElement; sync: (node: PMNodeType) => void },
) {
  let node = initial;
  const dom = document.createElement('div');
  const content = document.createElement('div');
  content.className = 'tk-content';
  const setAttrs = (attrs: Record<string, unknown>) => {
    const pos = getPos();
    if (typeof pos !== 'number') return;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs }));
  };
  const lead = buildLead({ node, setAttrs, dom });
  lead.el.contentEditable = 'false';
  const paint = () => {
    dom.className = `tk-block ${className}`;
    dom.dataset.blockType = node.type.name;
    if (node.attrs.blockId) dom.dataset.blockId = String(node.attrs.blockId);
    lead.sync(node);
  };
  paint();
  dom.append(lead.el, content);
  return {
    dom,
    contentDOM: content,
    update(updated: PMNodeType) {
      if (updated.type !== node.type) return false;
      node = updated;
      paint();
      return true;
    },
    // Let clicks on the lead element act on their own instead of moving the text caret.
    stopEvent: (event: Event) => event.target instanceof globalThis.Node && lead.el.contains(event.target),
    ignoreMutation: (m: { target: globalThis.Node }) => lead.el.contains(m.target) || m.target === dom,
  };
}

export const TodoItem = Node.create({
  name: NODE.todo,
  group: 'block',
  content: 'inline*',
  addAttributes() {
    return { checked: { default: false, rendered: false } };
  },
  parseHTML: () => [{ tag: 'div[data-block-type="todoItem"]', contentElement: '.tk-content' }],
  renderHTML: ({ HTMLAttributes, node }) => [
    'div',
    mergeAttributes(HTMLAttributes, lineAttrs('todo'), { 'data-checked': String(node.attrs.checked) }),
    ['div', { class: 'tk-content' }, 0],
  ],
  addNodeView() {
    return (props) =>
      leadNodeView(props, 'tk-todo', ({ setAttrs, node }) => {
        const wrap = document.createElement('span');
        wrap.className = 'tk-lead';
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.className = 'tk-checkbox';
        box.setAttribute('aria-label', 'Done');
        box.addEventListener('change', () => setAttrs({ checked: box.checked }));
        wrap.append(box);
        const sync = (n: PMNodeType) => {
          box.checked = n.attrs.checked === true;
          wrap.parentElement?.setAttribute('data-checked', String(box.checked));
        };
        void node;
        return { el: wrap, sync };
      });
  },
  addInputRules() {
    return [blockInputRule(/^\s*\[( |x)?\]\s$/i, NODE.todo, (m) => ({ checked: m[1]?.toLowerCase() === 'x' }))];
  },
});

export const Callout = Node.create({
  name: NODE.callout,
  group: 'block',
  content: 'inline*',
  addAttributes() {
    return { icon: { default: '💡', rendered: false } };
  },
  parseHTML: () => [{ tag: 'div[data-block-type="callout"]', contentElement: '.tk-content' }],
  renderHTML: ({ HTMLAttributes, node }) => [
    'div',
    mergeAttributes(HTMLAttributes, lineAttrs('callout')),
    ['span', { class: 'tk-lead', contenteditable: 'false' }, String(node.attrs.icon)],
    ['div', { class: 'tk-content' }, 0],
  ],
  addNodeView() {
    return (props) =>
      leadNodeView(props, 'tk-callout', () => {
        const el = document.createElement('span');
        el.className = 'tk-lead';
        return { el, sync: (n) => void (el.textContent = String(n.attrs.icon ?? '💡')) };
      });
  },
});

export const Toggle = Node.create({
  name: NODE.toggle,
  group: 'block',
  content: 'inline*',
  addAttributes() {
    return { open: { default: false, rendered: false }, body: { default: '', rendered: false } };
  },
  parseHTML: () => [{ tag: 'div[data-block-type="toggle"]', contentElement: '.tk-content' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, lineAttrs('toggle')), ['div', { class: 'tk-content' }, 0]],
  addNodeView() {
    return (props) =>
      leadNodeView(props, 'tk-toggle', ({ setAttrs, node }) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tk-lead tk-chevron';
        btn.setAttribute('aria-label', 'Toggle');
        btn.textContent = '▸';
        let open = node.attrs.open === true;
        btn.addEventListener('click', () => setAttrs({ open: !open }));
        const body = document.createElement('div');
        body.className = 'tk-toggle-body';
        const el = document.createElement('span');
        el.className = 'tk-lead-wrap';
        el.append(btn);
        const sync = (n: PMNodeType) => {
          open = n.attrs.open === true;
          btn.dataset.open = String(open);
          body.textContent = String(n.attrs.body ?? '');
          body.hidden = !open || !body.textContent;
          // The body is rendered after the content, outside the editable area.
          const root = el.parentElement;
          if (root && body.parentElement !== root) root.append(body);
        };
        return { el, sync };
      });
  },
});

export const Divider = HorizontalRule.extend({
  addInputRules() {
    return [dividerInputRule()];
  },
});

export const Code2 = CodeBlock.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      language: {
        default: 'plaintext',
        rendered: false,
        parseHTML: (el: HTMLElement) =>
          el.getAttribute('data-language') ||
          el.querySelector('code')?.className.match(/language-([\w+-]+)/)?.[1] ||
          'plaintext',
      },
    };
  },
  addInputRules() {
    return [blockInputRule(/^```([a-z]*)[\s\n]$/, NODE.code, (m) => ({ language: m[1] || 'plaintext' }))];
  },
  renderHTML({ HTMLAttributes, node }) {
    return [
      'pre',
      mergeAttributes(HTMLAttributes, { class: 'tk-block tk-code', 'data-block-type': 'code', 'data-language': node.attrs.language }),
      ['code', 0],
    ];
  },
});

export const HeadingBlock = Heading.extend({
  addInputRules() {
    return [blockInputRule(/^(#{1,3})\s$/, NODE.heading, (m) => ({ level: m[1].length }))];
  },
  renderHTML({ HTMLAttributes, node }) {
    const level = Number(node.attrs.level) || 1;
    return [`h${level}`, mergeAttributes(HTMLAttributes, { class: 'tk-block tk-heading' }), 0];
  },
});

/** Placeholder for every non-text block (kanban, file, database view, reminder, child page, unknown). */
export const AtomBlock = Node.create({
  name: NODE.atom,
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return {
      blockType: { default: 'unknown', rendered: false },
      content: { default: {}, rendered: false },
    };
  },
  parseHTML: () => [],
  renderHTML: ({ HTMLAttributes, node }) => [
    'div',
    mergeAttributes(HTMLAttributes, { class: 'tk-block tk-atom', 'data-block-type': String(node.attrs.blockType) }),
    `[${String(node.attrs.blockType)}]`,
  ],
});

// ---------------------------------------------------------------------------------------------
// Inline formatting: one Notion-style color mark (text color or "<name>_background")
// ---------------------------------------------------------------------------------------------

export const ANNOTATION_COLORS = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const;

export const AnnotationColor = Mark.create({
  name: 'annotationColor',
  priority: 50, // last in the schema so MARK_ORDER in blockDoc.ts stays stable
  addAttributes() {
    return { color: { default: 'default' } };
  },
  parseHTML: () => [
    { tag: 'span[data-ann-color]', getAttrs: (el) => ({ color: (el as HTMLElement).getAttribute('data-ann-color') || 'default' }) },
  ],
  renderHTML: ({ HTMLAttributes, mark }) => ['span', mergeAttributes(HTMLAttributes, { 'data-ann-color': String(mark.attrs.color) }), 0],
});

/** `code` may combine with other marks (Notion allows bold code, links in code...). */
const InlineCode = Code.extend({ excludes: '' });

// ---------------------------------------------------------------------------------------------
// Keyboard behaviour
// ---------------------------------------------------------------------------------------------

export const BlockKeymap = Extension.create({
  name: 'blockKeymap',
  priority: 1000,
  addKeyboardShortcuts() {
    const insertParagraphAndFocus = (editor: Editor, atPos: number): boolean => {
      const { state } = editor;
      const paraType = state.schema.nodes[NODE.paragraph];
      if (!paraType) return false;
      const para = paraType.create({ blockId: null, extra: null });
      let tr = state.tr.insert(atPos, para);
      tr = tr.setSelection(TextSelection.create(tr.doc, atPos + 1));
      editor.view.dispatch(tr.scrollIntoView());
      editor.view.focus();
      return true;
    };

    return {
      Enter: ({ editor }) => {
        const { state } = editor;
        const { selection, schema } = state;
        // Selected atom/divider block (e.g. [File 1]): Enter creates a typing line right after it.
        if (selection instanceof NodeSelection) {
          return insertParagraphAndFocus(editor, selection.to);
        }
        const { $from, empty } = selection;
        // GapCursor sitting directly at doc depth (e.g. between [File 1] and [File 2]): Enter inserts a paragraph here.
        if (empty && $from.depth === 0) {
          return insertParagraphAndFocus(editor, $from.pos);
        }
        if (!empty || $from.depth !== 1) return false;
        const node = $from.parent;
        const name = node.type.name;
        if (!node.isTextblock || name === NODE.code) return false;

        // Empty list-like block: Enter exits to a paragraph.
        if (node.content.size === 0 && CONTINUING.has(name)) {
          return convertBlockAt(editor, $from.pos, { node: NODE.paragraph });
        }
        // Caret at the start of a non-empty block: push an empty sibling above, text keeps its id and type.
        if ($from.parentOffset === 0 && node.content.size > 0) {
          const empty = node.type.create({ ...node.attrs, blockId: null, extra: null, checked: false, open: false, body: '' });
          editor.view.dispatch(state.tr.insert($from.before(1), empty).scrollIntoView());
          return true;
        }
        // List-like blocks continue their own type (PM's default would fall back to a paragraph at the end).
        if (CONTINUING.has(name)) {
          const tr = state.tr.split($from.pos, 1, [
            { type: node.type, attrs: { blockId: null, extra: node.attrs.extra ?? null, checked: false } },
          ]);
          editor.view.dispatch(tr.scrollIntoView());
          return true;
        }
        void schema;
        return false;
      },
      'Shift-Enter': ({ editor }) => {
        const { selection } = editor.state;
        if (selection instanceof NodeSelection) {
          return insertParagraphAndFocus(editor, selection.from);
        }
        return false;
      },
      Backspace: ({ editor }) => {
        const { selection } = editor.state;
        const { $from, empty } = selection;
        if (!empty || $from.depth !== 1 || $from.parentOffset !== 0) return false;
        if (!UNWRAP_ON_BACKSPACE.has($from.parent.type.name)) return false;
        return convertBlockAt(editor, $from.pos, { node: NODE.paragraph });
      },
    };
  },
});

// ---------------------------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------------------------

export interface EditorExtensionOptions {
  placeholder?: boolean;
  generateId?: () => string;
  /** Extra extensions (React node views, slash menu, ...), appended last. */
  extra?: AnyExtension[];
}

export function createEditorExtensions(opts: EditorExtensionOptions = {}): AnyExtension[] {
  const exts: AnyExtension[] = [
    StarterKit.configure({
      // Replaced by flat, id-preserving versions below.
      heading: false,
      codeBlock: false,
      horizontalRule: false,
      code: false,
      blockquote: false,
      bulletList: false,
      orderedList: false,
      listItem: false,
      listKeymap: false,
      trailingNode: false,
      dropcursor: { color: 'var(--accent)', width: 2 },
      paragraph: { HTMLAttributes: { class: 'tk-block tk-paragraph' } },
      link: { openOnClick: false, autolink: true, HTMLAttributes: { class: 'tk-link' } },
    }),
    InlineCode,
    HeadingBlock.configure({ levels: [1, 2, 3] }),
    Code2,
    Divider,
    BulletItem,
    NumberedItem,
    TodoItem,
    Quote,
    Callout,
    Toggle,
    AtomBlock,
    AnnotationColor,
    BlockId.configure({ generateId: opts.generateId ?? defaultNewId }),
    BlockKeymap,
  ];
  if (opts.placeholder) {
    exts.push(
      Placeholder.configure({
        placeholder: ({ node }) => (node.type.name === NODE.heading ? `Heading ${node.attrs.level}` : "Type '/' for commands"),
      }),
    );
  }
  if (opts.extra) exts.push(...opts.extra);
  return exts;
}

export type { NodeType };
