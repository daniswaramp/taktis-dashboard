'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronRight, ChevronsUpDown, Download, LogOut, Moon, Settings, Sun } from 'lucide-react';
import { THEME_OPTIONS, type ThemeSetting } from '@/lib/theme';
import { TaktisLogo } from './ui/TaktisLogo';
import { FloatingMenu, MenuItem, MenuSeparator } from './ui/FloatingMenu';
import { useTheme } from './ui/useTheme';

const WORKSPACE_NAME = 'Taktis';

const THEME_ICON: Record<ThemeSetting, typeof Sun> = {
  light: Sun,
  dark: Moon,
  // The mockup uses the cog for "System".
  system: Settings,
};

/** Shortcut hint for opening Settings, matching the platform's modifier key. */
function useSettingsShortcutHint(): string {
  const [hint, setHint] = useState('Ctrl+,');
  useEffect(() => {
    if (/mac|iphone|ipad/i.test(navigator.platform)) setHint('⌘,');
  }, []);
  return hint;
}

/**
 * Notion-style workspace switcher: logo + workspace name + chevrons. Opens a menu with the
 * workspace and account (logo, name, email), Settings, a Theme submenu, Import from Notion
 * and Log out. Keyboard: Enter/Space/ArrowDown open, arrows move, ArrowRight/Enter on Theme
 * opens its submenu, Esc closes one level and returns focus.
 */
export function WorkspaceSwitcher({
  userEmail,
  onOpenSettings,
  onImportFromNotion,
  onSignOut,
  menuAnchorRef,
}: {
  userEmail: string;
  onOpenSettings: () => void;
  onImportFromNotion: () => void;
  onSignOut: () => void;
  /** Element the menu is aligned to (the whole sidebar header row). Defaults to the trigger. */
  menuAnchorRef?: React.RefObject<HTMLElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [themeByKeyboard, setThemeByKeyboard] = useState(false);
  const { setting, resolved, setTheme } = useTheme();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const themeItemRef = useRef<HTMLButtonElement | null>(null);
  const menuId = useId();
  const settingsHint = useSettingsShortcutHint();

  const closeAll = useCallback((returnFocus: boolean) => {
    setThemeOpen(false);
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  const runAndClose = (action: () => void) => () => {
    closeAll(false);
    action();
  };

  const ThemeIcon = resolved === 'dark' ? Moon : Sun;
  const currentLabel = THEME_OPTIONS.find((o) => o.value === setting)?.label ?? 'System';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${WORKSPACE_NAME} workspace menu`}
        onClick={() => (open ? closeAll(false) : setOpen(true))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className="flex h-[34px] min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 text-left text-[14px] font-semibold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      >
        <TaktisLogo variant="mark" height={20} />
        <span className="truncate">{WORKSPACE_NAME}</span>
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-fg-tertiary" aria-hidden="true" />
      </button>

      <FloatingMenu
        open={open}
        onClose={closeAll}
        anchorRef={menuAnchorRef ?? triggerRef}
        width={300}
        label="Workspace"
        className="ml-0.5"
      >
        <div id={menuId} className="flex items-center gap-2.5 px-3.5 pb-2.5 pt-2">
          <TaktisLogo variant="mark" height={30} />
          <div className="min-w-0">
            <div className="truncate font-semibold">{WORKSPACE_NAME}</div>
            <div className="truncate text-[12px] text-fg-secondary">{userEmail}</div>
          </div>
        </div>
        <MenuSeparator />
        <MenuItem
          icon={<Settings className="h-4 w-4" />}
          hint={settingsHint}
          onSelect={runAndClose(onOpenSettings)}
          onMouseEnter={() => setThemeOpen(false)}
        >
          Settings
        </MenuItem>
        <MenuItem
          ref={themeItemRef}
          icon={<ThemeIcon className="h-4 w-4" />}
          active={themeOpen}
          aria-haspopup="menu"
          aria-expanded={themeOpen}
          onSelect={() => {
            setThemeByKeyboard(false);
            setThemeOpen(true);
          }}
          onMouseEnter={() => {
            setThemeByKeyboard(false);
            setThemeOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              setThemeByKeyboard(true);
              setThemeOpen(true);
            }
          }}
          trailing={
            <span className="flex shrink-0 items-center gap-0.5 text-[12px] text-fg-tertiary">
              {currentLabel}
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          }
        >
          Theme
        </MenuItem>
        <MenuItem
          icon={<Download className="h-4 w-4" />}
          onSelect={runAndClose(onImportFromNotion)}
          onMouseEnter={() => setThemeOpen(false)}
        >
          Import from Notion
        </MenuItem>
        <MenuSeparator />
        <MenuItem
          icon={<LogOut className="h-4 w-4" />}
          onSelect={runAndClose(onSignOut)}
          onMouseEnter={() => setThemeOpen(false)}
        >
          Log out
        </MenuItem>
      </FloatingMenu>

      <FloatingMenu
        open={open && themeOpen}
        onClose={(returnFocus) => {
          setThemeOpen(false);
          if (returnFocus) themeItemRef.current?.focus();
        }}
        anchorRef={themeItemRef}
        placement="right-start"
        width={170}
        label="Theme"
        autoFocus={themeByKeyboard}
      >
        {THEME_OPTIONS.map((option) => {
          const Icon = THEME_ICON[option.value];
          const selected = setting === option.value;
          return (
            <MenuItem
              key={option.value}
              role="menuitemradio"
              checked={selected}
              icon={<Icon className="h-4 w-4" />}
              active={selected}
              onSelect={() => setTheme(option.value)}
              trailing={selected ? <Check className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" /> : undefined}
            >
              {option.label}
            </MenuItem>
          );
        })}
      </FloatingMenu>
    </>
  );
}
