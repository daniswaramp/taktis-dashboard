import { Extension, type Editor, type Range } from '@tiptap/core';
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion';
import { applyBlockKind } from '@/lib/editor/commands';
import { NODE } from '@/lib/editor/blockDoc';
import { filterSlashItems, SLASH_ITEMS, type SlashItem } from '@/lib/editor/slashItems';

/** Bridge between the ProseMirror suggestion plugin and the React menu. */
export interface SlashController {
  start(props: SuggestionProps<SlashItem, SlashItem>): void;
  update(props: SuggestionProps<SlashItem, SlashItem>): void;
  exit(): void;
  keyDown(props: SuggestionKeyDownProps): boolean;
}

export function runSlashItem(editor: Editor, range: Range, item: SlashItem) {
  editor.chain().focus().deleteRange(range).run();
  applyBlockKind(editor, item.kind);
}

export const SlashCommand = Extension.create<{ controller: SlashController | null }>({
  name: 'slashCommand',
  addOptions() {
    return { controller: null };
  },
  addProseMirrorPlugins() {
    const ctrl = this.options.controller;
    return [
      Suggestion<SlashItem, SlashItem>({
        editor: this.editor,
        char: '/',
        allowedPrefixes: null,
        items: ({ query }) => filterSlashItems(SLASH_ITEMS, query),
        allow: ({ state, range }) => state.doc.resolve(range.from).parent.type.name !== NODE.code,
        command: ({ editor, range, props }) => runSlashItem(editor, range, props),
        render: () => ({
          onStart: (p) => ctrl?.start(p),
          onUpdate: (p) => ctrl?.update(p),
          onExit: () => ctrl?.exit(),
          onKeyDown: (p) => ctrl?.keyDown(p) ?? false,
        }),
      }),
    ];
  },
});
