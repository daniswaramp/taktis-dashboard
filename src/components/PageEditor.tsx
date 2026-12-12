'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ArrowUpRight, MessageCircle } from 'lucide-react';
import { hasMarkdownSyntax, renderInlineMarkdown } from '@/lib/markdown';
import { parseNotionMarkdownToBlocks, stripNotionId } from '@/lib/notion-import';
import { DEFAULT_COVER_URL } from '@/lib/page-covers';
import {
  type BacklinkItem,
  type Block,
  type BlockType,
  type FileRecord,
  type KanbanContent,
  type Page,
  type PageSettings,
  type ReminderContent,
} from '@/lib/types';
import { DatabaseView } from './DatabaseView';
import { PageCover } from './editor/PageCover';
import { FileBlock, uploadFileViaSignedUrl } from './FileBlock';
import { createDefaultKanbanContent, KanbanBlock } from './KanbanBlock';
import { PageIcon, PageIconPicker } from './PageIconPicker';
import { filterSlashCommands, SlashMenu, type SlashCommandItem } from './SlashMenu';

const PageBlockEditor = dynamic(
  () => import('./editor/PageBlockEditor').then((m) => m.PageBlockEditor),
  { ssr: false }
);

const USE_TIPTAP_EDITOR = process.env.NEXT_PUBLIC_EDITOR_V1 !== '1';

const TEXT_SPLIT_TYPES: ReadonlySet<BlockType> = new Set([
  'paragraph',
  'heading_1',
  'heading_2',
  'heading_3',
  'bullet_list',
  'numbered_list',
  'todo',
  'quote',
  'callout',
]);

function getDefaultContent(type: BlockType): Record<string, unknown> {
  switch (type) {
    case 'paragraph':
    case 'heading_1':
    case 'heading_2':
    case 'heading_3':
    case 'bullet_list':
    case 'numbered_list':
    case 'quote':
      return { text: '' };
    case 'todo':
      return { text: '', checked: false };
    case 'toggle':
      return { title: '', body: '', open: false };
    case 'callout':
      return { text: '', icon: '💡' };
    case 'code':
      return { text: '', language: 'plaintext' };
    case 'divider':
      return {};
    case 'table':
      return { rows: [['Name', 'Notes'], ['', '']], has_header: true };
    case 'kanban':
      return createDefaultKanbanContent() as unknown as Record<string, unknown>;
    case 'reminder':
      return { title: '', due_at: null, completed: false, note: '' };
    case 'file':
      return { file_id: null };
    case 'file_folder':
      return { title: 'File Folder', description: '', view: 'grid', categories: [], items: [] };
    case 'columns':
      return {
        count: 2,
        widths: [50, 50],
        columns: [
          { id: 'col-1', items: [] },
          { id: 'col-2', items: [] },
        ],
      };
    case 'child_page':
      return { title: 'Untitled' };
    case 'database_view':
      return { database_id: '', view_id: null };
  }
}

export function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

export function fromDatetimeLocalValue(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function getBlockText(block: Block): string {
  const val = block.content?.text;
  return typeof val === 'string' ? val : '';
}

function AutoResizeTextarea({
  value,
  onChange,
  onKeyDown,
  onPaste,
  onFocus,
  onBlur,
  onNavigateLink,
  plainTextOnly = false,
  placeholder,
  className,
  textareaRef,
  ariaLabel,
}: {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onNavigateLink?: (target: string, label: string) => void;
  plainTextOnly?: boolean;
  placeholder?: string;
  className?: string;
  textareaRef?: (el: HTMLTextAreaElement | null) => void;
  ariaLabel?: string;
}) {
  const localRef = useRef<HTMLTextAreaElement | null>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    const el = localRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value, editing]);

  const showPreview = !plainTextOnly && !editing && value.length > 0 && hasMarkdownSyntax(value);

  return (
    <div className="relative min-w-0 flex-1 w-full">
      {showPreview && (
        <div
          role="textbox"
          aria-label={ariaLabel}
          onClick={() => {
            if (typeof window !== 'undefined' && window.getSelection()?.toString()) return;
            setEditing(true);
            requestAnimationFrame(() => localRef.current?.focus());
          }}
          className={`w-full cursor-text whitespace-pre-wrap break-words ${className ?? ''}`}
        >
          {renderInlineMarkdown(value, { onNavigateLink })}
        </div>
      )}
      <textarea
        ref={(el) => {
          localRef.current = el;
          textareaRef?.(el);
        }}
        rows={1}
        value={value}
        onChange={onChange}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onFocus={() => {
          setEditing(true);
          onFocus?.();
        }}
        onBlur={() => {
          setEditing(false);
          onBlur?.();
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={
          showPreview
            ? 'pointer-events-none absolute left-0 top-0 h-px w-px overflow-hidden opacity-0'
            : `w-full resize-none overflow-hidden bg-transparent outline-none ${className ?? ''}`
        }
      />
    </div>
  );
}

interface SlashState {
  blockId: string;
  slashIndex: number;
  cursorPos: number;
  query: string;
  selectedIndex: number;
}

interface PageEditorProps {
  page: Page;
  blocks: Block[];
  files: FileRecord[];
  allPages: Page[];
  templates: Page[];
  onPageMetaUpdated: (updated: Page) => void;
  onBlocksUpdated: (nextBlocks: Block[]) => void;
  onFilesUpdated: (nextFiles: FileRecord[]) => void;
  onSelectPage: (pageId: string) => void;
  onCreateSubPage: (parentId: string) => Promise<void>;
  /** Moves the page to Trash (no confirmation; the shell offers Undo). */
  onDeletePage: (pageId: string) => Promise<void>;
  /** True while the page is in Trash: everything is shown but nothing can be edited. */
  readOnly?: boolean;
  onReloadPage: () => Promise<void>;
  onPagesRefresh: () => void;
  onDirtyBlockChange: (blockId: string, dirty: boolean) => void;
  onActiveBlockChange: (blockId: string | null) => void;
  onDirtyPageMetaChange: (dirty: boolean) => void;
  backlinks?: BacklinkItem[];
  members?: string[];
  onOpenComments?: (blockId: string | null) => void;
}

export function PageEditor({
  page,
  blocks,
  files,
  allPages,
  templates,
  onPageMetaUpdated,
  onBlocksUpdated,
  onFilesUpdated,
  onSelectPage,
  onCreateSubPage,
  onDeletePage,
  readOnly = false,
  onReloadPage,
  onPagesRefresh,
  onDirtyBlockChange,
  onActiveBlockChange,
  onDirtyPageMetaChange,
  backlinks = [],
  members = [],
  onOpenComments,
}: PageEditorProps) {
  const [backlinksOpen, setBacklinksOpen] = useState(false);
  const [slashState, setSlashState] = useState<SlashState | null>(null);
  const [templatePicker, setTemplatePicker] = useState<{
    blockId: string;
    deleteTriggerBlock: boolean;
  } | null>(null);
  const [pageDropActive, setPageDropActive] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [fullWidth, setFullWidth] = useState(false);

  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const filesRef = useRef(files);
  filesRef.current = files;
  const pageRef = useRef(page);
  pageRef.current = page;

  const mountedPageIdRef = useRef<string | null>(page.id);
  const metaSaveSeqRef = useRef(0);
  const blockTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pendingBlockPatchesRef = useRef<Map<string, Record<string, unknown>>>(new Map());
  const pendingCreatePromisesRef = useRef<Map<string, Promise<string | null>>>(new Map());
  const tempToRealIdRef = useRef<Map<string, string>>(new Map());
  const blockKeyMapRef = useRef<Map<string, string>>(new Map());
  const deletedTempIdsRef = useRef<Set<string>>(new Set());
  const metaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingMetaPatchRef = useRef<{
    pageId: string;
    title: string;
    icon: string | null;
    cover_url?: string | null;
    cover_position?: number;
    page_settings?: PageSettings;
  } | null>(null);
  const blockInputRefs = useRef<Map<string, HTMLElement>>(new Map());
  const slashFileInputRef = useRef<HTMLInputElement | null>(null);
  const multiFileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingFileSlashRef = useRef<{ blockId: string; replaceCurrent: boolean } | null>(null);

  useEffect(() => {
    mountedPageIdRef.current = page.id;
    setSaveStatus('idle');
    setSlashState(null);
    setTemplatePicker(null);
    setErrorBanner(null);

    try {
      const saved = window.localStorage.getItem(`sb:fullwidth:${page.id}`);
      if (saved === '1') setFullWidth(true);
      else if (saved === '0') setFullWidth(false);
      else setFullWidth(Boolean(page.is_database));
    } catch {
      setFullWidth(Boolean(page.is_database));
    }

    // The top bar's page menu toggles full width and tells the open editor about it.
    const onWidthEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ pageId?: string; fullWidth?: boolean }>).detail;
      if (detail?.pageId === page.id && typeof detail.fullWidth === 'boolean') setFullWidth(detail.fullWidth);
    };
    window.addEventListener('taktis:page-width', onWidthEvent);

    const timers = blockTimersRef.current;
    const pendingBlocks = pendingBlockPatchesRef.current;
    return () => {
      window.removeEventListener('taktis:page-width', onWidthEvent);
      mountedPageIdRef.current = null;
      for (const [blockId, timer] of timers.entries()) {
        clearTimeout(timer);
        const content = pendingBlocks.get(blockId);
        if (content !== undefined) {
          pendingBlocks.delete(blockId);
          void (async () => {
            const resolvedId = await resolveBlockId(blockId);
            if (!resolvedId || deletedTempIdsRef.current.has(blockId)) return;
            void fetch(`/api/v1/blocks/${resolvedId}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ content }),
              keepalive: true,
            });
          })();
        }
      }
      timers.clear();
      pendingBlocks.clear();

      if (metaTimerRef.current) {
        clearTimeout(metaTimerRef.current);
        metaTimerRef.current = null;
        const meta = pendingMetaPatchRef.current;
        pendingMetaPatchRef.current = null;
        if (meta) {
          void fetch(`/api/v1/pages/${meta.pageId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: meta.title, icon: meta.icon }),
            keepalive: true,
          });
        }
      }
    };
  }, [page.id]);

  const pageMap = useMemo(() => {
    return new Map(allPages.map((p) => [p.id, p]));
  }, [allPages]);

  const fileMap = useMemo(() => {
    return new Map(files.map((f) => [f.id, f]));
  }, [files]);

  const numberedIndices = useMemo(() => {
    const map = new Map<string, number>();
    let count = 0;
    for (const blk of blocks) {
      if (blk.type === 'numbered_list') {
        count += 1;
        map.set(blk.id, count);
      } else {
        count = 0;
      }
    }
    return map;
  }, [blocks]);

  const focusBlock = (blockId: string) => {
    requestAnimationFrame(() => {
      const el = blockInputRefs.current.get(blockId);
      if (el && typeof el.focus === 'function') {
        el.focus();
      }
    });
  };

  const schedulePageMetaSave = (patch: {
    title?: string;
    icon?: string | null;
    cover_url?: string | null;
    cover_position?: number;
    page_settings?: PageSettings;
  }) => {
    const updatedLocal: Page = { ...pageRef.current, ...patch };
    onPageMetaUpdated(updatedLocal);
    onDirtyPageMetaChange(true);
    setSaveStatus('saving');

    if (metaTimerRef.current) {
      clearTimeout(metaTimerRef.current);
    }

    const targetPageId = page.id;
    const seq = ++metaSaveSeqRef.current;
    pendingMetaPatchRef.current = {
      pageId: targetPageId,
      title: updatedLocal.title,
      icon: updatedLocal.icon,
      cover_url: updatedLocal.cover_url,
      cover_position: updatedLocal.cover_position ?? undefined,
      page_settings: updatedLocal.page_settings,
    };
    metaTimerRef.current = setTimeout(async () => {
      metaTimerRef.current = null;
      pendingMetaPatchRef.current = null;
      try {
        const res = await fetch(`/api/v1/pages/${targetPageId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: updatedLocal.title,
            icon: updatedLocal.icon,
            ...(patch.cover_url !== undefined ? { cover_url: updatedLocal.cover_url } : {}),
            ...(patch.cover_position !== undefined ? { cover_position: updatedLocal.cover_position } : {}),
            ...(patch.page_settings !== undefined ? { page_settings: updatedLocal.page_settings } : {}),
          }),
        });
        if (!res.ok) {
          throw new Error('Failed to save page title');
        }
        const data = (await res.json()) as { page: Page };
        if (
          mountedPageIdRef.current === targetPageId &&
          !metaTimerRef.current &&
          seq === metaSaveSeqRef.current
        ) {
          onPageMetaUpdated(data.page);
          setSaveStatus('saved');
        }
      } catch (err) {
        if (mountedPageIdRef.current === targetPageId) {
          setErrorBanner(err instanceof Error ? err.message : 'Failed to update page');
          setSaveStatus('idle');
        }
      } finally {
        if (
          mountedPageIdRef.current === targetPageId &&
          !metaTimerRef.current &&
          seq === metaSaveSeqRef.current
        ) {
          onDirtyPageMetaChange(false);
        }
      }
    }, 400);
  };

  const toggleTemplateFlag = async () => {
    const targetPageId = page.id;
    const nextIsTemplate = !page.is_template;
    setSaveStatus('saving');
    try {
      const res = await fetch(`/api/v1/pages/${targetPageId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_template: nextIsTemplate }),
      });
      if (!res.ok) {
        throw new Error('Failed to update template status');
      }
      const data = (await res.json()) as { page: Page };
      if (mountedPageIdRef.current !== targetPageId) return;
      onPageMetaUpdated(data.page);
      onPagesRefresh();
      setSaveStatus('saved');
    } catch (err) {
      if (mountedPageIdRef.current !== targetPageId) return;
      setErrorBanner(err instanceof Error ? err.message : 'Failed to update template flag');
      setSaveStatus('idle');
    }
  };

  const resolveBlockId = async (blockId: string): Promise<string | null> => {
    if (!blockId.startsWith('temp-')) {
      return blockId;
    }
    const mapped = tempToRealIdRef.current.get(blockId);
    if (mapped) {
      return mapped;
    }
    const pending = pendingCreatePromisesRef.current.get(blockId);
    if (!pending) {
      return null;
    }
    return pending;
  };

  const cancelPendingBlockSave = (blockId: string) => {
    const timer = blockTimersRef.current.get(blockId);
    if (timer) {
      clearTimeout(timer);
      blockTimersRef.current.delete(blockId);
    }
    pendingBlockPatchesRef.current.delete(blockId);
    onDirtyBlockChange(blockId, false);
    const mapped = tempToRealIdRef.current.get(blockId);
    if (mapped) {
      onDirtyBlockChange(mapped, false);
    }
  };

  const persistBlockPatch = async (
    blockId: string,
    patch: { type?: BlockType; content: Record<string, unknown> },
    opts: { rethrow?: boolean } = {}
  ) => {
    const targetPageId = page.id;
    setSaveStatus('saving');
    onDirtyBlockChange(blockId, true);
    let resolvedId: string | null = blockId;
    try {
      resolvedId = await resolveBlockId(blockId);
      if (!resolvedId || deletedTempIdsRef.current.has(blockId)) {
        if (mountedPageIdRef.current === targetPageId) setSaveStatus('idle');
        return;
      }
      if (resolvedId !== blockId) {
        onDirtyBlockChange(resolvedId, true);
      }
      const res = await fetch(`/api/v1/blocks/${resolvedId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        throw new Error('Failed to save block');
      }
      if (mountedPageIdRef.current !== targetPageId) return;
      setSaveStatus('saved');
    } catch (err) {
      if (opts.rethrow) {
        if (mountedPageIdRef.current === targetPageId) setSaveStatus('idle');
        throw err;
      }
      if (mountedPageIdRef.current !== targetPageId) return;
      setErrorBanner(err instanceof Error ? err.message : 'Failed to save block');
      setSaveStatus('idle');
    } finally {
      if (mountedPageIdRef.current === targetPageId && !blockTimersRef.current.has(blockId)) {
        onDirtyBlockChange(blockId, false);
        if (resolvedId && resolvedId !== blockId && !blockTimersRef.current.has(resolvedId)) {
          onDirtyBlockChange(resolvedId, false);
        }
      }
    }
  };

  const commitBlocks = (nextBlocks: Block[]) => {
    blocksRef.current = nextBlocks;
    onBlocksUpdated(nextBlocks);
  };

  const commitFiles = (nextFiles: FileRecord[]) => {
    filesRef.current = nextFiles;
    onFilesUpdated(nextFiles);
  };

  const updateBlockContentDebounced = (
    blockId: string,
    nextContent: Record<string, unknown>,
    immediate = false
  ) => {
    commitBlocks(
      blocksRef.current.map((b) => (b.id === blockId ? { ...b, content: nextContent } : b))
    );
    onDirtyBlockChange(blockId, true);
    setSaveStatus('saving');

    const existingTimer = blockTimersRef.current.get(blockId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      blockTimersRef.current.delete(blockId);
    }

    if (immediate) {
      pendingBlockPatchesRef.current.delete(blockId);
      void persistBlockPatch(blockId, { content: nextContent });
      return;
    }

    pendingBlockPatchesRef.current.set(blockId, nextContent);
    const timer = setTimeout(() => {
      blockTimersRef.current.delete(blockId);
      pendingBlockPatchesRef.current.delete(blockId);
      void persistBlockPatch(blockId, { content: nextContent });
    }, 400);

    blockTimersRef.current.set(blockId, timer);
  };

  const insertBlockAfter = async (
    afterBlockId: string | null,
    type: BlockType,
    content?: Record<string, unknown>
  ): Promise<Block | null> => {
    const targetPageId = page.id;
    const current = blocksRef.current;
    const afterIdx = afterBlockId ? current.findIndex((b) => b.id === afterBlockId) : current.length - 1;
    let position: number;
    if (afterIdx >= 0 && afterIdx < current.length - 1) {
      position = (current[afterIdx].position + current[afterIdx + 1].position) / 2;
    } else if (current.length > 0) {
      position = current[current.length - 1].position + 1;
    } else {
      position = 0;
    }

    const payloadContent = content ?? getDefaultContent(type);
    const optimistic = type !== 'child_page' && type !== 'file';

    if (!optimistic) {
      try {
        const res = await fetch(`/api/v1/pages/${targetPageId}/blocks`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type,
            content: payloadContent,
            position,
          }),
        });
        if (!res.ok) {
          throw new Error('Failed to add block');
        }
        const data = (await res.json()) as { blocks: Block[] };
        const created = data.blocks[0];
        if (!created) return null;
        if (mountedPageIdRef.current !== targetPageId) return null;

        const updated = [...blocksRef.current, created].sort((a, b) => a.position - b.position);
        commitBlocks(updated);
        if (type === 'child_page') {
          onPagesRefresh();
        }
        return created;
      } catch (err) {
        if (mountedPageIdRef.current === targetPageId) {
          setErrorBanner(err instanceof Error ? err.message : 'Failed to create block');
        }
        return null;
      }
    }

    const tempId = `temp-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const optimisticBlock: Block = {
      id: tempId,
      page_id: targetPageId,
      type,
      position,
      content: payloadContent,
      created_at: nowIso,
      updated_at: nowIso,
    };

    blockKeyMapRef.current.set(tempId, tempId);
    const withOptimistic = [...blocksRef.current, optimisticBlock].sort(
      (a, b) => a.position - b.position
    );
    commitBlocks(withOptimistic);
    onDirtyBlockChange(tempId, true);
    setSaveStatus('saving');

    const createPromise = (async (): Promise<string | null> => {
      try {
        const res = await fetch(`/api/v1/pages/${targetPageId}/blocks`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type,
            content: payloadContent,
            position,
          }),
        });
        if (!res.ok) {
          throw new Error('Failed to add block');
        }
        const data = (await res.json()) as { blocks: Block[] };
        const created = data.blocks[0];
        if (!created) {
          throw new Error('Failed to add block');
        }

        tempToRealIdRef.current.set(tempId, created.id);
        blockKeyMapRef.current.set(created.id, tempId);

        if (deletedTempIdsRef.current.has(tempId)) {
          void fetch(`/api/v1/blocks/${created.id}`, { method: 'DELETE', keepalive: true });
          return created.id;
        }

        if (mountedPageIdRef.current === targetPageId) {
          const latestLocal = blocksRef.current.find((b) => b.id === tempId);
          const mergedBlock: Block = latestLocal
            ? {
                ...created,
                type: latestLocal.type,
                content: latestLocal.content,
                position: latestLocal.position,
              }
            : created;

          commitBlocks(
            blocksRef.current
              .map((b) => (b.id === tempId ? mergedBlock : b))
              .sort((a, b) => a.position - b.position)
          );

          const el = blockInputRefs.current.get(tempId);
          if (el) {
            blockInputRefs.current.set(created.id, el);
            blockInputRefs.current.delete(tempId);
          }

          setSlashState((prev) => (prev && prev.blockId === tempId ? { ...prev, blockId: created.id } : prev));
          setTemplatePicker((prev) =>
            prev && prev.blockId === tempId ? { ...prev, blockId: created.id } : prev
          );

          onDirtyBlockChange(tempId, false);
          if (blockTimersRef.current.has(tempId)) {
            onDirtyBlockChange(created.id, true);
          } else {
            setSaveStatus('saved');
          }
        }
        return created.id;
      } catch (err) {
        if (mountedPageIdRef.current === targetPageId) {
          commitBlocks(blocksRef.current.filter((b) => b.id !== tempId));
          onDirtyBlockChange(tempId, false);
          setErrorBanner(err instanceof Error ? err.message : 'Failed to create block');
          setSaveStatus('idle');
        }
        return null;
      } finally {
        pendingCreatePromisesRef.current.delete(tempId);
      }
    })();

    pendingCreatePromisesRef.current.set(tempId, createPromise);
    return optimisticBlock;
  };

  const deleteBlockById = async (blockId: string, focusPrevious = false) => {
    const targetPageId = page.id;
    const current = blocksRef.current;
    const idx = current.findIndex((b) => b.id === blockId);
    const prevBlock = idx > 0 ? current[idx - 1] : null;

    if (blockId.startsWith('temp-')) {
      deletedTempIdsRef.current.add(blockId);
    }
    cancelPendingBlockSave(blockId);

    commitBlocks(current.filter((b) => b.id !== blockId));
    if (focusPrevious && prevBlock) {
      focusBlock(prevBlock.id);
    }

    const resolvedId = await resolveBlockId(blockId);
    if (!resolvedId) {
      return;
    }

    try {
      const res = await fetch(`/api/v1/blocks/${resolvedId}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) {
        throw new Error('Failed to delete block');
      }
    } catch (err) {
      if (mountedPageIdRef.current !== targetPageId) return;
      setErrorBanner(err instanceof Error ? err.message : 'Failed to delete block');
      await onReloadPage();
    }
  };

  const moveBlock = async (blockId: string, direction: -1 | 1) => {
    const targetPageId = page.id;
    const current = blocksRef.current;
    const idx = current.findIndex((b) => b.id === blockId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= current.length) return;

    const reordered = [...current];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);
    commitBlocks(reordered);

    try {
      const resolvedIds = await Promise.all(reordered.map((b) => resolveBlockId(b.id)));
      const orderedIds = resolvedIds.filter((id): id is string => Boolean(id));
      if (orderedIds.length === 0) return;

      const res = await fetch(`/api/v1/pages/${targetPageId}/blocks/reorder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ordered_block_ids: orderedIds }),
      });
      if (!res.ok) {
        throw new Error('Failed to reorder blocks');
      }
      const data = (await res.json()) as { blocks: Block[] };
      if (mountedPageIdRef.current !== targetPageId) return;
      commitBlocks(data.blocks);
    } catch (err) {
      if (mountedPageIdRef.current !== targetPageId) return;
      setErrorBanner(err instanceof Error ? err.message : 'Failed to reorder blocks');
      await onReloadPage();
    }
  };

  const convertBlockType = async (
    blockId: string,
    nextType: BlockType,
    nextContent: Record<string, unknown>
  ) => {
    const targetPageId = page.id;
    cancelPendingBlockSave(blockId);

    commitBlocks(
      blocksRef.current.map((b) =>
        b.id === blockId ? { ...b, type: nextType, content: nextContent } : b
      )
    );
    await persistBlockPatch(blockId, { type: nextType, content: nextContent });
    if (mountedPageIdRef.current !== targetPageId) return;
    if (TEXT_SPLIT_TYPES.has(nextType) || nextType === 'code' || nextType === 'toggle') {
      focusBlock(blockId);
    }
  };

  const handleTextChange = (block: Block, value: string, cursorPos: number | null) => {
    const nextContent = { ...block.content, text: value };
    updateBlockContentDebounced(block.id, nextContent);

    if (cursorPos !== null && TEXT_SPLIT_TYPES.has(block.type)) {
      const beforeCursor = value.slice(0, cursorPos);
      const match = beforeCursor.match(/(?:^|\s)(\/[^\s]*)$/);
      if (match) {
        const token = match[1];
        const slashIndex = cursorPos - token.length;
        const query = token.slice(1);
        setSlashState({
          blockId: block.id,
          slashIndex,
          cursorPos,
          query,
          selectedIndex: 0,
        });
        return;
      }
    }

    if (slashState?.blockId === block.id) {
      setSlashState(null);
    }
  };

  const executeSlashCommand = async (item: SlashCommandItem) => {
    if (!slashState) return;
    const targetPageId = page.id;
    const targetBlock = blocksRef.current.find((b) => b.id === slashState.blockId);
    const { blockId, slashIndex, cursorPos } = slashState;
    setSlashState(null);

    if (!targetBlock) return;
    const fullText = getBlockText(targetBlock);
    const stripped = `${fullText.slice(0, slashIndex)}${fullText.slice(cursorPos)}`;
    const isEmptyAfterStrip = stripped.trim() === '';

    if (item.action === 'template') {
      if (!isEmptyAfterStrip) {
        updateBlockContentDebounced(blockId, { ...targetBlock.content, text: stripped }, true);
      } else {
        cancelPendingBlockSave(blockId);
      }
      setTemplatePicker({ blockId, deleteTriggerBlock: isEmptyAfterStrip });
      return;
    }

    if (item.action === 'file') {
      if (!isEmptyAfterStrip) {
        updateBlockContentDebounced(blockId, { ...targetBlock.content, text: stripped }, true);
      }
      pendingFileSlashRef.current = { blockId, replaceCurrent: isEmptyAfterStrip };
      slashFileInputRef.current?.click();
      return;
    }

    if (item.action === 'child_page') {
      if (isEmptyAfterStrip) {
        cancelPendingBlockSave(blockId);
      } else {
        updateBlockContentDebounced(blockId, { ...targetBlock.content, text: stripped }, true);
      }
      const created = await insertBlockAfter(blockId, 'child_page', { title: 'Untitled' });
      if (mountedPageIdRef.current !== targetPageId) return;
      if (isEmptyAfterStrip && created) {
        await deleteBlockById(blockId, false);
      }
      return;
    }

    if (item.action === 'database_view') {
      if (isEmptyAfterStrip) {
        cancelPendingBlockSave(blockId);
      } else {
        updateBlockContentDebounced(blockId, { ...targetBlock.content, text: stripped }, true);
      }
      try {
        // Nesting is unlimited, so the database always lives inside the current page.
        const dbParentId = targetPageId;
        const dbRes = await fetch('/api/v1/pages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: 'Project Database',
            parent_id: dbParentId,
            icon: '⊞',
            is_database: true,
          }),
        });
        if (!dbRes.ok) throw new Error('Failed to create database');
        const dbData = (await dbRes.json()) as { page: Page };
        onPagesRefresh();
        const created = await insertBlockAfter(blockId, 'database_view', {
          database_id: dbData.page.id,
          view_id: null,
        });
        if (mountedPageIdRef.current !== targetPageId) return;
        if (isEmptyAfterStrip && created) {
          await deleteBlockById(blockId, false);
        }
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Failed to create database');
      }
      return;
    }

    const freshContent = getDefaultContent(item.action);
    if (isEmptyAfterStrip) {
      await convertBlockType(blockId, item.action, freshContent);
    } else {
      updateBlockContentDebounced(blockId, { ...targetBlock.content, text: stripped }, true);
      const created = await insertBlockAfter(blockId, item.action, freshContent);
      if (created) {
        focusBlock(created.id);
      }
    }
  };

  const handleApplyTemplateInline = async (templateId: string) => {
    if (!templatePicker) return;
    const targetPageId = page.id;
    const { blockId, deleteTriggerBlock } = templatePicker;
    setTemplatePicker(null);

    if (deleteTriggerBlock) {
      cancelPendingBlockSave(blockId);
    }

    try {
      const res = await fetch(`/api/v1/templates/${templateId}/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ page_id: targetPageId }),
      });
      if (!res.ok) {
        throw new Error('Failed to apply template');
      }
      if (deleteTriggerBlock) {
        cancelPendingBlockSave(blockId);
        const delRes = await fetch(`/api/v1/blocks/${blockId}`, { method: 'DELETE' });
        if (!delRes.ok && delRes.status !== 404) {
          throw new Error('Failed to remove slash trigger block');
        }
      }
      if (mountedPageIdRef.current !== targetPageId) return;
      await onReloadPage();
    } catch (err) {
      if (mountedPageIdRef.current !== targetPageId) return;
      setErrorBanner(err instanceof Error ? err.message : 'Failed to apply template');
    }
  };

  const handleSlashFileChosen = async (chosenFile: File) => {
    const targetPageId = page.id;
    const pending = pendingFileSlashRef.current;
    pendingFileSlashRef.current = null;
    if (!pending) return;

    setUploadingBanner(`Uploading ${chosenFile.name}…`);
    setErrorBanner(null);
    try {
      let targetBlockId = pending.blockId;
      if (pending.replaceCurrent) {
        await convertBlockType(targetBlockId, 'file', { file_id: null });
      } else {
        const created = await insertBlockAfter(pending.blockId, 'file', { file_id: null });
        if (!created) return;
        targetBlockId = created.id;
      }
      if (mountedPageIdRef.current !== targetPageId) return;

      const uploaded = await uploadFileViaSignedUrl(chosenFile, {
        pageId: targetPageId,
        blockId: targetBlockId,
      });
      if (mountedPageIdRef.current !== targetPageId) return;
      commitFiles([uploaded, ...filesRef.current]);
      await persistBlockPatch(targetBlockId, { content: { file_id: uploaded.id } });
      if (mountedPageIdRef.current !== targetPageId) return;
      commitBlocks(
        blocksRef.current.map((b) =>
          b.id === targetBlockId ? { ...b, type: 'file', content: { file_id: uploaded.id } } : b
        )
      );
    } catch (err) {
      if (mountedPageIdRef.current !== targetPageId) return;
      setErrorBanner(err instanceof Error ? err.message : 'File upload failed');
    } finally {
      if (mountedPageIdRef.current === targetPageId) {
        setUploadingBanner(null);
      }
    }
  };

  const handleMarkdownLinkNavigate = (target: string, label: string) => {
    const cleanTarget = stripNotionId(decodeURIComponent(target).split('/').pop() ?? target).toLowerCase();
    const cleanLabel = label.trim().toLowerCase();
    const matched = allPages.find((p) => {
      if (p.archived || p.is_template) return false;
      const t = p.title.trim().toLowerCase();
      return t === cleanTarget || t === cleanLabel;
    });
    if (matched) {
      onSelectPage(matched.id);
    }
  };

  const insertMarkdownContent = async (markdown: string, replaceBlockId?: string) => {
    const targetPageId = page.id;
    const parsed = parseNotionMarkdownToBlocks(markdown);
    const validBlocks = parsed.blocks.filter(
      (b) => b.type !== 'file' && b.type !== 'child_page' && b.type !== 'database_view'
    );
    if (validBlocks.length === 0) return;
    try {
      if (replaceBlockId) {
        cancelPendingBlockSave(replaceBlockId);
        await deleteBlockById(replaceBlockId, false);
      }
      const res = await fetch(`/api/v1/pages/${targetPageId}/blocks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blocks: validBlocks }),
      });
      if (!res.ok) throw new Error('Failed to load markdown blocks');
      if (mountedPageIdRef.current === targetPageId) {
        await onReloadPage();
      }
    } catch (err) {
      if (mountedPageIdRef.current === targetPageId) {
        setErrorBanner(err instanceof Error ? err.message : 'Failed to load markdown');
      }
    }
  };

  const handleTextPaste = (block: Block, e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData.getData('text/plain');
    if (!pasted || !pasted.includes('\n')) return;
    const isMdBlock = /(^|\n)\s*(#{1,3}\s+|[-*+]\s+|\d+\.\s+|>\s+|```|---|\*\*\*|<aside)/m.test(pasted);
    if (!isMdBlock) return;
    e.preventDefault();
    const isCurrentEmpty = getBlockText(block).trim() === '';
    void insertMarkdownContent(pasted, isCurrentEmpty ? block.id : undefined);
  };

  const handlePageLevelFileDrop = async (fileList: FileList) => {
    const targetPageId = page.id;
    const droppedFiles = Array.from(fileList);
    if (droppedFiles.length === 0) return;

    setUploadingBanner(`Uploading ${droppedFiles.length} file(s)…`);
    setErrorBanner(null);
    try {
      for (const file of droppedFiles) {
        if (mountedPageIdRef.current !== targetPageId) return;
        const created = await insertBlockAfter(null, 'file', { file_id: null });
        if (!created || mountedPageIdRef.current !== targetPageId) return;
        const uploaded = await uploadFileViaSignedUrl(file, {
          pageId: targetPageId,
          blockId: created.id,
        });
        if (mountedPageIdRef.current !== targetPageId) return;
        commitFiles([uploaded, ...filesRef.current]);
        await persistBlockPatch(created.id, { content: { file_id: uploaded.id } });
        if (mountedPageIdRef.current !== targetPageId) return;
        commitBlocks(
          blocksRef.current.map((b) =>
            b.id === created.id ? { ...b, content: { file_id: uploaded.id } } : b
          )
        );
      }
    } catch (err) {
      if (mountedPageIdRef.current !== targetPageId) return;
      setErrorBanner(err instanceof Error ? err.message : 'Drop upload failed');
    } finally {
      if (mountedPageIdRef.current === targetPageId) {
        setUploadingBanner(null);
      }
    }
  };

  const handleTextKeyDown = async (
    block: Block,
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (slashState && slashState.blockId === block.id) {
      const items = filterSlashCommands(slashState.query);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (items.length > 0) {
          setSlashState((prev) =>
            prev ? { ...prev, selectedIndex: (prev.selectedIndex + 1) % items.length } : null
          );
        }
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (items.length > 0) {
          setSlashState((prev) =>
            prev
              ? { ...prev, selectedIndex: (prev.selectedIndex - 1 + items.length) % items.length }
              : null
          );
        }
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = items[slashState.selectedIndex];
        if (chosen) {
          await executeSlashCommand(chosen);
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSlashState(null);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey && TEXT_SPLIT_TYPES.has(block.type)) {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart ?? getBlockText(block).length;
      const end = target.selectionEnd ?? start;
      const currentText = getBlockText(block);
      const before = currentText.slice(0, start);
      const after = currentText.slice(end);

      if (before !== currentText) {
        updateBlockContentDebounced(block.id, { ...block.content, text: before }, true);
      }
      const created = await insertBlockAfter(block.id, 'paragraph', { text: after });
      if (created) {
        focusBlock(created.id);
      }
      return;
    }

    if (e.key === 'Backspace' && getBlockText(block) === '') {
      e.preventDefault();
      await deleteBlockById(block.id, true);
    }
  };

  const handleAddBottomBlock = async () => {
    const created = await insertBlockAfter(null, 'paragraph', { text: '' });
    if (created) {
      focusBlock(created.id);
    }
  };

  const hasDraggedFiles = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types ?? []).includes('Files') ||
    (e.dataTransfer?.files?.length ?? 0) > 0;

  const pageSettings = page.page_settings ?? {};
  const isFullWidth = Boolean(pageSettings.full_width ?? fullWidth);
  const effectiveReadOnly = readOnly || Boolean(pageSettings.locked);
  const fontClass =
    pageSettings.font === 'serif'
      ? 'font-serif'
      : pageSettings.font === 'mono'
        ? 'font-mono'
        : 'font-sans';
  const smallTextClass = pageSettings.small_text ? 'text-[14px]' : '';

  return (
    <div
      onDragOverCapture={(e) => {
        if (effectiveReadOnly) {
          if (hasDraggedFiles(e)) e.preventDefault();
          return;
        }
        if (hasDraggedFiles(e)) {
          e.preventDefault();
          e.stopPropagation();
          if (!pageDropActive) setPageDropActive(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setPageDropActive(false);
        }
      }}
      onDropCapture={(e) => {
        if (effectiveReadOnly) {
          if (hasDraggedFiles(e)) e.preventDefault();
          return;
        }
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          setPageDropActive(false);
          void handlePageLevelFileDrop(e.dataTransfer.files);
        }
      }}
      className={`relative min-h-full w-full ${fontClass} ${smallTextClass}`}
    >
      {page.cover_url && (
        <PageCover
          pageId={page.id}
          coverUrl={page.cover_url}
          coverPosition={page.cover_position ?? 50}
          readOnly={effectiveReadOnly}
          onChangeCover={(nextCover) => schedulePageMetaSave({ cover_url: nextCover })}
          onChangePosition={(nextPos) => schedulePageMetaSave({ cover_position: nextPos })}
        />
      )}
      <div
        {...(effectiveReadOnly ? { inert: true, 'aria-readonly': true } : {})}
        className={`relative mx-auto flex min-h-full w-full flex-col py-8 transition-[max-width,padding] duration-150 ${
          isFullWidth ? 'max-w-none px-4 sm:px-10' : 'max-w-[708px] px-4 sm:px-6'
        }`}
      >
        <input
          ref={slashFileInputRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            e.target.value = '';
            if (chosen) {
              void handleSlashFileChosen(chosen);
            } else {
              pendingFileSlashRef.current = null;
            }
          }}
        />
        <input
          ref={multiFileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              void handlePageLevelFileDrop(e.target.files);
            }
            e.target.value = '';
          }}
        />

      {pageDropActive && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-accent/10 backdrop-blur-[1px]">
          <div className="n-surface n-border rounded-xl border-2 border-dashed border-accent px-8 py-6 text-sm font-medium shadow-xl">
            Drop files anywhere to upload to this page (supports .md, .csv, images, PDF, docs)
          </div>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-end gap-2 text-xs text-fg-secondary">
        {!readOnly && (
        <div className="flex flex-wrap items-center gap-1.5">
          {saveStatus === 'saving' && (
            <span className="text-[11px] text-fg-tertiary">Saving…</span>
          )}
          {saveStatus === 'saved' && (
            <span className="text-[11px] text-fg-tertiary">Saved</span>
          )}
          <button
            type="button"
            aria-pressed={fullWidth}
            title="Toggle full width (Fit to width)"
            onClick={() => {
              const next = !fullWidth;
              setFullWidth(next);
              try {
                window.localStorage.setItem(`sb:fullwidth:${page.id}`, next ? '1' : '0');
              } catch {
                // Ignore storage errors.
              }
            }}
            className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
              fullWidth
                ? 'border-fg bg-fg text-bg'
                : 'border-line bg-surface text-fg hover:bg-hover'
            }`}
          >
            {fullWidth ? 'Fit to width ✓' : 'Fit to width'}
          </button>
          <button
            type="button"
            onClick={() => void toggleTemplateFlag()}
            className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
              page.is_template
                ? 'border-fg bg-fg text-bg'
                : 'border-line bg-surface text-fg hover:bg-hover'
            }`}
          >
            {page.is_template ? 'Template ✓' : 'Save as Template'}
          </button>
          <button
            type="button"
            onClick={() => void onCreateSubPage(page.id)}
            className="rounded border border-line bg-surface px-2.5 py-1 text-xs font-medium text-fg hover:bg-hover"
          >
            + Sub-page
          </button>
          <button
            type="button"
            title="Move to Trash"
            onClick={() => void onDeletePage(page.id)}
            className="rounded border border-line bg-surface px-2.5 py-1 text-xs font-medium text-danger-fg hover:border-danger/30 hover:bg-danger-subtle"
          >
            Delete
          </button>
        </div>
        )}
      </div>

      <div className={`group/header mb-4 pb-2 ${page.cover_url ? '-mt-[58px]' : ''}`}>
        {page.cover_url ? (
          <div className="mb-2.5">
            <PageIconPicker
              icon={page.icon}
              isDatabase={page.is_database}
              onChange={(nextIcon) => schedulePageMetaSave({ icon: nextIcon })}
              size="xl"
              title="Select page icon or favicon"
            />
          </div>
        ) : null}

        {!effectiveReadOnly && (
          <div className="mb-1.5 flex items-center gap-1.5 text-xs text-fg-tertiary opacity-0 transition-opacity group-hover/header:opacity-100 focus-within:opacity-100">
            {!page.icon && (
              <button
                type="button"
                onClick={() => schedulePageMetaSave({ icon: '📄' })}
                className="rounded px-2 py-1 hover:bg-hover hover:text-fg-secondary"
              >
                Add icon
              </button>
            )}
            {!page.cover_url && (
              <button
                type="button"
                onClick={() => schedulePageMetaSave({ cover_url: DEFAULT_COVER_URL })}
                className="rounded px-2 py-1 hover:bg-hover hover:text-fg-secondary"
              >
                Add cover
              </button>
            )}
            {onOpenComments && (
              <button
                type="button"
                onClick={() => onOpenComments(null)}
                className="inline-flex items-center gap-1.5 rounded bg-hover/60 px-2 py-1 text-fg-secondary hover:bg-hover hover:text-fg"
              >
                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Add comment
              </button>
            )}
          </div>
        )}

        <div className="flex items-center gap-3">
          {!page.cover_url && (
            <PageIconPicker
              icon={page.icon}
              isDatabase={page.is_database}
              onChange={(nextIcon) => schedulePageMetaSave({ icon: nextIcon })}
              size="lg"
              title="Select page icon or favicon"
            />
          )}
          <input
            type="text"
            value={page.title}
            disabled={effectiveReadOnly}
            onChange={(e) => schedulePageMetaSave({ title: e.target.value })}
            placeholder="Untitled"
            aria-label="Page title"
            className="min-w-0 flex-1 bg-transparent text-[40px] font-bold leading-tight tracking-tight text-fg outline-none placeholder:text-fg-tertiary"
          />
        </div>

        {backlinks.length > 0 && (
          <div className="mt-2">
            <button
              type="button"
              onClick={() => setBacklinksOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-xs text-fg-secondary hover:bg-hover hover:text-fg"
            >
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {backlinks.length} {backlinks.length === 1 ? 'backlink' : 'backlinks'}
              </span>
            </button>
            {backlinksOpen && (
              <div className="mt-1.5 space-y-1 rounded-lg border border-line bg-sidebar/60 p-2">
                {backlinks.map((bl) => (
                  <button
                    key={`${bl.page_id}-${bl.block_id}`}
                    type="button"
                    onClick={() => onSelectPage(bl.page_id)}
                    className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs text-fg hover:bg-hover"
                  >
                    <PageIcon icon={bl.page_icon} size="xs" />
                    <span className="font-medium">{bl.page_title}</span>
                    {bl.snippet && (
                      <span className="truncate text-fg-tertiary">— {bl.snippet}</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {page.updated_by && (
        <p className="-mt-4 mb-4 text-[11px] text-fg-tertiary">
          Last updated by <span className="font-medium text-fg-secondary">{page.updated_by}</span>
        </p>
      )}

      {(() => {
        const parentDb = page.parent_id
          ? allPages.find((p) => p.id === page.parent_id && p.is_database)
          : null;
        if (!parentDb || !parentDb.database_schema?.properties?.length) return null;
        const props = page.properties ?? {};
        const patchProp = async (patch: Record<string, unknown>) => {
          const res = await fetch(`/api/v1/pages/${page.id}/properties`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
          });
          if (res.ok) {
            onPagesRefresh();
          }
        };
        return (
          <div className="mb-5 rounded-lg border border-line bg-sidebar/70 p-3">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-fg-tertiary">
              Properties · {parentDb.title}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {parentDb.database_schema.properties.map((prop) => {
                const val = props[prop.id];
                return (
                  <div key={prop.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-fg-secondary">{prop.name}</span>
                    {prop.type === 'status' || prop.type === 'priority' || prop.type === 'select' ? (
                      <select
                        value={typeof val === 'string' ? val : ''}
                        onChange={(e) => void patchProp({ [prop.id]: e.target.value || null })}
                        className="rounded border border-line bg-surface px-2 py-0.5 text-xs text-fg outline-none"
                      >
                        <option value="">—</option>
                        {(prop.options ?? []).map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : prop.type === 'date' ? (
                      <input
                        type="date"
                        value={typeof val === 'string' ? val.slice(0, 10) : ''}
                        onChange={(e) => void patchProp({ [prop.id]: e.target.value || null })}
                        className="rounded border border-line bg-surface px-2 py-0.5 text-xs text-fg outline-none"
                      />
                    ) : prop.type === 'checkbox' ? (
                      <input
                        type="checkbox"
                        checked={Boolean(val)}
                        onChange={(e) => void patchProp({ [prop.id]: e.target.checked })}
                        className="h-3.5 w-3.5 accent-fg"
                      />
                    ) : (
                      <input
                        type={prop.type === 'number' ? 'number' : 'text'}
                        defaultValue={
                          Array.isArray(val) ? val.join(', ') : val !== undefined && val !== null ? String(val) : ''
                        }
                        onBlur={(e) => {
                          const raw = e.target.value.trim();
                          const nextVal =
                            prop.type === 'multi_select'
                              ? raw.split(',').map((s) => s.trim()).filter(Boolean)
                              : prop.type === 'number'
                              ? raw === '' ? null : Number(raw)
                              : raw || null;
                          void patchProp({ [prop.id]: nextVal });
                        }}
                        className="w-40 rounded border border-line bg-surface px-2 py-0.5 text-xs text-fg outline-none"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {page.is_database && (
        <div className="mb-6">
          <DatabaseView
            databaseId={page.id}
            initialDatabase={page}
            allPages={allPages}
            onOpenPage={onSelectPage}
            fitToWidth={fullWidth}
            onToggleFitToWidth={(next) => {
              setFullWidth(next);
              try {
                window.localStorage.setItem(`sb:fullwidth:${page.id}`, next ? '1' : '0');
              } catch {
                // Ignore storage errors.
              }
            }}
          />
        </div>
      )}

      {errorBanner && (
        <div className="mb-4 flex items-center justify-between rounded-lg border border-danger/30 bg-danger-subtle px-3 py-2 text-xs text-danger-fg">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="ml-2 font-medium underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {uploadingBanner && (
        <div className="mb-4 rounded-lg border border-line bg-sidebar px-3 py-2 text-xs text-fg-secondary">
          {uploadingBanner}
        </div>
      )}

      {USE_TIPTAP_EDITOR ? (
        <PageBlockEditor
          pageId={page.id}
          readOnly={effectiveReadOnly}
          blocks={blocks}
          files={files}
          allPages={allPages}
          members={members}
          onBlocksUpdated={onBlocksUpdated}
          onFilesUpdated={onFilesUpdated}
          onSelectPage={onSelectPage}
          onReloadPage={onReloadPage}
          onPagesRefresh={onPagesRefresh}
          onActiveBlockChange={onActiveBlockChange}
          onOpenComments={onOpenComments}
          onSaveStateChange={(state, msg) => {
            if (state === 'error' && msg) setErrorBanner(msg);
          }}
        />
      ) : (
        <div className="space-y-1.5">
        {blocks.length === 0 ? (
          <button
            type="button"
            onClick={() => void handleAddBottomBlock()}
            className="w-full rounded-lg border border-dashed border-line py-8 text-center text-sm text-fg-tertiary transition-colors hover:border-line-strong hover:bg-sidebar/50 hover:text-fg-secondary"
          >
            Click to start writing, or type &lsquo;/&rsquo; for commands…
          </button>
        ) : (
          blocks.map((block, index) => {
            const isSlashOpen = slashState?.blockId === block.id;
            const isTemplatePickerOpen = templatePicker?.blockId === block.id;

            return (
              <div
                key={blockKeyMapRef.current.get(block.id) ?? block.id}
                className="group relative flex items-start gap-1.5"
              >
                {/* Reorder & delete controls */}
                <div className="mt-1 flex shrink-0 items-center gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => void moveBlock(block.id, -1)}
                    title="Move block up"
                    aria-label="Move block up"
                    className="rounded px-1 py-0.5 text-[11px] text-fg-tertiary hover:bg-hover hover:text-fg disabled:opacity-25"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={index === blocks.length - 1}
                    onClick={() => void moveBlock(block.id, 1)}
                    title="Move block down"
                    aria-label="Move block down"
                    className="rounded px-1 py-0.5 text-[11px] text-fg-tertiary hover:bg-hover hover:text-fg disabled:opacity-25"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteBlockById(block.id, false)}
                    title="Delete block"
                    aria-label="Delete block"
                    className="rounded px-1 py-0.5 text-[11px] text-fg-tertiary hover:bg-danger-subtle hover:text-danger-fg"
                  >
                    ×
                  </button>
                </div>

                <div className="relative min-w-0 flex-1">
                  {block.type === 'paragraph' && (
                    <AutoResizeTextarea
                      textareaRef={(el) => {
                        if (el) blockInputRefs.current.set(block.id, el);
                        else blockInputRefs.current.delete(block.id);
                      }}
                      value={getBlockText(block)}
                      onChange={(e) =>
                        handleTextChange(block, e.target.value, e.target.selectionStart)
                      }
                      onKeyDown={(e) => void handleTextKeyDown(block, e)}
                      onPaste={(e) => handleTextPaste(block, e)}
                      onNavigateLink={handleMarkdownLinkNavigate}
                      onFocus={() => onActiveBlockChange(block.id)}
                      onBlur={() => onActiveBlockChange(null)}
                      placeholder="Type '/' for commands…"
                      className="py-1 text-sm leading-relaxed text-fg placeholder:text-fg-tertiary"
                    />
                  )}

                  {block.type === 'heading_1' && (
                    <AutoResizeTextarea
                      textareaRef={(el) => {
                        if (el) blockInputRefs.current.set(block.id, el);
                        else blockInputRefs.current.delete(block.id);
                      }}
                      value={getBlockText(block)}
                      onChange={(e) =>
                        handleTextChange(block, e.target.value, e.target.selectionStart)
                      }
                      onKeyDown={(e) => void handleTextKeyDown(block, e)}
                      onPaste={(e) => handleTextPaste(block, e)}
                      onNavigateLink={handleMarkdownLinkNavigate}
                      onFocus={() => onActiveBlockChange(block.id)}
                      onBlur={() => onActiveBlockChange(null)}
                      placeholder="Heading 1"
                      className="pt-2 pb-1 text-2xl font-bold tracking-tight text-fg placeholder:text-fg-tertiary"
                    />
                  )}

                  {block.type === 'heading_2' && (
                    <AutoResizeTextarea
                      textareaRef={(el) => {
                        if (el) blockInputRefs.current.set(block.id, el);
                        else blockInputRefs.current.delete(block.id);
                      }}
                      value={getBlockText(block)}
                      onChange={(e) =>
                        handleTextChange(block, e.target.value, e.target.selectionStart)
                      }
                      onKeyDown={(e) => void handleTextKeyDown(block, e)}
                      onPaste={(e) => handleTextPaste(block, e)}
                      onNavigateLink={handleMarkdownLinkNavigate}
                      onFocus={() => onActiveBlockChange(block.id)}
                      onBlur={() => onActiveBlockChange(null)}
                      placeholder="Heading 2"
                      className="pt-1.5 pb-0.5 text-xl font-semibold tracking-tight text-fg placeholder:text-fg-tertiary"
                    />
                  )}

                  {block.type === 'heading_3' && (
                    <AutoResizeTextarea
                      textareaRef={(el) => {
                        if (el) blockInputRefs.current.set(block.id, el);
                        else blockInputRefs.current.delete(block.id);
                      }}
                      value={getBlockText(block)}
                      onChange={(e) =>
                        handleTextChange(block, e.target.value, e.target.selectionStart)
                      }
                      onKeyDown={(e) => void handleTextKeyDown(block, e)}
                      onPaste={(e) => handleTextPaste(block, e)}
                      onNavigateLink={handleMarkdownLinkNavigate}
                      onFocus={() => onActiveBlockChange(block.id)}
                      onBlur={() => onActiveBlockChange(null)}
                      placeholder="Heading 3"
                      className="pt-1 pb-0.5 text-lg font-medium text-fg placeholder:text-fg-tertiary"
                    />
                  )}

                  {block.type === 'bullet_list' && (
                    <div className="flex items-start gap-2 py-0.5">
                      <span className="mt-1 select-none text-sm font-bold text-fg-tertiary">•</span>
                      <AutoResizeTextarea
                        plainTextOnly
                        textareaRef={(el) => {
                          if (el) blockInputRefs.current.set(block.id, el);
                          else blockInputRefs.current.delete(block.id);
                        }}
                        value={getBlockText(block)}
                        onChange={(e) =>
                          handleTextChange(block, e.target.value, e.target.selectionStart)
                        }
                        onKeyDown={(e) => void handleTextKeyDown(block, e)}
                        onPaste={(e) => handleTextPaste(block, e)}
                        onNavigateLink={handleMarkdownLinkNavigate}
                        onFocus={() => onActiveBlockChange(block.id)}
                        onBlur={() => onActiveBlockChange(null)}
                        placeholder="List item"
                        className="text-sm leading-relaxed text-fg placeholder:text-fg-tertiary"
                      />
                    </div>
                  )}

                  {block.type === 'numbered_list' && (
                    <div className="flex items-start gap-2 py-0.5">
                      <span className="mt-1 min-w-[1.25rem] select-none text-right text-xs font-medium text-fg-tertiary">
                        {numberedIndices.get(block.id) ?? 1}.
                      </span>
                      <AutoResizeTextarea
                        plainTextOnly
                        textareaRef={(el) => {
                          if (el) blockInputRefs.current.set(block.id, el);
                          else blockInputRefs.current.delete(block.id);
                        }}
                        value={getBlockText(block)}
                        onChange={(e) =>
                          handleTextChange(block, e.target.value, e.target.selectionStart)
                        }
                        onKeyDown={(e) => void handleTextKeyDown(block, e)}
                        onPaste={(e) => handleTextPaste(block, e)}
                        onNavigateLink={handleMarkdownLinkNavigate}
                        onFocus={() => onActiveBlockChange(block.id)}
                        onBlur={() => onActiveBlockChange(null)}
                        placeholder="List item"
                        className="text-sm leading-relaxed text-fg placeholder:text-fg-tertiary"
                      />
                    </div>
                  )}

                  {block.type === 'todo' && (
                    <div className="flex items-start gap-2 py-0.5">
                      <input
                        type="checkbox"
                        checked={Boolean(block.content?.checked)}
                        onChange={(e) =>
                          updateBlockContentDebounced(
                            block.id,
                            { ...block.content, checked: e.target.checked },
                            true
                          )
                        }
                        aria-label="Toggle to-do"
                        className="mt-1.5 h-4 w-4 rounded border-line-strong accent-fg"
                      />
                      <AutoResizeTextarea
                        plainTextOnly
                        textareaRef={(el) => {
                          if (el) blockInputRefs.current.set(block.id, el);
                          else blockInputRefs.current.delete(block.id);
                        }}
                        value={getBlockText(block)}
                        onChange={(e) =>
                          handleTextChange(block, e.target.value, e.target.selectionStart)
                        }
                        onKeyDown={(e) => void handleTextKeyDown(block, e)}
                        onPaste={(e) => handleTextPaste(block, e)}
                        onNavigateLink={handleMarkdownLinkNavigate}
                        onFocus={() => onActiveBlockChange(block.id)}
                        onBlur={() => onActiveBlockChange(null)}
                        placeholder="To-do"
                        className={`text-sm leading-relaxed placeholder:text-fg-tertiary ${
                          block.content?.checked
                            ? 'text-fg-tertiary line-through'
                            : 'text-fg'
                        }`}
                      />
                    </div>
                  )}

                  {block.type === 'toggle' && (
                    <div className="rounded-md border border-transparent py-1 hover:border-line">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateBlockContentDebounced(
                              block.id,
                              { ...block.content, open: !block.content?.open },
                              true
                            )
                          }
                          aria-label="Toggle details"
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-xs text-fg-secondary hover:bg-hover"
                        >
                          {block.content?.open ? '▾' : '▸'}
                        </button>
                        <input
                          ref={(el) => {
                            if (el) blockInputRefs.current.set(block.id, el);
                            else blockInputRefs.current.delete(block.id);
                          }}
                          type="text"
                          value={typeof block.content?.title === 'string' ? block.content.title : ''}
                          onChange={(e) =>
                            updateBlockContentDebounced(block.id, {
                              ...block.content,
                              title: e.target.value,
                            })
                          }
                          onKeyDown={(e) => {
                            if (
                              e.key === 'Backspace' &&
                              !block.content?.title &&
                              !block.content?.body
                            ) {
                              e.preventDefault();
                              void deleteBlockById(block.id, true);
                            }
                          }}
                          onFocus={() => onActiveBlockChange(block.id)}
                          onBlur={() => onActiveBlockChange(null)}
                          placeholder="Toggle heading"
                          className="min-w-0 flex-1 bg-transparent text-sm font-medium text-fg outline-none placeholder:text-fg-tertiary"
                        />
                      </div>
                      {Boolean(block.content?.open) && (
                        <div className="mt-1 pl-7">
                          <AutoResizeTextarea
                            value={typeof block.content?.body === 'string' ? block.content.body : ''}
                            onChange={(e) =>
                              updateBlockContentDebounced(block.id, {
                                ...block.content,
                                body: e.target.value,
                              })
                            }
                            onFocus={() => onActiveBlockChange(block.id)}
                            onBlur={() => onActiveBlockChange(null)}
                            placeholder="Toggle body…"
                            className="text-sm text-fg placeholder:text-fg-tertiary"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {block.type === 'quote' && (
                    <div className="my-1 border-l-2 border-line-strong pl-3">
                      <AutoResizeTextarea
                        plainTextOnly
                        textareaRef={(el) => {
                          if (el) blockInputRefs.current.set(block.id, el);
                          else blockInputRefs.current.delete(block.id);
                        }}
                        value={getBlockText(block)}
                        onChange={(e) =>
                          handleTextChange(block, e.target.value, e.target.selectionStart)
                        }
                        onKeyDown={(e) => void handleTextKeyDown(block, e)}
                        onPaste={(e) => handleTextPaste(block, e)}
                        onNavigateLink={handleMarkdownLinkNavigate}
                        onFocus={() => onActiveBlockChange(block.id)}
                        onBlur={() => onActiveBlockChange(null)}
                        placeholder="Quote…"
                        className="py-0.5 text-sm italic text-fg placeholder:text-fg-tertiary"
                      />
                    </div>
                  )}

                  {block.type === 'callout' && (
                    <div className="my-1 flex items-start gap-2.5 rounded-lg border border-line bg-sidebar px-3 py-2.5">
                      <input
                        type="text"
                        value={typeof block.content?.icon === 'string' ? block.content.icon : '💡'}
                        onChange={(e) =>
                          updateBlockContentDebounced(block.id, {
                            ...block.content,
                            icon: e.target.value,
                          })
                        }
                        maxLength={4}
                        aria-label="Callout icon"
                        className="w-7 shrink-0 rounded bg-transparent text-center text-base outline-none focus:bg-surface"
                      />
                      <AutoResizeTextarea
                        plainTextOnly
                        textareaRef={(el) => {
                          if (el) blockInputRefs.current.set(block.id, el);
                          else blockInputRefs.current.delete(block.id);
                        }}
                        value={getBlockText(block)}
                        onChange={(e) =>
                          handleTextChange(block, e.target.value, e.target.selectionStart)
                        }
                        onKeyDown={(e) => void handleTextKeyDown(block, e)}
                        onPaste={(e) => handleTextPaste(block, e)}
                        onNavigateLink={handleMarkdownLinkNavigate}
                        onFocus={() => onActiveBlockChange(block.id)}
                        onBlur={() => onActiveBlockChange(null)}
                        placeholder="Callout text…"
                        className="text-sm text-fg placeholder:text-fg-tertiary"
                      />
                    </div>
                  )}

                  {block.type === 'code' && (
                    <div className="my-1 rounded-lg border border-code-line bg-code p-3 text-code-fg">
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-[11px] font-medium uppercase tracking-wider text-code-muted">
                          Code
                        </span>
                        <input
                          type="text"
                          value={
                            typeof block.content?.language === 'string'
                              ? block.content.language
                              : 'plaintext'
                          }
                          onChange={(e) =>
                            updateBlockContentDebounced(block.id, {
                              ...block.content,
                              language: e.target.value,
                            })
                          }
                          aria-label="Code language"
                          className="w-28 rounded bg-code-field px-2 py-0.5 text-right font-mono text-[11px] text-code-muted outline-none focus:ring-1 focus:ring-code-muted"
                        />
                      </div>
                      <AutoResizeTextarea
                        plainTextOnly
                        textareaRef={(el) => {
                          if (el) blockInputRefs.current.set(block.id, el);
                          else blockInputRefs.current.delete(block.id);
                        }}
                        value={getBlockText(block)}
                        onChange={(e) =>
                          updateBlockContentDebounced(block.id, {
                            ...block.content,
                            text: e.target.value,
                          })
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Backspace' && getBlockText(block) === '') {
                            e.preventDefault();
                            void deleteBlockById(block.id, true);
                          }
                        }}
                        onFocus={() => onActiveBlockChange(block.id)}
                        onBlur={() => onActiveBlockChange(null)}
                        placeholder="// Write code…"
                        className="font-mono text-xs leading-relaxed text-code-fg placeholder:text-code-muted"
                      />
                    </div>
                  )}

                  {block.type === 'divider' && (
                    <div className="py-3">
                      <hr className="border-line" />
                    </div>
                  )}

                  {block.type === 'child_page' && (() => {
                    const childId =
                      typeof block.content?.child_page_id === 'string'
                        ? block.content.child_page_id
                        : '';
                    const childPage = childId ? pageMap.get(childId) : undefined;
                    return (
                      <button
                        type="button"
                        disabled={!childPage}
                        onClick={() => childPage && onSelectPage(childPage.id)}
                        className="my-1 flex w-full items-center gap-2 rounded-lg border border-line bg-sidebar/70 px-3 py-2 text-left text-sm font-medium text-fg hover:bg-hover disabled:opacity-50"
                      >
                        <PageIcon icon={childPage?.icon} isDatabase={childPage?.is_database} size="sm" />
                        <span className="truncate underline decoration-line-strong underline-offset-2">
                          {childPage ? childPage.title : 'Linked sub-page unavailable'}
                        </span>
                      </button>
                    );
                  })()}

                  {block.type === 'reminder' && (() => {
                    const reminder: ReminderContent = {
                      title: typeof block.content?.title === 'string' ? block.content.title : '',
                      due_at:
                        typeof block.content?.due_at === 'string' ? block.content.due_at : null,
                      completed: Boolean(block.content?.completed),
                      note: typeof block.content?.note === 'string' ? block.content.note : '',
                    };
                    const isOverdue =
                      !reminder.completed &&
                      Boolean(reminder.due_at) &&
                      Date.parse(reminder.due_at as string) < Date.now();

                    return (
                      <div className="my-1 rounded-lg border border-line bg-sidebar/70 p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="checkbox"
                            checked={reminder.completed}
                            onChange={(e) =>
                              updateBlockContentDebounced(
                                block.id,
                                { ...reminder, completed: e.target.checked },
                                true
                              )
                            }
                            aria-label="Reminder completed"
                            className="h-4 w-4 rounded border-line-strong accent-fg"
                          />
                          <input
                            type="text"
                            value={reminder.title}
                            onChange={(e) =>
                              updateBlockContentDebounced(block.id, {
                                ...reminder,
                                title: e.target.value,
                              })
                            }
                            onFocus={() => onActiveBlockChange(block.id)}
                            onBlur={() => onActiveBlockChange(null)}
                            placeholder="Reminder title…"
                            className={`min-w-[10rem] flex-1 bg-transparent text-sm font-medium outline-none ${
                              reminder.completed
                                ? 'text-fg-tertiary line-through'
                                : 'text-fg'
                            }`}
                          />
                          <input
                            type="datetime-local"
                            value={toDatetimeLocalValue(reminder.due_at)}
                            onChange={(e) =>
                              updateBlockContentDebounced(
                                block.id,
                                { ...reminder, due_at: fromDatetimeLocalValue(e.target.value) },
                                true
                              )
                            }
                            aria-label="Reminder due date and time"
                            className={`rounded border bg-surface px-2 py-1 text-xs outline-none ${
                              isOverdue
                                ? 'border-danger/40 text-danger-fg'
                                : 'border-line text-fg'
                            }`}
                          />
                        </div>
                        <input
                          type="text"
                          value={reminder.note ?? ''}
                          onChange={(e) =>
                            updateBlockContentDebounced(block.id, {
                              ...reminder,
                              note: e.target.value,
                            })
                          }
                          onFocus={() => onActiveBlockChange(block.id)}
                          onBlur={() => onActiveBlockChange(null)}
                          placeholder="Add an optional note…"
                          className="mt-2 w-full rounded border border-line bg-surface px-2.5 py-1 text-xs text-fg outline-none focus:border-fg-tertiary"
                        />
                      </div>
                    );
                  })()}

                  {block.type === 'database_view' && (() => {
                    const dbId =
                      typeof block.content?.database_id === 'string'
                        ? block.content.database_id
                        : '';
                    if (!dbId) return null;
                    return (
                      <div className="my-2">
                        <DatabaseView
                          databaseId={dbId}
                          allPages={allPages}
                          onOpenPage={onSelectPage}
                        />
                      </div>
                    );
                  })()}

                  {block.type === 'kanban' && (
                    <div className="my-1.5">
                      <KanbanBlock
                        content={block.content}
                        onChange={(updatedKanban: KanbanContent) =>
                          updateBlockContentDebounced(
                            block.id,
                            updatedKanban as unknown as Record<string, unknown>
                          )
                        }
                      />
                    </div>
                  )}

                  {block.type === 'file' && (() => {
                    const fileId =
                      typeof block.content?.file_id === 'string' ? block.content.file_id : null;
                    const linkedFile = fileId ? fileMap.get(fileId) ?? null : null;

                    return (
                      <div className="my-1.5">
                        <FileBlock
                          blockId={block.id}
                          pageId={page.id}
                          fileId={fileId}
                          fileRecord={linkedFile}
                          onFileLinked={async (uploaded) => {
                            const targetPageId = page.id;
                            cancelPendingBlockSave(block.id);
                            await persistBlockPatch(
                              block.id,
                              { content: { file_id: uploaded.id } },
                              { rethrow: true }
                            );
                            if (mountedPageIdRef.current !== targetPageId) return;
                            commitFiles([
                              uploaded,
                              ...filesRef.current.filter((f) => f.id !== uploaded.id),
                            ]);
                            commitBlocks(
                              blocksRef.current.map((b) =>
                                b.id === block.id
                                  ? { ...b, content: { file_id: uploaded.id } }
                                  : b
                              )
                            );
                          }}
                          onFileUpdated={(updated) => {
                            if (mountedPageIdRef.current !== page.id) return;
                            commitFiles(
                              filesRef.current.map((f) => (f.id === updated.id ? updated : f))
                            );
                          }}
                          onFileDeleted={(deletedFileId) => {
                            if (mountedPageIdRef.current !== page.id) return;
                            commitFiles(
                              filesRef.current.filter((f) => f.id !== deletedFileId)
                            );
                            updateBlockContentDebounced(block.id, { file_id: null }, true);
                          }}
                          onOldFileRemoved={(oldFileId) => {
                            if (mountedPageIdRef.current !== page.id) return;
                            commitFiles(
                              filesRef.current.filter((f) => f.id !== oldFileId)
                            );
                          }}
                          onInsertMarkdownToPage={async (markdown) => {
                            await insertMarkdownContent(markdown);
                          }}
                        />
                      </div>
                    );
                  })()}

                  {isSlashOpen && slashState && (
                    <SlashMenu
                      query={slashState.query}
                      selectedIndex={slashState.selectedIndex}
                      onHighlight={(idx) =>
                        setSlashState((prev) => (prev ? { ...prev, selectedIndex: idx } : null))
                      }
                      onSelect={(item) => void executeSlashCommand(item)}
                      onClose={() => setSlashState(null)}
                    />
                  )}

                  {isTemplatePickerOpen && (
                    <div className="mt-1.5 rounded-lg border border-line bg-surface p-3 shadow-md">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-semibold text-fg">
                          Insert from template
                        </span>
                        <button
                          type="button"
                          onClick={() => setTemplatePicker(null)}
                          className="text-xs text-fg-tertiary hover:text-fg"
                        >
                          Cancel
                        </button>
                      </div>
                      {templates.length === 0 ? (
                        <p className="text-xs text-fg-tertiary">
                          No templates yet. Mark any page with &ldquo;Save as Template&rdquo; first.
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {templates.map((tpl) => (
                            <button
                              key={tpl.id}
                              type="button"
                              onClick={() => void handleApplyTemplateInline(tpl.id)}
                              className="rounded-md border border-line bg-sidebar px-2.5 py-1 text-xs font-medium text-fg hover:bg-hover"
                            >
                              {tpl.icon ? `${tpl.icon} ` : ''}
                              {tpl.title}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
      )}

      {!page.is_database && (() => {
        const explicitChildIds = new Set(
          blocks
            .filter(
              (b) =>
                (b.type === 'child_page' && typeof b.content?.child_page_id === 'string') ||
                (b.type === 'database_view' && typeof b.content?.database_id === 'string')
            )
            .map((b) => String(b.content.child_page_id ?? b.content.database_id))
        );
        const childPages = allPages
          .filter(
            (p) =>
              p.parent_id === page.id &&
              !p.archived &&
              !p.is_template &&
              !explicitChildIds.has(p.id)
          )
          .sort((a, b) => a.position - b.position);
        if (childPages.length === 0) return null;
        return (
          <div className="mt-5 space-y-1.5 border-t border-line pt-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-fg-tertiary">
              Sub-pages ({childPages.length})
            </p>
            <div className="space-y-1">
              {childPages.map((sub) => (
                <div
                  key={sub.id}
                  className="flex w-full items-center gap-2 rounded-lg border border-line bg-sidebar/70 px-2.5 py-1.5 text-sm font-medium text-fg hover:bg-hover"
                >
                  <PageIconPicker
                    icon={sub.icon}
                    isDatabase={sub.is_database}
                    size="sm"
                    title={`Select icon or favicon for ${sub.title}`}
                    onChange={(nextIcon) => {
                      void fetch(`/api/v1/pages/${sub.id}`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ icon: nextIcon }),
                      }).then((res) => {
                        if (res.ok) onPagesRefresh();
                      });
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => onSelectPage(sub.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <span className="min-w-0 flex-1 truncate underline decoration-line-strong underline-offset-2">
                      {sub.title || 'Untitled'}
                    </span>
                    {sub.is_database && (
                      <span className="shrink-0 rounded bg-active/70 px-1.5 py-0.5 text-[10px] font-medium text-fg-secondary">
                        Database
                      </span>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      <div className="mt-6 flex flex-wrap items-center gap-2.5 pb-16">
        <button
          type="button"
          onClick={() => void handleAddBottomBlock()}
          className="rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-fg-secondary hover:bg-sidebar hover:text-fg"
        >
          + Add block
        </button>
        <button
          type="button"
          onClick={() => multiFileInputRef.current?.click()}
          className="rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-fg-secondary hover:bg-sidebar hover:text-fg"
        >
          Upload / Drop files
        </button>
        <span className="text-xs text-fg-tertiary">Type &lsquo;/&rsquo; for commands, or drop files anywhere…</span>
      </div>
      </div>
    </div>
  );
}
