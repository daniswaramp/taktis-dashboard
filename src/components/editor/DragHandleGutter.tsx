'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { GripVertical, Plus } from 'lucide-react';
import { NODE } from '@/lib/editor/blockDoc';
import { insertBlockBelowAndOpenMenu } from '@/lib/editor/commands';

interface HoveredBlock {
  pos: number;
  top: number;
  empty: boolean;
}

interface HoveredGap {
  pos: number;
  y: number;
}

interface DropTarget {
  index: number;
  y: number;
}

function getTopLevelBlocks(editor: Editor): Array<{ pos: number; size: number; rect: DOMRect; empty: boolean; isAtom: boolean }> {
  const result: Array<{ pos: number; size: number; rect: DOMRect; empty: boolean; isAtom: boolean }> = [];
  const { doc } = editor.state;
  let offset = 0;
  for (let i = 0; i < doc.childCount; i++) {
    const child = doc.child(i);
    const dom = editor.view.nodeDOM(offset);
    if (dom instanceof HTMLElement) {
      result.push({
        pos: offset,
        size: child.nodeSize,
        rect: dom.getBoundingClientRect(),
        empty: child.isTextblock && child.content.size === 0,
        isAtom: child.isAtom,
      });
    }
    offset += child.nodeSize;
  }
  return result;
}

export function DragHandleGutter({
  editor,
  containerRef,
  readOnly = false,
}: {
  editor: Editor;
  containerRef: React.RefObject<HTMLDivElement | null>;
  readOnly?: boolean;
}) {
  const [hovered, setHovered] = useState<HoveredBlock | null>(null);
  const [hoveredGap, setHoveredGap] = useState<HoveredGap | null>(null);
  const [dropLine, setDropLine] = useState<DropTarget | null>(null);
  const draggingPosRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const cancelHide = () => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const scheduleHide = () => {
    cancelHide();
    hideTimerRef.current = window.setTimeout(() => {
      if (draggingPosRef.current === null) {
        setHovered(null);
        setHoveredGap(null);
      }
    }, 150);
  };

  const findGapAtY = useCallback(
    (clientY: number): HoveredGap | null => {
      const container = containerRef.current;
      if (!container) return null;
      const blocks = getTopLevelBlocks(editor);
      if (blocks.length === 0) return null;
      const containerRect = container.getBoundingClientRect();

      if (blocks[0].isAtom && clientY >= blocks[0].rect.top - 10 && clientY <= blocks[0].rect.top + 6) {
        return { pos: blocks[0].pos, y: blocks[0].rect.top - containerRect.top - 2 };
      }

      for (let i = 0; i < blocks.length - 1; i++) {
        const upper = blocks[i];
        const lower = blocks[i + 1];
        if (!upper.isAtom && !lower.isAtom) continue;
        if (clientY >= upper.rect.bottom - 8 && clientY <= lower.rect.top + 8) {
          const midY = (upper.rect.bottom + lower.rect.top) / 2 - containerRect.top;
          return { pos: lower.pos, y: midY };
        }
      }

      const last = blocks[blocks.length - 1];
      if (last.isAtom && clientY > last.rect.bottom - 4 && clientY <= last.rect.bottom + 24) {
        return { pos: editor.state.doc.content.size, y: last.rect.bottom - containerRect.top + 2 };
      }
      return null;
    },
    [editor, containerRef]
  );

  const findBlockAtY = useCallback(
    (clientY: number) => {
      const container = containerRef.current;
      if (!container) return null;
      const blocks = getTopLevelBlocks(editor);
      if (blocks.length === 0) return null;
      let match = blocks.find((b) => clientY >= b.rect.top - 4 && clientY <= b.rect.bottom + 4);
      if (!match) {
        // Pick closest if between blocks
        match = blocks.reduce((best, b) =>
          Math.abs((b.rect.top + b.rect.bottom) / 2 - clientY) <
          Math.abs((best.rect.top + best.rect.bottom) / 2 - clientY)
            ? b
            : best
        );
      }
      const containerRect = container.getBoundingClientRect();
      return {
        pos: match.pos,
        top: match.rect.top - containerRect.top,
        empty: match.empty,
      };
    },
    [editor, containerRef]
  );

  useEffect(() => {
    if (readOnly) return;
    const container = containerRef.current;
    if (!container) return;

    const onMouseMove = (e: MouseEvent) => {
      cancelHide();
      const found = findBlockAtY(e.clientY);
      setHovered(found);
      setHoveredGap(draggingPosRef.current === null ? findGapAtY(e.clientY) : null);
    };

    const onMouseLeave = () => scheduleHide();

    const onDragOver = (e: DragEvent) => {
      if (draggingPosRef.current === null) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      const blocks = getTopLevelBlocks(editor);
      const containerRect = container.getBoundingClientRect();
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        const mid = (b.rect.top + b.rect.bottom) / 2;
        if (e.clientY < mid) {
          setDropLine({ index: i, y: b.rect.top - containerRect.top });
          return;
        }
      }
      const last = blocks[blocks.length - 1];
      if (last) {
        setDropLine({ index: blocks.length, y: last.rect.bottom - containerRect.top });
      }
    };

    const onDrop = (e: DragEvent) => {
      const fromPos = draggingPosRef.current;
      draggingPosRef.current = null;
      if (fromPos === null) return;
      e.preventDefault();
      const blocks = getTopLevelBlocks(editor);
      const targetIdx = dropLine?.index ?? blocks.length;
      setDropLine(null);

      const sourceNode = editor.state.doc.nodeAt(fromPos);
      if (!sourceNode) return;
      const toPos = targetIdx < blocks.length ? blocks[targetIdx].pos : editor.state.doc.content.size;
      if (toPos === fromPos || toPos === fromPos + sourceNode.nodeSize) return;

      const tr = editor.state.tr;
      const insertAt = toPos > fromPos ? toPos - sourceNode.nodeSize : toPos;
      tr.delete(fromPos, fromPos + sourceNode.nodeSize);
      tr.insert(insertAt, sourceNode);
      editor.view.dispatch(tr.scrollIntoView());
      editor.view.focus();
    };

    const onDragEnd = () => {
      draggingPosRef.current = null;
      setDropLine(null);
    };

    container.addEventListener('mousemove', onMouseMove);
    container.addEventListener('mouseleave', onMouseLeave);
    container.addEventListener('dragover', onDragOver);
    container.addEventListener('drop', onDrop);
    window.addEventListener('dragend', onDragEnd);
    return () => {
      cancelHide();
      container.removeEventListener('mousemove', onMouseMove);
      container.removeEventListener('mouseleave', onMouseLeave);
      container.removeEventListener('dragover', onDragOver);
      container.removeEventListener('drop', onDrop);
      window.removeEventListener('dragend', onDragEnd);
    };
  }, [editor, containerRef, readOnly, findBlockAtY, findGapAtY, dropLine]);

  if (readOnly) return null;

  const insertLineAtGap = (gapPos: number) => {
    setHoveredGap(null);
    editor
      .chain()
      .insertContentAt(gapPos, { type: NODE.paragraph, attrs: { blockId: null, extra: null } })
      .focus(gapPos + 1)
      .run();
  };

  return (
    <>
      {hoveredGap && !dropLine && (
        <button
          type="button"
          aria-label="Insert line between blocks"
          title="Click to insert a text line here"
          onMouseEnter={cancelHide}
          onMouseLeave={scheduleHide}
          onClick={() => insertLineAtGap(hoveredGap.pos)}
          style={{ top: hoveredGap.y - 8 }}
          className="group/gap absolute left-12 right-0 z-10 flex h-4 cursor-pointer items-center outline-none"
        >
          <span className="h-[1.5px] flex-1 rounded-full bg-accent/40 transition-colors group-hover/gap:bg-accent" />
          <span className="mx-1.5 inline-flex items-center gap-1 rounded-full border border-accent/40 bg-surface px-2 py-0.5 text-[10px] font-medium text-accent shadow-xs group-hover/gap:border-accent group-hover/gap:bg-accent group-hover/gap:text-on-accent">
            <Plus className="h-2.5 w-2.5" aria-hidden />
            <span>Insert line</span>
          </span>
          <span className="h-[1.5px] flex-1 rounded-full bg-accent/40 transition-colors group-hover/gap:bg-accent" />
        </button>
      )}
      {hovered && (
        <div
          className="tk-handle absolute left-2 z-20 flex items-center gap-0.5 transition-[top] duration-75"
          style={{ top: Math.max(0, hovered.top + 2) }}
          onMouseEnter={cancelHide}
          onMouseLeave={scheduleHide}
          data-testid="drag-handle"
        >
          <button
            type="button"
            aria-label="Add block below"
            className="tk-handle-btn flex size-6 items-center justify-center rounded text-fg-tertiary hover:bg-hover hover:text-fg"
            onClick={() => {
              if (hovered.empty) {
                editor.chain().focus().setTextSelection(hovered.pos + 1).insertContent('/').run();
              } else {
                insertBlockBelowAndOpenMenu(editor, hovered.pos);
              }
            }}
          >
            <Plus className="size-4" aria-hidden />
          </button>
          <div
            draggable
            aria-label="Drag to reorder"
            role="button"
            tabIndex={-1}
            className="tk-handle-btn tk-handle-grip flex size-6 cursor-grab items-center justify-center rounded text-fg-tertiary hover:bg-hover hover:text-fg active:cursor-grabbing"
            onDragStart={(e) => {
              draggingPosRef.current = hovered.pos;
              if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(hovered.pos));
              }
            }}
          >
            <GripVertical className="size-4" aria-hidden />
          </div>
        </div>
      )}
      {dropLine && (
        <div
          className="pointer-events-none absolute left-14 right-4 z-30 h-0.5 rounded-full bg-accent"
          style={{ top: dropLine.y }}
        />
      )}
    </>
  );
}
