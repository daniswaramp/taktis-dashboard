'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

export type MenuPlacement = 'bottom-start' | 'bottom-end' | 'right-start' | 'top-start';

const GAP = 4;
const MARGIN = 8;

/** Fixed-position coordinates for a menu next to its anchor, kept inside the viewport. */
export function computeMenuPosition(
  anchor: DOMRect,
  size: { width: number; height: number },
  placement: MenuPlacement,
  viewport: { width: number; height: number },
): { top: number; left: number } {
  let left: number;
  let top: number;
  switch (placement) {
    case 'bottom-end':
      left = anchor.right - size.width;
      top = anchor.bottom + GAP;
      break;
    case 'right-start':
      left = anchor.right + GAP;
      top = anchor.top - 6;
      // Not enough room on the right: open on the left side of the anchor instead.
      if (left + size.width > viewport.width - MARGIN) left = anchor.left - size.width - GAP;
      break;
    case 'top-start':
      left = anchor.left;
      top = anchor.top - size.height - GAP;
      break;
    default:
      left = anchor.left;
      top = anchor.bottom + GAP;
  }
  // Flip vertically when it would run off the bottom and there is more room above.
  if (placement !== 'top-start' && top + size.height > viewport.height - MARGIN) {
    const above = anchor.top - size.height - GAP;
    if (placement === 'right-start') top = viewport.height - MARGIN - size.height;
    else if (above >= MARGIN) top = above;
  }
  left = Math.max(MARGIN, Math.min(left, viewport.width - size.width - MARGIN));
  top = Math.max(MARGIN, Math.min(top, viewport.height - size.height - MARGIN));
  return { top, left };
}

const ITEM_SELECTOR = '[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled]), [role="menuitemcheckbox"]:not([disabled])';

export interface FloatingMenuProps {
  open: boolean;
  onClose: (returnFocus: boolean) => void;
  /** Element the menu is attached to. Clicks on it do not count as "outside". */
  anchorRef: React.RefObject<HTMLElement | null>;
  /** Used instead of the anchor's own rect, for example a hovered row. */
  anchorRect?: DOMRect | null;
  placement?: MenuPlacement;
  width?: number;
  label: string;
  className?: string;
  /** Focus the first item when the menu opens (default true). */
  autoFocus?: boolean;
  children: ReactNode;
}

/**
 * Accessible popup menu rendered in a portal (so scrolling sidebars never clip it).
 * Keyboard: arrows/Home/End move, Esc closes and restores focus, Tab closes.
 */
export function FloatingMenu({
  open,
  onClose,
  anchorRef,
  anchorRect,
  placement = 'bottom-start',
  width = 220,
  label,
  className = '',
  autoFocus = true,
  children,
}: FloatingMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const reposition = useCallback(() => {
    const menu = menuRef.current;
    const anchor = anchorRect ?? anchorRef.current?.getBoundingClientRect();
    if (!menu || !anchor) return;
    setPos(
      computeMenuPosition(
        anchor,
        { width: menu.offsetWidth, height: menu.offsetHeight },
        placement,
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
  }, [anchorRef, anchorRect, placement]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    reposition();
  }, [open, reposition, children]);

  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', reposition);
    return () => window.removeEventListener('resize', reposition);
  }, [open, reposition]);

  useEffect(() => {
    if (open && autoFocus) {
      menuRef.current?.querySelector<HTMLElement>(ITEM_SELECTOR)?.focus();
    }
  }, [open, autoFocus]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      // A sibling submenu belongs to the same menu tree.
      if (target instanceof Element && target.closest('[data-floating-menu]')) return;
      onClose(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, onClose, anchorRef]);

  if (!open || typeof document === 'undefined') return null;

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? []);
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    switch (e.key) {
      case 'ArrowDown':
        next = index < 0 ? 0 : (index + 1) % items.length;
        break;
      case 'ArrowUp':
        next = index <= 0 ? items.length - 1 : index - 1;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = items.length - 1;
        break;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        onClose(true);
        return;
      case 'Tab':
        onClose(false);
        return;
      default:
        return;
    }
    e.preventDefault();
    items[next]?.focus();
  };

  const style: CSSProperties = {
    width,
    top: pos?.top ?? 0,
    left: pos?.left ?? 0,
    visibility: pos ? 'visible' : 'hidden',
  };

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      data-floating-menu=""
      onKeyDown={onKeyDown}
      style={style}
      className={`fixed z-[70] max-w-[calc(100vw-16px)] rounded-lg bg-surface py-1.5 text-[14px] text-fg shadow-popover ${className}`}
    >
      {children}
    </div>,
    document.body,
  );
}

const ITEM_BASE =
  'btn-press mx-1 flex h-[30px] w-[calc(100%-8px)] items-center gap-2.5 rounded-[5px] px-3 text-left outline-none hover:bg-hover focus-visible:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-50';

export function MenuItem({
  icon,
  children,
  hint,
  trailing,
  danger = false,
  active = false,
  role = 'menuitem',
  checked,
  onSelect,
  ...rest
}: {
  icon?: ReactNode;
  children: ReactNode;
  /** Right-aligned secondary text, for example a shortcut. */
  hint?: ReactNode;
  trailing?: ReactNode;
  danger?: boolean;
  /** Highlighted like a hovered row (for example a menu item whose submenu is open). */
  active?: boolean;
  role?: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox';
  checked?: boolean;
  onSelect?: () => void;
} & Omit<React.ComponentProps<'button'>, 'onSelect' | 'role' | 'children'>) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={role === 'menuitem' ? undefined : checked}
      tabIndex={-1}
      onClick={onSelect}
      {...rest}
      className={`${ITEM_BASE} ${danger ? 'text-danger-fg' : 'text-fg'} ${active ? 'bg-hover' : ''}`}
    >
      {icon && (
        <span className={`flex h-4 w-4 shrink-0 items-center justify-center ${danger ? '' : 'text-fg-secondary'}`} aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint && <span className="shrink-0 text-[12px] text-fg-tertiary">{hint}</span>}
      {trailing}
    </button>
  );
}

export function MenuSeparator() {
  return <div role="separator" className="my-1.5 h-px bg-line" />;
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="px-4 pb-1 pt-2 text-[12px] font-semibold text-fg-secondary">{children}</div>;
}
