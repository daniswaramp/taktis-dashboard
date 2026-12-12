'use client';

import { useMemo, useRef, useState } from 'react';
import { useEditorState, type Editor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { AtSign, Bold, ChevronDown, Code, Italic, Link as LinkIcon, MessageCircle, Palette, Strikethrough, Underline } from 'lucide-react';
import { ANNOTATION_COLORS, convertBlockAt } from '@/lib/editor/extensions';
import { SLASH_ITEMS } from '@/lib/editor/slashItems';
import { NODE } from '@/lib/editor/blockDoc';

type Panel = 'none' | 'link' | 'color' | 'turn';

const btn = (active: boolean) =>
  `flex size-8 items-center justify-center rounded-md text-fg-secondary transition-colors hover:bg-hover hover:text-fg ${
    active ? 'bg-active text-fg' : ''
  }`;

function normalizeHref(raw: string): string {
  const v = raw.trim();
  if (!v) return '';
  return /^(https?:|mailto:|tel:|\/|#)/i.test(v) ? v : `https://${v}`;
}

// Module-level so BubbleMenu sees stable props (it dispatches a transaction whenever they change identity).
const BUBBLE_PLACEMENT = { placement: 'top', offset: 8 } as const;

function shouldShowBubble({ editor: e, state }: { editor: Editor; state: Editor['state'] }): boolean {
  if (!e.isEditable || state.selection.empty) return false;
  const { $from, $to } = state.selection;
  // No inline formatting inside code blocks or on atom/node selections.
  return $from.parent.isTextblock && $from.parent.type.name !== NODE.code && $to.parent.isTextblock;
}

export interface BubbleToolbarProps {
  editor: Editor;
  onComment?: () => void;
  onMention?: () => void;
}

export function BubbleToolbar({ editor, onComment, onMention }: BubbleToolbarProps) {
  const [panel, setPanel] = useState<Panel>('none');
  const [href, setHref] = useState('');

  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      link: e.isActive('link'),
      color: (e.getAttributes('annotationColor').color as string | undefined) ?? 'default',
      block: e.state.selection.$from.depth > 0 ? e.state.selection.$from.node(1).type.name : '',
      level: e.state.selection.$from.depth > 0 ? Number(e.state.selection.$from.node(1).attrs.level) : 0,
    }),
  });

  // onHide must close any open panel; kept in a ref-backed stable object so the options identity never changes.
  const setPanelRef = useRef(setPanel);
  const bubbleOptions = useMemo(() => ({ ...BUBBLE_PLACEMENT, onHide: () => setPanelRef.current('none') }), []);

  const run = (fn: () => void) => {
    fn();
    setPanel('none');
  };

  const currentLabel = (() => {
    const hit = SLASH_ITEMS.find(
      (i) => i.kind.node === s.block && (i.kind.attrs?.level === undefined || i.kind.attrs.level === s.level),
    );
    return hit?.label ?? 'Text';
  })();

  return (
    <BubbleMenu
      editor={editor}
      options={bubbleOptions}
      shouldShow={shouldShowBubble}
      className="z-40"
    >
      <div
        role="toolbar"
        aria-label="Text formatting"
        className="relative flex items-center gap-0.5 rounded-lg border border-line bg-surface p-1 text-fg shadow-[var(--shadow-card-hover)]"
        onMouseDown={(e) => {
          // Keep the text selection while clicking toolbar buttons (but let the link input take focus).
          if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
        }}
      >
        <button
          type="button"
          onClick={() => setPanel(panel === 'turn' ? 'none' : 'turn')}
          className="flex h-8 items-center gap-1 rounded-md px-2 text-sm text-fg-secondary hover:bg-hover hover:text-fg"
          aria-haspopup="menu"
          aria-expanded={panel === 'turn'}
        >
          {currentLabel}
          <ChevronDown className="size-3.5" aria-hidden />
        </button>
        <span className="mx-1 h-5 w-px bg-line" aria-hidden />

        {panel === 'link' ? (
          <form
            className="flex items-center gap-1 px-1"
            onSubmit={(e) => {
              e.preventDefault();
              const url = normalizeHref(href);
              run(() => {
                const chain = editor.chain().focus().extendMarkRange('link');
                if (url) chain.setLink({ href: url }).run();
                else chain.unsetLink().run();
              });
            }}
          >
            <input
              autoFocus
              value={href}
              onChange={(e) => setHref(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setPanel('none');
                  editor.commands.focus();
                }
              }}
              placeholder="Paste a link…"
              aria-label="Link URL"
              className="h-8 w-56 rounded-md border border-line bg-bg px-2 text-sm text-fg outline-none placeholder:text-fg-tertiary focus:border-accent"
            />
            <button type="submit" className="h-8 rounded-md bg-accent px-2.5 text-sm text-on-accent hover:bg-accent-hover">
              Apply
            </button>
          </form>
        ) : (
          <>
            <button
              type="button"
              className="flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-fg-secondary hover:bg-hover hover:text-fg"
              aria-pressed={s.link}
              onClick={() => {
                setHref((editor.getAttributes('link').href as string | undefined) ?? '');
                setPanel('link');
              }}
            >
              <LinkIcon className="size-4" aria-hidden />
              Link
            </button>
            <span className="mx-1 h-5 w-px bg-line" aria-hidden />
            <button type="button" aria-label="Bold" aria-pressed={s.bold} className={btn(s.bold)} onClick={() => editor.chain().focus().toggleBold().run()}>
              <Bold className="size-4" />
            </button>
            <button type="button" aria-label="Italic" aria-pressed={s.italic} className={btn(s.italic)} onClick={() => editor.chain().focus().toggleItalic().run()}>
              <Italic className="size-4" />
            </button>
            <button type="button" aria-label="Underline" aria-pressed={s.underline} className={btn(s.underline)} onClick={() => editor.chain().focus().toggleUnderline().run()}>
              <Underline className="size-4" />
            </button>
            <button type="button" aria-label="Strikethrough" aria-pressed={s.strike} className={btn(s.strike)} onClick={() => editor.chain().focus().toggleStrike().run()}>
              <Strikethrough className="size-4" />
            </button>
            <button type="button" aria-label="Code" aria-pressed={s.code} className={btn(s.code)} onClick={() => editor.chain().focus().toggleCode().run()}>
              <Code className="size-4" />
            </button>
            <span className="mx-1 h-5 w-px bg-line" aria-hidden />
            <button
              type="button"
              aria-label="Color"
              aria-expanded={panel === 'color'}
              className={btn(panel === 'color' || s.color !== 'default')}
              onClick={() => setPanel(panel === 'color' ? 'none' : 'color')}
            >
              <Palette className="size-4" style={s.color !== 'default' ? { color: `var(--color-text-${s.color.replace('_background', '')})` } : undefined} />
            </button>
            {onComment && (
              <button
                type="button"
                aria-label="Comment"
                title="Comment"
                className={btn(false)}
                onClick={() => run(onComment)}
              >
                <MessageCircle className="size-4" />
              </button>
            )}
            {onMention && (
              <button
                type="button"
                aria-label="Mention"
                title="Mention"
                className={btn(false)}
                onClick={() => run(onMention)}
              >
                <AtSign className="size-4" />
              </button>
            )}
          </>
        )}

        {panel === 'color' ? (
          <div role="menu" aria-label="Color" className="absolute left-0 top-full z-50 mt-2 w-60 rounded-lg border border-line bg-surface p-2 shadow-[var(--shadow-card-hover)]">
            <p className="px-1 pb-1 text-xs font-medium text-fg-secondary">Text color</p>
            <div className="grid grid-cols-5 gap-1">
              <button
                type="button"
                className={`${btn(false)} border border-line text-sm`}
                aria-label="Default color"
                onClick={() => run(() => editor.chain().focus().unsetMark('annotationColor').run())}
              >
                A
              </button>
              {ANNOTATION_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`${c} text`}
                  className={`${btn(s.color === c)} text-sm font-semibold`}
                  style={{ color: `var(--color-text-${c})` }}
                  onClick={() => run(() => editor.chain().focus().setMark('annotationColor', { color: c }).run())}
                >
                  A
                </button>
              ))}
            </div>
            <p className="px-1 pb-1 pt-2 text-xs font-medium text-fg-secondary">Background</p>
            <div className="grid grid-cols-5 gap-1">
              {ANNOTATION_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`${c} background`}
                  className={`flex size-8 items-center justify-center rounded-md text-sm font-semibold ${s.color === `${c}_background` ? 'ring-2 ring-accent' : ''}`}
                  style={{ backgroundColor: `var(--color-bg-${c})`, color: `var(--color-text-${c})` }}
                  onClick={() => run(() => editor.chain().focus().setMark('annotationColor', { color: `${c}_background` }).run())}
                >
                  A
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {panel === 'turn' ? (
          <div role="menu" aria-label="Turn into" className="absolute left-0 top-full z-50 mt-2 max-h-72 w-52 overflow-y-auto rounded-lg border border-line bg-surface p-1 shadow-[var(--shadow-card-hover)]">
            <p className="px-2 pb-1 pt-1.5 text-xs font-medium text-fg-secondary">Turn into</p>
            {SLASH_ITEMS.filter((i) => i.kind.node !== NODE.divider).map((item) => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                className="flex w-full items-center rounded-md px-2 py-1.5 text-left text-sm text-fg hover:bg-hover"
                onClick={() =>
                  run(() => {
                    convertBlockAt(editor, editor.state.selection.from, item.kind);
                  })
                }
              >
                {item.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </BubbleMenu>
  );
}
