'use client';

import './editor.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, ReactNodeViewRenderer, useEditor, type Editor } from '@tiptap/react';
import type { EditorView } from '@tiptap/pm/view';
import type { SuggestionProps } from '@tiptap/suggestion';
import { X } from 'lucide-react';
import {
  blocksToDoc,
  defaultNewId,
  diffBlocks,
  docToBlocks,
  inlineFromSpans,
  isEmptyOps,
  NODE,
  parseInlineMarkdownToSpans,
  type BlockLike,
  type PMDoc,
  type SaveOps,
} from '@/lib/editor/blockDoc';
import { AtomBlock, createEditorExtensions } from '@/lib/editor/extensions';
import { filterSlashItems, SLASH_ITEMS, type SlashItem } from '@/lib/editor/slashItems';
import { parseNotionMarkdownToBlocks } from '@/lib/notion-import';
import type { Block, FileRecord, Page } from '@/lib/types';
import { uploadFileViaSignedUrl } from '../FileBlock';
import { AtomBlockView, EditorEmbedContext } from './AtomBlockView';
import { BubbleToolbar } from './BubbleToolbar';
import { DragHandleGutter } from './DragHandleGutter';
import { MentionMenu } from './MentionMenu';
import { extractOutlineHeadings, PageOutline, type OutlineHeading } from './PageOutline';
import {
  buildMentionItems,
  MentionCommand,
  runMentionItem,
  type MentionController,
  type MentionItem,
} from './mentionExtension';
import { SlashMenu } from './SlashMenu';
import { runSlashItem, SlashCommand, type SlashController } from './slashExtension';

interface SuggestionState<T> {
  props: SuggestionProps<T, T>;
  index: number;
}

function createSuggestionController<T>(
  stateRef: React.RefObject<SuggestionState<T> | null>,
  setState: (next: SuggestionState<T> | null) => void,
) {
  return {
    start: (props: SuggestionProps<T, T>) => setState({ props, index: 0 }),
    update: (props: SuggestionProps<T, T>) => {
      const prev = stateRef.current;
      setState({ props, index: Math.min(prev?.index ?? 0, Math.max(0, props.items.length - 1)) });
    },
    exit: () => setState(null),
    keyDown: ({ event }: { event: KeyboardEvent }) => {
      const cur = stateRef.current;
      if (!cur) return false;
      const n = cur.props.items.length;
      if (event.key === 'ArrowDown') {
        if (n) setState({ ...cur, index: (cur.index + 1) % n });
        return true;
      }
      if (event.key === 'ArrowUp') {
        if (n) setState({ ...cur, index: (cur.index - 1 + n) % n });
        return true;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        const item = cur.props.items[cur.index];
        if (item) cur.props.command(item);
        return true;
      }
      return false;
    },
  };
}

const AtomWithView = AtomBlock.extend({
  addNodeView() {
    return ReactNodeViewRenderer(AtomBlockView);
  },
});

function normalizePastedFile(file: File, index: number): File {
  if (file.name && !/^image\.(png|jpe?g|webp|gif)$/i.test(file.name)) {
    return file;
  }
  const mime = file.type || 'image/png';
  let ext = 'png';
  if (mime === 'image/jpeg' || mime === 'image/jpg') ext = 'jpg';
  else if (mime === 'image/webp') ext = 'webp';
  else if (mime === 'image/gif') ext = 'gif';
  else if (mime === 'image/svg+xml') ext = 'svg';
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const suffix = index > 0 ? `-${index + 1}` : '';
  return new File([file], `image-${stamp}${suffix}.${ext}`, { type: mime });
}

function buildBatchPayload(ops: SaveOps, baseline: Block[], nextBlocks: BlockLike[]) {
  const posById = new Map<string, number>();
  for (const b of baseline) {
    posById.set(b.id, b.position);
  }

  const movedSet = new Set(ops.reorder?.moved ?? []);
  const createdSet = new Set(ops.create.map((c) => c.id));

  // Assign fractional positions to newly created or moved blocks based on surrounding anchors.
  const computedPos = new Map<string, number>();
  for (let i = 0; i < nextBlocks.length; i++) {
    const id = nextBlocks[i].id;
    if (!createdSet.has(id) && !movedSet.has(id)) continue;

    let prevPos: number | null = null;
    for (let j = i - 1; j >= 0; j--) {
      const p = computedPos.get(nextBlocks[j].id) ?? posById.get(nextBlocks[j].id);
      if (p !== undefined) {
        prevPos = p;
        break;
      }
    }
    let nextPos: number | null = null;
    for (let j = i + 1; j < nextBlocks.length; j++) {
      const p = posById.get(nextBlocks[j].id);
      if (p !== undefined && !movedSet.has(nextBlocks[j].id)) {
        nextPos = p;
        break;
      }
    }

    let pos: number;
    if (prevPos !== null && nextPos !== null) {
      pos = (prevPos + nextPos) / 2;
    } else if (prevPos !== null) {
      pos = prevPos + 1;
    } else if (nextPos !== null) {
      pos = nextPos - 1;
    } else {
      pos = i;
    }
    computedPos.set(id, pos);
  }

  return {
    delete: ops.delete,
    create: ops.create.map((c) => ({
      id: c.id,
      type: c.type,
      content: c.content,
      rich_text: c.rich_text,
      position: computedPos.get(c.id) ?? c.index,
    })),
    update: ops.update.map((u) => ({
      id: u.id,
      ...u.patch,
    })),
    reorder: (ops.reorder?.moved ?? []).map((id) => ({
      id,
      position: computedPos.get(id) ?? 0,
    })),
  };
}

export interface PageBlockEditorProps {
  pageId: string;
  readOnly: boolean;
  blocks: Block[];
  files: FileRecord[];
  allPages: Page[];
  members?: string[];
  onBlocksUpdated: (blocks: Block[]) => void;
  onFilesUpdated: (files: FileRecord[]) => void;
  onSelectPage: (pageId: string) => void;
  onReloadPage: () => Promise<void>;
  onPagesRefresh: () => void;
  onActiveBlockChange?: (blockId: string | null) => void;
  onSaveStateChange?: (state: 'idle' | 'saving' | 'error', message?: string) => void;
  onOpenComments?: (blockId: string | null) => void;
}

export function PageBlockEditor({
  pageId,
  readOnly,
  blocks,
  files,
  allPages,
  members = [],
  onBlocksUpdated,
  onFilesUpdated,
  onSelectPage,
  onReloadPage,
  onPagesRefresh,
  onActiveBlockChange,
  onSaveStateChange,
  onOpenComments,
}: PageBlockEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const baselineRef = useRef<Block[]>(blocks);
  const saveTimerRef = useRef<number | null>(null);
  const savingRef = useRef(false);
  const queuedSaveRef = useRef(false);
  const mountedPageIdRef = useRef(pageId);
  mountedPageIdRef.current = pageId;
  const membersRef = useRef<string[]>(members);
  membersRef.current = members;
  const allPagesRef = useRef<Page[]>(allPages);
  allPagesRef.current = allPages;
  const filesRef = useRef<FileRecord[]>(files);
  filesRef.current = files;
  const onFilesUpdatedRef = useRef(onFilesUpdated);
  onFilesUpdatedRef.current = onFilesUpdated;

  const [uploadNotice, setUploadNotice] = useState<{ kind: 'uploading' | 'error'; message: string } | null>(null);
  const [outlineHeadings, setOutlineHeadings] = useState<OutlineHeading[]>([]);

  const [slash, setSlash] = useState<SuggestionState<SlashItem> | null>(null);
  const slashRef = useRef<SuggestionState<SlashItem> | null>(null);
  const setSlashState = useCallback((next: SuggestionState<SlashItem> | null) => {
    slashRef.current = next;
    setSlash(next);
  }, []);

  const [mention, setMention] = useState<SuggestionState<MentionItem> | null>(null);
  const mentionRef = useRef<SuggestionState<MentionItem> | null>(null);
  const setMentionState = useCallback((next: SuggestionState<MentionItem> | null) => {
    mentionRef.current = next;
    setMention(next);
  }, []);

  const controller = useMemo<SlashController>(
    () => createSuggestionController(slashRef, setSlashState),
    [setSlashState]
  );

  const mentionController = useMemo<MentionController>(
    () => createSuggestionController(mentionRef, setMentionState),
    [setMentionState]
  );

  const extensions = useMemo(
    () =>
      createEditorExtensions({
        placeholder: !readOnly,
        extra: readOnly
          ? []
          : [
              SlashCommand.configure({ controller }),
              MentionCommand.configure({
                controller: mentionController,
                getItems: (query) => buildMentionItems(membersRef.current, allPagesRef.current, query),
              }),
            ],
      }).map((e) => (e.name === 'atomBlock' ? AtomWithView : e)),
    [controller, mentionController, readOnly]
  );

  const initialDoc = useMemo<PMDoc>(() => blocksToDoc(blocks), [pageId]); // eslint-disable-line react-hooks/exhaustive-deps

  const flushSave = useCallback(
    async (editorInstance: Editor, keepalive = false) => {
      if (readOnly) return;
      if (editorInstance.view.composing) return;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      const nextBlocks = docToBlocks(editorInstance.getJSON() as PMDoc);
      const ops = diffBlocks(baselineRef.current, nextBlocks);
      if (isEmptyOps(ops)) return;

      if (savingRef.current) {
        queuedSaveRef.current = true;
        return;
      }

      savingRef.current = true;
      onSaveStateChange?.('saving');
      const targetPageId = mountedPageIdRef.current;
      const payload = buildBatchPayload(ops, baselineRef.current, nextBlocks);

      try {
        const res = await fetch(`/api/v1/pages/${targetPageId}/blocks/batch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          keepalive,
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error((err as { error?: string }).error || 'Failed to save changes');
        }
        const data = (await res.json()) as { blocks: Block[] };
        if (mountedPageIdRef.current === targetPageId) {
          baselineRef.current = data.blocks;
          onBlocksUpdated(data.blocks);
          onSaveStateChange?.('idle');
        }
      } catch (err) {
        if (mountedPageIdRef.current === targetPageId) {
          onSaveStateChange?.('error', err instanceof Error ? err.message : 'Failed to save changes');
        }
      } finally {
        savingRef.current = false;
        if (queuedSaveRef.current) {
          queuedSaveRef.current = false;
          void flushSave(editorInstance);
        }
      }
    },
    [readOnly, onBlocksUpdated, onSaveStateChange]
  );

  const flushSaveRef = useRef(flushSave);
  flushSaveRef.current = flushSave;

  const scheduleSave = useCallback((editorInstance: Editor) => {
    if (readOnly || editorInstance.view.composing) return;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      void flushSaveRef.current(editorInstance);
    }, 600);
  }, [readOnly]);

  const scheduleSaveRef = useRef(scheduleSave);
  scheduleSaveRef.current = scheduleSave;

  const onActiveBlockChangeRef = useRef(onActiveBlockChange);
  onActiveBlockChangeRef.current = onActiveBlockChange;

  const insertMarkdownRef = useRef<(markdown: string) => Promise<void>>(async () => {});
  const uploadFilesRef = useRef<(incoming: File[], dropPos?: number | null) => Promise<void>>(async () => {});
  const editorRef = useRef<Editor | null>(null);

  const editorOptions = useMemo(
    () => ({
      extensions,
      content: initialDoc,
      editable: !readOnly,
      immediatelyRender: false,
      editorProps: {
        attributes: {
          class: 'tk-editor',
          'aria-label': 'Page content',
          role: 'textbox',
          'aria-multiline': 'true',
        },
        handlePaste: (_view: unknown, event: ClipboardEvent) => {
          if (readOnly) return false;
          const items = Array.from(event.clipboardData?.items ?? []);
          const itemImages = items
            .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
            .map((item) => item.getAsFile())
            .filter((f): f is File => Boolean(f));
          const pastedImages =
            itemImages.length > 0
              ? itemImages
              : Array.from(event.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
          if (pastedImages.length > 0) {
            event.preventDefault();
            void uploadFilesRef.current(pastedImages);
            return true;
          }

          const pasted = event.clipboardData?.getData('text/plain') ?? '';
          if (!pasted) return false;
          const html = event.clipboardData?.getData('text/html') ?? '';

          if (pasted.includes('\n')) {
            const isMdBlock = /(^|\n)\s*(#{1,3}\s+|[-*+]\s+|\d+\.\s+|>\s+|```|---|\*\*\*|<aside)/m.test(pasted);
            const hasPlainInlineMd = !html && Boolean(parseInlineMarkdownToSpans(pasted));
            if (!isMdBlock && !hasPlainInlineMd) return false;
            event.preventDefault();
            void insertMarkdownRef.current(pasted);
            return true;
          }

          if (!html) {
            const spans = parseInlineMarkdownToSpans(pasted);
            if (spans && spans.length > 0 && editorRef.current) {
              event.preventDefault();
              editorRef.current.commands.insertContent(inlineFromSpans(spans));
              return true;
            }
          }
          return false;
        },
        handleDrop: (view: EditorView, event: DragEvent, _slice: unknown, moved: boolean) => {
          if (readOnly || moved) return false;
          const dropped = Array.from(event.dataTransfer?.files ?? []);
          if (dropped.length === 0) return false;
          event.preventDefault();
          const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
          void uploadFilesRef.current(dropped, coords?.pos ?? null);
          return true;
        },
      },
      onUpdate: ({ editor: e }: { editor: Editor }) => {
        setOutlineHeadings(extractOutlineHeadings(e));
        scheduleSaveRef.current(e);
      },
      onSelectionUpdate: ({ editor: e }: { editor: Editor }) => {
        const { $from } = e.state.selection;
        const blockId = $from.depth >= 1 ? ($from.node(1).attrs.blockId as string | null) : null;
        onActiveBlockChangeRef.current?.(blockId);
      },
      onBlur: ({ editor: e }: { editor: Editor }) => {
        onActiveBlockChangeRef.current?.(null);
        void flushSaveRef.current(e);
      },
    }),
    [extensions, initialDoc, readOnly]
  );

  const editor = useEditor(editorOptions);
  editorRef.current = editor;

  useEffect(() => {
    setOutlineHeadings(extractOutlineHeadings(editor));
  }, [editor, pageId, blocks]);

  const insertMarkdownToPage = useCallback(
    async (markdown: string) => {
      if (readOnly) return;
      const parsed = parseNotionMarkdownToBlocks(markdown);
      const validBlocks = parsed.blocks.filter(
        (b) => b.type !== 'file' && b.type !== 'child_page' && b.type !== 'database_view'
      );
      if (validBlocks.length === 0) return;
      if (editor) {
        await flushSaveRef.current(editor);
      }
      const res = await fetch(`/api/v1/pages/${pageId}/blocks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blocks: validBlocks }),
      });
      if (res.ok) {
        await onReloadPage();
      }
    },
    [readOnly, editor, pageId, onReloadPage]
  );
  insertMarkdownRef.current = insertMarkdownToPage;

  const uploadAndInsertFiles = useCallback(
    async (incoming: File[], dropPos: number | null = null) => {
      if (readOnly || incoming.length === 0) return;
      const targetPageId = mountedPageIdRef.current;
      const ed = editorRef.current;
      if (!ed || ed.isDestroyed) return;

      setUploadNotice({
        kind: 'uploading',
        message: incoming.length === 1 ? `Uploading ${normalizePastedFile(incoming[0], 0).name}…` : `Uploading ${incoming.length} files…`,
      });

      let lastInsertedBlockId: string | null = null;
      try {
        for (let idx = 0; idx < incoming.length; idx++) {
          if (mountedPageIdRef.current !== targetPageId) return;
          const namedFile = normalizePastedFile(incoming[idx], idx);
          // Do not pass blockId yet because the file atom block is not in Postgres yet.
          const uploaded = await uploadFileViaSignedUrl(namedFile, { pageId: targetPageId });
          if (mountedPageIdRef.current !== targetPageId) return;

          filesRef.current = [uploaded, ...filesRef.current];
          onFilesUpdatedRef.current(filesRef.current);

          const activeEd = editorRef.current;
          if (!activeEd || activeEd.isDestroyed) return;
          const { state } = activeEd;
          const atomType = state.schema.nodes[NODE.atom];
          const paraType = state.schema.nodes[NODE.paragraph];
          if (!atomType) continue;

          const newBlockId = defaultNewId();
          const atomNode = atomType.create({
            blockId: newBlockId,
            blockType: 'file',
            content: { file_id: uploaded.id },
          });

          const tr = state.tr;
          let replacedEmptyPara = false;

          if (lastInsertedBlockId) {
            let afterOffset = tr.doc.content.size;
            let offset = 0;
            for (let i = 0; i < tr.doc.childCount; i++) {
              const child = tr.doc.child(i);
              if (child.attrs?.blockId === lastInsertedBlockId) {
                afterOffset = offset + child.nodeSize;
                break;
              }
              offset += child.nodeSize;
            }
            tr.insert(afterOffset, atomNode);
          } else if (dropPos !== null) {
            const clamped = Math.max(0, Math.min(dropPos, tr.doc.content.size));
            const $drop = tr.doc.resolve(clamped);
            const insertAt = $drop.depth >= 1 ? $drop.after(1) : tr.doc.content.size;
            tr.insert(insertAt, atomNode);
          } else {
            const { $from } = state.selection;
            if ($from.depth >= 1 && $from.parent.type.name === NODE.paragraph && $from.parent.content.size === 0) {
              tr.replaceWith($from.before(1), $from.after(1), atomNode);
              replacedEmptyPara = true;
            } else {
              const insertAt = $from.depth >= 1 ? $from.after(1) : tr.doc.content.size;
              tr.insert(insertAt, atomNode);
            }
          }

          const lastChild = tr.doc.lastChild;
          if (paraType && lastChild?.attrs?.blockId === newBlockId) {
            tr.insert(tr.doc.content.size, paraType.create({ blockId: defaultNewId(), extra: null }));
          }

          if (replacedEmptyPara && idx === incoming.length - 1) {
            tr.scrollIntoView();
          }
          activeEd.view.dispatch(tr.scrollIntoView());
          lastInsertedBlockId = newBlockId;
        }

        if (mountedPageIdRef.current === targetPageId) {
          setUploadNotice(null);
          const activeEd = editorRef.current;
          if (activeEd && !activeEd.isDestroyed) {
            await flushSaveRef.current(activeEd);
          }
        }
      } catch (err) {
        if (mountedPageIdRef.current === targetPageId) {
          setUploadNotice({
            kind: 'error',
            message: err instanceof Error ? err.message : 'Failed to upload image',
          });
        }
      }
    },
    [readOnly]
  );
  uploadFilesRef.current = uploadAndInsertFiles;

  // Reset editor document when switching to a different page
  useEffect(() => {
    baselineRef.current = blocks;
    if (editor) {
      editor.commands.setContent(blocksToDoc(blocks));
    }
  }, [pageId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Merge external/realtime block updates without clobbering the block currently being edited
  useEffect(() => {
    if (!editor) return;
    if (blocks === baselineRef.current) return;
    const prevById = new Map(baselineRef.current.map((b) => [b.id, b]));
    const changed = blocks.some((b) => {
      const prev = prevById.get(b.id);
      return !prev || JSON.stringify(prev.content) !== JSON.stringify(b.content) || prev.type !== b.type;
    }) || blocks.length !== baselineRef.current.length;

    if (!changed) return;

    const { $from } = editor.state.selection;
    const activeBlockId = editor.isFocused && $from.depth >= 1 ? ($from.node(1).attrs.blockId as string | null) : null;

    if (!activeBlockId) {
      baselineRef.current = blocks;
      const currentOps = diffBlocks(
        docToBlocks(editor.getJSON() as PMDoc),
        blocks.map((b) => ({ id: b.id, type: b.type, content: b.content, rich_text: b.rich_text ?? null }))
      );
      if (!isEmptyOps(currentOps)) {
        editor.commands.setContent(blocksToDoc(blocks));
      }
      return;
    }

    // Merge only blocks that are NOT the active block
    const nextDoc = blocksToDoc(blocks);
    const { doc, tr } = editor.state;
    const incomingById = new Map(nextDoc.content.map((n) => [String(n.attrs?.blockId ?? ''), n]));
    let offset = 0;
    let mutated = false;
    for (let i = 0; i < doc.childCount; i++) {
      const child = doc.child(i);
      const id = String(child.attrs.blockId ?? '');
      if (id && id !== activeBlockId && incomingById.has(id)) {
        const incoming = incomingById.get(id)!;
        const incomingNode = editor.schema.nodeFromJSON(incoming);
        if (!child.eq(incomingNode)) {
          const mappedFrom = tr.mapping.map(offset);
          tr.replaceWith(mappedFrom, mappedFrom + child.nodeSize, incomingNode);
          mutated = true;
        }
      }
      offset += child.nodeSize;
    }
    if (mutated) {
      editor.view.dispatch(tr);
    }
    baselineRef.current = blocks;
  }, [blocks, editor]);

  // Flush pending changes on page unload / tab hide
  useEffect(() => {
    if (!editor || readOnly) return;
    const onUnload = () => {
      void flushSaveRef.current(editor, true);
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      void flushSaveRef.current(editor, true);
    };
  }, [editor, readOnly]);

  const embedCtx = useMemo(
    () => ({
      pageId,
      readOnly,
      files,
      allPages,
      onFilesUpdated,
      onSelectPage,
      onInsertMarkdownToPage: insertMarkdownToPage,
      onPagesRefresh,
    }),
    [pageId, readOnly, files, allPages, onFilesUpdated, onSelectPage, insertMarkdownToPage, onPagesRefresh]
  );

  const filtered = slash ? slash.props.items : filterSlashItems(SLASH_ITEMS, '');

  return (
    <EditorEmbedContext.Provider value={embedCtx}>
      <div ref={containerRef} className="relative pl-12">
        {uploadNotice && (
          <div
            role="status"
            className={`mb-2 flex items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-xs ${
              uploadNotice.kind === 'error'
                ? 'border-danger/30 bg-danger-subtle text-danger-fg'
                : 'border-line bg-sidebar text-fg-secondary'
            }`}
          >
            <span>{uploadNotice.message}</span>
            {uploadNotice.kind === 'error' && (
              <button
                type="button"
                aria-label="Dismiss upload error"
                onClick={() => setUploadNotice(null)}
                className="rounded p-0.5 hover:bg-hover"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            )}
          </div>
        )}
        <EditorContent editor={editor} />
        {editor && !readOnly && (
          <div
            aria-hidden="true"
            onClick={() => {
              if (!editor || editor.isDestroyed) return;
              const { doc, schema } = editor.state;
              const last = doc.lastChild;
              if (!last || !last.isTextblock) {
                const pos = doc.content.size;
                const paraType = schema.nodes[NODE.paragraph];
                if (paraType) {
                  editor
                    .chain()
                    .insertContentAt(pos, { type: NODE.paragraph, attrs: { blockId: null, extra: null } })
                    .focus(pos + 1)
                    .run();
                  return;
                }
              }
              editor.chain().focus('end').run();
            }}
            className="min-h-[84px] cursor-text"
          />
        )}
        <PageOutline headings={outlineHeadings} editor={editor} />
        {editor && !readOnly && (
          <>
            <BubbleToolbar
              editor={editor}
              onComment={
                onOpenComments
                  ? () => {
                      const { $from } = editor.state.selection;
                      const blockId = $from.depth >= 1 ? ($from.node(1).attrs.blockId as string | null) : null;
                      onOpenComments(blockId);
                    }
                  : undefined
              }
              onMention={() => {
                const end = editor.state.selection.to;
                editor.chain().focus().setTextSelection(end).insertContent('@').run();
              }}
            />
            <DragHandleGutter editor={editor} containerRef={containerRef} readOnly={readOnly} />
          </>
        )}
        {slash && !readOnly && (
          <SlashMenu
            items={filtered}
            index={slash.index}
            rect={slash.props.clientRect?.() ?? null}
            onHover={(i) => setSlashState({ ...slash, index: i })}
            onPick={(item) => runSlashItem(slash.props.editor, slash.props.range, item)}
          />
        )}
        {mention && !readOnly && (
          <MentionMenu
            items={mention.props.items}
            index={mention.index}
            rect={mention.props.clientRect?.() ?? null}
            onHover={(i) => setMentionState({ ...mention, index: i })}
            onPick={(item) => runMentionItem(mention.props.editor, mention.props.range, item)}
          />
        )}
      </div>
    </EditorEmbedContext.Provider>
  );
}
