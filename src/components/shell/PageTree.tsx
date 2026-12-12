'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronRight, MoreHorizontal, Pencil, Plus, Star, StarOff, Trash2 } from 'lucide-react';
import type { PageNode } from '@/lib/page-tree';
import { PageIcon } from '../PageIconPicker';
import { FloatingMenu, MenuItem, MenuSeparator } from '../ui/FloatingMenu';

/** Indent per nesting level, in px (the mockup uses 14). */
export const TREE_INDENT = 14;

export interface PageTreeProps {
  nodes: PageNode[];
  /** Accessible name of the tree, for example "Favorites". */
  label: string;
  /** Distinguishes expansion state between sections that show the same page ("fav:"). */
  keyPrefix?: string;
  expanded: ReadonlySet<string>;
  onToggleExpanded: (key: string) => void;
  activePageId: string | null;
  favoriteIds: ReadonlySet<string>;
  onSelect: (pageId: string) => void;
  onAddSubpage: (parentId: string) => void;
  onToggleFavorite: (pageId: string, favorite: boolean) => void;
  onRename: (pageId: string, title: string) => void;
  onTrash: (pageId: string) => void;
  selectMode?: boolean;
  selectedIds?: ReadonlySet<string>;
  onToggleSelected?: (pageId: string) => void;
}

interface MenuState {
  node: PageNode;
  anchorRect: DOMRect | null;
}

/**
 * Sidebar page tree with unlimited nesting. Every row has a chevron toggle (aria-expanded), the
 * page icon and title (aria-current on the open page) and, on hover or keyboard focus, a "···"
 * menu (favorite, rename, move to Trash) and a "+" that adds a sub-page.
 * Keyboard: Tab/Enter work everywhere; ArrowUp/Down move between rows, ArrowRight/Left
 * expand/collapse.
 */
export function PageTree(props: PageTreeProps) {
  const { nodes, label, keyPrefix = '' } = props;
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const anchorRef = useRef<HTMLElement | null>(null);
  const treeRef = useRef<HTMLUListElement | null>(null);

  const openMenu = (node: PageNode, trigger: HTMLElement | null, anchorRect: DOMRect | null = null) => {
    anchorRef.current = trigger;
    setMenu({ node, anchorRect });
  };

  const moveFocus = (from: HTMLElement, delta: number | 'first' | 'last') => {
    const items = Array.from(treeRef.current?.querySelectorAll<HTMLElement>('[data-tree-main]') ?? []);
    const index = items.indexOf(from);
    const target =
      delta === 'first' ? 0 : delta === 'last' ? items.length - 1 : Math.max(0, Math.min(items.length - 1, index + delta));
    items[target]?.focus();
  };

  const menuNode = menu?.node ?? null;
  const isFavorite = menuNode ? props.favoriteIds.has(menuNode.page.id) : false;

  return (
    <>
      <ul ref={treeRef} role="tree" aria-label={label} className="m-0 list-none p-0">
        {nodes.map((node) => (
          <TreeRow
            key={node.page.id}
            node={node}
            depth={0}
            props={props}
            keyPrefix={keyPrefix}
            menuForId={menuNode?.page.id ?? null}
            renamingId={renamingId}
            setRenamingId={setRenamingId}
            openMenu={openMenu}
            moveFocus={moveFocus}
          />
        ))}
      </ul>

      <FloatingMenu
        open={menu !== null}
        onClose={(returnFocus) => {
          setMenu(null);
          if (returnFocus) anchorRef.current?.focus();
        }}
        anchorRef={anchorRef}
        anchorRect={menu?.anchorRect}
        width={224}
        label={menuNode ? `${menuNode.page.title || 'Untitled'} actions` : 'Page actions'}
      >
        {menuNode && (
          <>
            <MenuItem
              icon={isFavorite ? <StarOff className="h-4 w-4" /> : <Star className="h-4 w-4" />}
              onSelect={() => {
                props.onToggleFavorite(menuNode.page.id, !isFavorite);
                setMenu(null);
              }}
            >
              {isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            </MenuItem>
            <MenuItem
              icon={<Pencil className="h-4 w-4" />}
              onSelect={() => {
                setRenamingId(menuNode.page.id);
                setMenu(null);
              }}
            >
              Rename
            </MenuItem>
            <MenuSeparator />
            <MenuItem
              icon={<Trash2 className="h-4 w-4" />}
              danger
              onSelect={() => {
                props.onTrash(menuNode.page.id);
                setMenu(null);
              }}
            >
              Move to Trash
            </MenuItem>
          </>
        )}
      </FloatingMenu>
    </>
  );
}

function TreeRow({
  node,
  depth,
  props,
  keyPrefix,
  menuForId,
  renamingId,
  setRenamingId,
  openMenu,
  moveFocus,
}: {
  node: PageNode;
  depth: number;
  props: PageTreeProps;
  keyPrefix: string;
  menuForId: string | null;
  renamingId: string | null;
  setRenamingId: (id: string | null) => void;
  openMenu: (node: PageNode, trigger: HTMLElement | null, rect?: DOMRect | null) => void;
  moveFocus: (from: HTMLElement, delta: number | 'first' | 'last') => void;
}) {
  const { page } = node;
  const expandKey = `${keyPrefix}${page.id}`;
  const isExpanded = props.expanded.has(expandKey);
  const isActive = props.activePageId === page.id;
  const menuOpen = menuForId === page.id;
  const title = page.title || 'Untitled';
  const selecting = Boolean(props.selectMode);
  const isSelected = props.selectedIds?.has(page.id) ?? false;
  const renaming = renamingId === page.id;

  const onTitleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        moveFocus(e.currentTarget, 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        moveFocus(e.currentTarget, -1);
        break;
      case 'Home':
        e.preventDefault();
        moveFocus(e.currentTarget, 'first');
        break;
      case 'End':
        e.preventDefault();
        moveFocus(e.currentTarget, 'last');
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (!isExpanded) props.onToggleExpanded(expandKey);
        else moveFocus(e.currentTarget, 1);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (isExpanded) props.onToggleExpanded(expandKey);
        break;
    }
  };

  const actionBtn =
    'btn-press flex h-5 w-5 items-center justify-center rounded text-fg-secondary outline-none hover:bg-line-strong focus-visible:ring-2 focus-visible:ring-accent/50';

  return (
    <li role="treeitem" aria-expanded={isExpanded} aria-level={depth + 1} aria-selected={isActive}>
      <div
        onContextMenu={(e) => {
          if (selecting || renaming) return;
          e.preventDefault();
          openMenu(node, null, new DOMRect(e.clientX, e.clientY, 0, 0));
        }}
        style={{ paddingLeft: depth * TREE_INDENT }}
        className={`group mx-2 flex h-7 items-center gap-1.5 rounded-md pr-2 text-[14px] ${
          isActive ? 'bg-active font-semibold text-fg' : menuOpen ? 'bg-hover text-fg-secondary' : 'text-fg-secondary hover:bg-hover'
        }`}
      >
        <button
          type="button"
          onClick={() => props.onToggleExpanded(expandKey)}
          aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${title}`}
          aria-expanded={isExpanded}
          className="btn-press flex h-4 w-4 shrink-0 items-center justify-center rounded text-fg-tertiary outline-none hover:bg-line-strong focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <ChevronRight
            className={`h-3.5 w-3.5 transition-transform duration-150 ${isExpanded ? 'rotate-90' : ''}`}
            aria-hidden="true"
          />
        </button>

        {selecting && (
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => props.onToggleSelected?.(page.id)}
            aria-label={`Select ${title}`}
            className="h-3.5 w-3.5 shrink-0 accent-accent"
          />
        )}

        {renaming ? (
          <RenameInput
            initial={page.title}
            onCommit={(next) => {
              setRenamingId(null);
              if (next !== page.title) props.onRename(page.id, next);
            }}
            onCancel={() => setRenamingId(null)}
          />
        ) : (
          <button
            type="button"
            data-tree-main=""
            aria-current={isActive ? 'page' : undefined}
            onClick={() => (selecting ? props.onToggleSelected?.(page.id) : props.onSelect(page.id))}
            onKeyDown={onTitleKeyDown}
            className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center text-[14px] leading-none">
              <PageIcon icon={page.icon} isDatabase={page.is_database} size="sm" />
            </span>
            <span className="truncate">{title}</span>
          </button>
        )}

        {!selecting && !renaming && (
          <span
            className={`shrink-0 items-center gap-0.5 group-hover:flex group-focus-within:flex ${menuOpen ? 'flex' : 'hidden'}`}
          >
            <button
              type="button"
              aria-label={`Actions for ${title}`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={(e) => openMenu(node, e.currentTarget)}
              className={actionBtn}
            >
              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={`Add a sub-page to ${title}`}
              title="Add a page inside"
              onClick={() => props.onAddSubpage(page.id)}
              className={actionBtn}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </span>
        )}
      </div>

      {isExpanded &&
        (node.children.length > 0 ? (
          <ul role="group" className="m-0 list-none p-0">
            {node.children.map((child) => (
              <TreeRow
                key={child.page.id}
                node={child}
                depth={depth + 1}
                props={props}
                keyPrefix={keyPrefix}
                menuForId={menuForId}
                renamingId={renamingId}
                setRenamingId={setRenamingId}
                openMenu={openMenu}
                moveFocus={moveFocus}
              />
            ))}
          </ul>
        ) : (
          <div
            style={{ paddingLeft: (depth + 1) * TREE_INDENT + 22 }}
            className="mx-2 flex h-7 items-center text-[13px] text-fg-tertiary"
          >
            No pages inside
          </div>
        ))}
    </li>
  );
}

function RenameInput({
  initial,
  onCommit,
  onCancel,
}: {
  initial: string;
  onCommit: (title: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement | null>(null);
  const done = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const commit = () => {
    if (done.current) return;
    done.current = true;
    const trimmed = value.trim();
    onCommit(trimmed || 'Untitled');
  };

  return (
    <input
      ref={ref}
      value={value}
      aria-label="Page title"
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          done.current = true;
          onCancel();
        }
      }}
      className="h-6 min-w-0 flex-1 rounded border border-accent bg-bg px-1.5 text-[14px] text-fg outline-none"
    />
  );
}
