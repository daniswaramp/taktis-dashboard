'use client';

import './editor.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, ReactNodeViewRenderer, useEditor, useEditorState, type Editor } from '@tiptap/react';
import DragHandle from '@tiptap/extension-drag-handle-react';
import { GripVertical, Moon, Plus, Redo2, RotateCcw, Save, Sun, Undo2 } from 'lucide-react';
import {
  blocksToDoc,
  diffBlocks,
  docToBlocks,
  isEmptyOps,
  summarizeOps,
  type BlockLike,
  type PMDoc,
  type SaveOps,
} from '@/lib/editor/blockDoc';
import { insertBlockBelowAndOpenMenu } from '@/lib/editor/commands';
import { AtomBlock, createEditorExtensions } from '@/lib/editor/extensions';
import { filterSlashItems, SLASH_ITEMS, type SlashItem } from '@/lib/editor/slashItems';
import { setTheme } from '@/lib/theme';
import { AtomView } from './AtomView';
import { BubbleToolbar } from './BubbleToolbar';
import { SlashMenu } from './SlashMenu';
import { runSlashItem, SlashCommand, type SlashController } from './slashExtension';
import type { SuggestionProps } from '@tiptap/suggestion';

interface SlashState {
  props: SuggestionProps<SlashItem, SlashItem>;
  index: number;
}

interface Stats {
  snapshotMs: number;
  diffMs: number;
  updates: number;
}

// Stable references on purpose: @tiptap/extension-drag-handle-react re-registers its ProseMirror plugin
// (which recreates ALL plugin views and aborts the slash menu fetch) whenever computePositionConfig changes identity.
const DRAG_HANDLE_POSITION = { placement: 'left-start' } as const;

const AtomWithView = AtomBlock.extend({
  addNodeView() {
    return ReactNodeViewRenderer(AtomView);
  },
});

export function SpikeEditor({ initialBlocks }: { initialBlocks: BlockLike[] }) {
  const baseline = useRef<BlockLike[]>(initialBlocks);
  const [ops, setOps] = useState<SaveOps | null>(null);
  const [stats, setStats] = useState<Stats>({ snapshotMs: 0, diffMs: 0, updates: 0 });
  const [log, setLog] = useState<string[]>([]);
  const [slash, setSlash] = useState<SlashState | null>(null);
  const slashRef = useRef<SlashState | null>(null);
  const hovered = useRef<{ pos: number; empty: boolean } | null>(null);

  const setSlashState = useCallback((next: SlashState | null) => {
    slashRef.current = next;
    setSlash(next);
  }, []);

  const controller = useMemo<SlashController>(
    () => ({
      start: (props) => setSlashState({ props, index: 0 }),
      update: (props) => {
        const prev = slashRef.current;
        setSlashState({ props, index: Math.min(prev?.index ?? 0, Math.max(0, props.items.length - 1)) });
      },
      exit: () => setSlashState(null),
      keyDown: ({ event }) => {
        const cur = slashRef.current;
        if (!cur) return false;
        const n = cur.props.items.length;
        if (event.key === 'ArrowDown') {
          if (n) setSlashState({ ...cur, index: (cur.index + 1) % n });
          return true;
        }
        if (event.key === 'ArrowUp') {
          if (n) setSlashState({ ...cur, index: (cur.index - 1 + n) % n });
          return true;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          const item = cur.props.items[cur.index];
          if (item) cur.props.command(item);
          return true;
        }
        return false; // Escape is handled by the suggestion plugin itself
      },
    }),
    [setSlashState],
  );

  const extensions = useMemo(
    () =>
      createEditorExtensions({
        placeholder: true,
        extra: [SlashCommand.configure({ controller })],
      }).map((e) => (e.name === 'atomBlock' ? AtomWithView : e)),
    [controller],
  );

  const initialDoc = useMemo<PMDoc>(() => blocksToDoc(initialBlocks), [initialBlocks]);

  const recompute = useCallback((json: PMDoc) => {
    const t0 = performance.now();
    const next = docToBlocks(json);
    const t1 = performance.now();
    const result = diffBlocks(baseline.current, next);
    const t2 = performance.now();
    setOps(result);
    setStats((s) => ({ snapshotMs: t1 - t0, diffMs: t2 - t1, updates: s.updates + 1 }));
    return result;
  }, []);

  // IMPORTANT: keep these options referentially stable. TipTap's useEditor calls editor.setOptions() on every
  // render when it sees new option objects, and that re-creates ProseMirror plugin views, which aborts the
  // slash menu's in-flight suggestion fetch (the menu then never receives its items).
  const recomputeRef = useRef(recompute);
  const editorOptions = useMemo(
    () => ({
      extensions,
      content: initialDoc,
      immediatelyRender: false,
      editorProps: {
        attributes: { class: 'tk-editor', 'aria-label': 'Page content', role: 'textbox', 'aria-multiline': 'true' },
      },
      onCreate: ({ editor: e }: { editor: Editor }) => {
        recomputeRef.current(e.getJSON() as PMDoc);
      },
      onUpdate: ({ editor: e }: { editor: Editor }) => {
        recomputeRef.current(e.getJSON() as PMDoc);
      },
    }),
    [extensions, initialDoc],
  );
  const editor = useEditor(editorOptions);

  const history = useEditorState({
    editor,
    selector: ({ editor: e }) => ({ canUndo: !!e?.can().undo(), canRedo: !!e?.can().redo() }),
  });

  // Test hook (this route is dev-only): lets Playwright inspect the live editor.
  useEffect(() => {
    if (!editor) return;
    (window as unknown as { __spike?: unknown }).__spike = {
      editor,
      blocks: () => docToBlocks(editor.getJSON() as PMDoc),
      ops: () => diffBlocks(baseline.current, docToBlocks(editor.getJSON() as PMDoc)),
    };
  }, [editor]);

  const save = () => {
    if (!editor) return;
    const next = docToBlocks(editor.getJSON() as PMDoc);
    const result = diffBlocks(baseline.current, next);
    baseline.current = next;
    setLog((l) => [`saved: ${isEmptyOps(result) ? 'nothing to do' : summarizeOps(result).join('; ')}`, ...l].slice(0, 6));
    recompute(editor.getJSON() as PMDoc);
  };

  const reset = () => {
    if (!editor) return;
    baseline.current = initialBlocks;
    editor.commands.setContent(initialDoc);
    recompute(editor.getJSON() as PMDoc);
    setLog([]);
  };

  const onNodeChange = useCallback(
    ({ node, pos }: { node: { isTextblock: boolean; content: { size: number } } | null; pos: number }) => {
      hovered.current = node ? { pos, empty: node.isTextblock && node.content.size === 0 } : null;
    },
    [],
  );

  const filtered = slash ? slash.props.items : filterSlashItems(SLASH_ITEMS, '');

  return (
    <div className="flex h-screen flex-col bg-bg text-fg">
      <header className="flex items-center gap-2 border-b border-line px-4 py-2 text-sm">
        <h1 className="mr-2 font-semibold">Editor spike</h1>
        <span className="rounded-md bg-hover px-2 py-0.5 text-xs text-fg-secondary">dev only</span>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" aria-label="Undo" disabled={!history?.canUndo} onClick={() => editor?.chain().focus().undo().run()} className="flex h-8 items-center gap-1.5 rounded-md px-2 text-fg-secondary hover:bg-hover disabled:opacity-40">
            <Undo2 className="size-4" aria-hidden /> Undo
          </button>
          <button type="button" aria-label="Redo" disabled={!history?.canRedo} onClick={() => editor?.chain().focus().redo().run()} className="flex h-8 items-center gap-1.5 rounded-md px-2 text-fg-secondary hover:bg-hover disabled:opacity-40">
            <Redo2 className="size-4" aria-hidden /> Redo
          </button>
          <span className="mx-1 h-5 w-px bg-line" aria-hidden />
          <button type="button" onClick={save} className="flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-on-accent hover:bg-accent-hover">
            <Save className="size-4" aria-hidden /> Save (simulate)
          </button>
          <button type="button" onClick={reset} className="flex h-8 items-center gap-1.5 rounded-md px-2 text-fg-secondary hover:bg-hover">
            <RotateCcw className="size-4" aria-hidden /> Reset
          </button>
          <span className="mx-1 h-5 w-px bg-line" aria-hidden />
          <button type="button" aria-label="Light theme" onClick={() => setTheme('light')} className="flex size-8 items-center justify-center rounded-md text-fg-secondary hover:bg-hover">
            <Sun className="size-4" />
          </button>
          <button type="button" aria-label="Dark theme" onClick={() => setTheme('dark')} className="flex size-8 items-center justify-center rounded-md text-fg-secondary hover:bg-hover">
            <Moon className="size-4" />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <main className="min-w-0 flex-1 overflow-y-auto" data-testid="editor-scroll">
          <div className="mx-auto w-full max-w-[900px] px-24 pb-24 pt-14">
            <EditorContent editor={editor} />
          </div>
        </main>

        <aside className="hidden w-[360px] shrink-0 flex-col overflow-hidden border-l border-line bg-sidebar lg:flex" aria-label="Save operations">
          <div className="border-b border-line px-4 py-3">
            <h2 className="text-sm font-semibold">Pending save ops</h2>
            <p className="mt-0.5 text-xs text-fg-secondary" data-testid="stats">
              {editor ? editor.state.doc.childCount : 0} blocks · snapshot {stats.snapshotMs.toFixed(2)} ms · diff {stats.diffMs.toFixed(2)} ms · {stats.updates} updates
            </p>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 text-xs">
            <div className="flex flex-wrap gap-1.5" data-testid="op-counts">
              {(['create', 'update', 'delete'] as const).map((k) => (
                <span key={k} className="rounded-md border border-line bg-bg px-2 py-0.5 text-fg-secondary">
                  {k} <b className="text-fg">{ops ? ops[k].length : 0}</b>
                </span>
              ))}
              <span className="rounded-md border border-line bg-bg px-2 py-0.5 text-fg-secondary">
                reorder <b className="text-fg">{ops?.reorder ? ops.reorder.moved.length : 0}</b>
              </span>
            </div>
            {ops && isEmptyOps(ops) ? <p className="text-fg-secondary">No changes. Edit the page to see the minimal ops.</p> : null}
            <ul className="space-y-1 font-mono" data-testid="op-lines">
              {ops ? summarizeOps(ops).map((line, i) => <li key={`${i}-${line}`} className="rounded bg-bg px-2 py-1 text-fg">{line}</li>) : null}
            </ul>
            <details>
              <summary className="cursor-pointer text-fg-secondary">Raw ops JSON</summary>
              <pre className="mt-2 max-h-80 overflow-auto rounded-md bg-code p-2 font-mono text-[11px] text-code-fg" data-testid="ops-json">
                {ops ? JSON.stringify(ops, null, 2) : ''}
              </pre>
            </details>
            {log.length ? (
              <div>
                <h3 className="mb-1 font-medium text-fg-secondary">Save log</h3>
                <ul className="space-y-1 text-fg-secondary">
                  {log.map((l, i) => (
                    <li key={`${i}-${l}`}>{l}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </aside>
      </div>

      {editor ? (
        <>
          <BubbleToolbar editor={editor} />
          <DragHandle
            editor={editor}
            computePositionConfig={DRAG_HANDLE_POSITION}
            onNodeChange={onNodeChange}
          >
            <div className="tk-handle" data-testid="drag-handle">
              <button
                type="button"
                aria-label="Add block below"
                className="tk-handle-btn"
                onClick={() => {
                  const h = hovered.current;
                  if (!h) return;
                  if (h.empty) {
                    editor.chain().focus().setTextSelection(h.pos + 1).insertContent('/').run();
                  } else {
                    insertBlockBelowAndOpenMenu(editor, h.pos);
                  }
                }}
              >
                <Plus className="size-4" aria-hidden />
              </button>
              <div className="tk-handle-btn tk-handle-grip" aria-label="Drag to reorder" role="button" tabIndex={-1}>
                <GripVertical className="size-4" aria-hidden />
              </div>
            </div>
          </DragHandle>
        </>
      ) : null}

      {slash ? (
        <SlashMenu
          items={filtered}
          index={slash.index}
          rect={slash.props.clientRect?.() ?? null}
          onHover={(i) => setSlashState({ ...slash, index: i })}
          onPick={(item) => runSlashItem(slash.props.editor, slash.props.range, item)}
        />
      ) : null}
    </div>
  );
}
