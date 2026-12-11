'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronsUpDown, Download, LogOut, Settings } from 'lucide-react';
import { THEME_OPTIONS } from '@/lib/theme';
import { TaktisLogo } from './ui/TaktisLogo';
import { useTheme } from './ui/useTheme';

const WORKSPACE_NAME = 'Taktis';

const ITEM_CLASS =
  'btn-press flex w-full items-center gap-2.5 rounded-[4px] px-2 py-[5px] text-left text-[13.5px] text-fg outline-none hover:bg-hover focus-visible:bg-active';

/**
 * Notion-style workspace switcher: logo + workspace name + chevron. Opens a
 * menu with account/workspace actions. Keyboard: Enter/Space/ArrowDown open,
 * arrows/Home/End move, Esc closes and returns focus to the trigger.
 */
export function WorkspaceSwitcher({
  userEmail,
  onOpenSettings,
  onImportFromNotion,
  onSignOut,
}: {
  userEmail: string;
  onOpenSettings: () => void;
  onImportFromNotion: () => void;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { setting, setTheme } = useTheme();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();

  const getItems = useCallback(
    () =>
      Array.from(
        menuRef.current?.querySelectorAll<HTMLElement>(
          '[role="menuitem"], [role="menuitemradio"]',
        ) ?? [],
      ),
    [],
  );

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  // Move focus into the menu when it opens.
  useEffect(() => {
    if (open) getItems()[0]?.focus();
  }, [open, getItems]);

  // Click outside closes.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = getItems();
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
        close(true);
        return;
      case 'Tab':
        close(false);
        return;
      default:
        return;
    }
    e.preventDefault();
    items[next]?.focus();
  };

  const runAndClose = (action: () => void) => () => {
    close(false);
    action();
  };

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${WORKSPACE_NAME} workspace menu`}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className="btn-press flex h-8 max-w-full min-w-0 items-center gap-2 rounded-[4px] px-1.5 text-left text-[13.5px] font-medium text-fg hover:bg-hover aria-expanded:bg-hover"
      >
        <TaktisLogo variant="mark" height={20} />
        <span className="truncate">{WORKSPACE_NAME}</span>
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-fg-tertiary" aria-hidden="true" />
      </button>

      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-[264px] max-w-[calc(100vw-1.5rem)] rounded-lg border border-line bg-surface p-1 text-fg shadow-lg">
          <div className="flex items-center gap-2.5 px-2 py-2">
            <TaktisLogo variant="mark" height={28} />
            <div className="min-w-0">
              <div className="truncate text-[13.5px] font-medium">{WORKSPACE_NAME}</div>
              <div className="truncate text-[12px] text-fg-secondary">{userEmail}</div>
            </div>
          </div>
          <div className="my-1 h-px bg-line" role="separator" />

          <div
            id={menuId}
            ref={menuRef}
            role="menu"
            aria-label="Workspace"
            onKeyDown={onMenuKeyDown}
          >
            <button type="button" role="menuitem" tabIndex={-1} className={ITEM_CLASS} onClick={runAndClose(onOpenSettings)}>
              <Settings className="h-4 w-4 shrink-0 text-fg-secondary" aria-hidden="true" />
              <span>Settings</span>
            </button>

            <div role="group" aria-label="Theme" className="py-1">
              <div className="px-2 pb-0.5 pt-1 text-[11.5px] font-medium text-fg-secondary">Theme</div>
              {THEME_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={setting === option.value}
                  tabIndex={-1}
                  className={ITEM_CLASS}
                  onClick={() => setTheme(option.value)}
                >
                  <span className="w-4 shrink-0" aria-hidden="true">
                    {setting === option.value && <Check className="h-4 w-4" />}
                  </span>
                  <span>{option.label}</span>
                </button>
              ))}
            </div>

            <button type="button" role="menuitem" tabIndex={-1} className={ITEM_CLASS} onClick={runAndClose(onImportFromNotion)}>
              <Download className="h-4 w-4 shrink-0 text-fg-secondary" aria-hidden="true" />
              <span>Import from Notion</span>
            </button>

            <div className="my-1 h-px bg-line" role="separator" />

            <button type="button" role="menuitem" tabIndex={-1} className={ITEM_CLASS} onClick={runAndClose(onSignOut)}>
              <LogOut className="h-4 w-4 shrink-0 text-fg-secondary" aria-hidden="true" />
              <span>Log out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
