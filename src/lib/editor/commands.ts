/** Editor commands shared by the slash menu, the "turn into" menu and the gutter "+" button. */
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { NODE } from './blockDoc';
import { convertBlockAt, type BlockKind } from './extensions';

/**
 * Apply `kind` at the caret. An empty block is converted in place (id preserved); a block that already
 * has text gets a new block of that kind inserted below it. Dividers always end with an empty
 * paragraph below so the caret has somewhere to go.
 */
export function applyBlockKind(editor: Editor, kind: BlockKind): boolean {
  const { state, view } = editor;
  const { $from } = state.selection;
  if ($from.depth < 1) return false;
  const current = $from.node(1);
  const { schema } = state;
  const isEmptyText = current.isTextblock && current.content.size === 0;

  if (kind.node === NODE.divider || kind.node === NODE.atom) {
    const type = schema.nodes[kind.node];
    if (!type) return false;
    const leaf = type.create({ ...kind.attrs, blockId: isEmptyText ? current.attrs.blockId : null });
    const para = schema.nodes[NODE.paragraph].create();
    const from = isEmptyText ? $from.before(1) : $from.after(1);
    const to = $from.after(1);
    const tr = state.tr.replaceWith(from, to, [leaf, para]);
    tr.setSelection(TextSelection.create(tr.doc, from + leaf.nodeSize + 1));
    view.dispatch(tr.scrollIntoView());
    view.focus();
    return true;
  }

  if (isEmptyText) {
    const ok = convertBlockAt(editor, $from.pos, kind);
    view.focus();
    return ok;
  }

  const type = schema.nodes[kind.node];
  if (!type) return false;
  const node = type.create({ ...kind.attrs, blockId: null });
  const at = $from.after(1);
  const tr = state.tr.insert(at, node);
  tr.setSelection(TextSelection.create(tr.doc, at + 1));
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

/** Insert an empty paragraph after the top-level node at `pos`, put the caret in it and open the slash menu. */
export function insertBlockBelowAndOpenMenu(editor: Editor, pos: number): void {
  const { state, view } = editor;
  const node = state.doc.nodeAt(pos);
  if (!node) return;
  const after = pos + node.nodeSize;
  const para = state.schema.nodes[NODE.paragraph].create();
  const tr = state.tr.insert(after, para);
  tr.setSelection(TextSelection.create(tr.doc, after + 1));
  view.dispatch(tr);
  view.focus();
  editor.commands.insertContent('/');
}
