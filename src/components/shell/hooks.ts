'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_MAX_WIDTH = 480;
export const SIDEBAR_DEFAULT_WIDTH = 240;

const WIDTH_KEY = 'sb:sidebar-width';
const COLLAPSED_KEY = 'sb:sidebar-collapsed';
const EXPANDED_KEY = 'sb:tree-expanded';
const RECENT_KEY = 'sb:recent-pages';
const MAX_RECENT = 12;

export function clampSidebarWidth(width: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(width)));
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable (private mode); the setting then just does not persist.
  }
}

export interface SidebarLayout {
  width: number;
  collapsed: boolean;
  /** Collapsed sidebar temporarily floating over the page because the left edge is hovered. */
  peeking: boolean;
  mobileOpen: boolean;
  setCollapsed: (collapsed: boolean) => void;
  toggleCollapsed: () => void;
  setMobileOpen: (open: boolean) => void;
  setPeeking: (peeking: boolean) => void;
  /** Applies a new width and persists it. */
  commitWidth: (width: number) => void;
  /** Live width while dragging (not persisted until `commitWidth`). */
  setWidth: (width: number) => void;
}

/** Sidebar width (200-480px) and collapsed state, both persisted in localStorage. */
export function useSidebarLayout(): SidebarLayout {
  const [width, setWidthState] = useState(SIDEBAR_DEFAULT_WIDTH);
  const [collapsed, setCollapsedState] = useState(false);
  const [peeking, setPeeking] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const saved = Number(readStorage(WIDTH_KEY));
    if (Number.isFinite(saved) && saved > 0) setWidthState(clampSidebarWidth(saved));
    setCollapsedState(readStorage(COLLAPSED_KEY) === '1');
  }, []);

  const setCollapsed = useCallback((next: boolean) => {
    setCollapsedState(next);
    setPeeking(false);
    writeStorage(COLLAPSED_KEY, next ? '1' : '0');
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsedState((prev) => {
      writeStorage(COLLAPSED_KEY, prev ? '0' : '1');
      return !prev;
    });
    setPeeking(false);
  }, []);

  const setWidth = useCallback((next: number) => setWidthState(clampSidebarWidth(next)), []);
  const commitWidth = useCallback((next: number) => {
    const clamped = clampSidebarWidth(next);
    setWidthState(clamped);
    writeStorage(WIDTH_KEY, String(clamped));
  }, []);

  return {
    width,
    collapsed,
    peeking,
    mobileOpen,
    setCollapsed,
    toggleCollapsed,
    setMobileOpen,
    setPeeking,
    commitWidth,
    setWidth,
  };
}

/** Expanded tree rows, persisted. Keys are page ids, prefixed per section (for example `fav:`). */
export function useExpandedKeys(): {
  expanded: ReadonlySet<string>;
  toggle: (key: string) => void;
  expand: (keys: string[]) => void;
} {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const loaded = useRef(false);

  useEffect(() => {
    try {
      const raw = readStorage(EXPANDED_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        setExpanded((prev) => new Set([...prev, ...parsed.filter((v): v is string => typeof v === 'string')]));
      }
    } catch {
      // Ignore corrupt data.
    }
    loaded.current = true;
  }, []);

  const persist = useCallback((next: ReadonlySet<string>) => {
    if (loaded.current) writeStorage(EXPANDED_KEY, JSON.stringify([...next]));
  }, []);

  const toggle = useCallback(
    (key: string) => {
      setExpanded((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        persist(next);
        return next;
      });
    },
    [persist],
  );

  const expand = useCallback(
    (keys: string[]) => {
      setExpanded((prev) => {
        if (keys.every((k) => prev.has(k))) return prev;
        const next = new Set(prev);
        for (const k of keys) next.add(k);
        persist(next);
        return next;
      });
    },
    [persist],
  );

  return { expanded, toggle, expand };
}

/** Most recently opened page ids (newest first), persisted. */
export function useRecentPages(): { recentIds: string[]; remember: (id: string) => void; forget: (id: string) => void } {
  const [recentIds, setRecentIds] = useState<string[]>([]);

  useEffect(() => {
    try {
      const parsed: unknown = JSON.parse(readStorage(RECENT_KEY) ?? '[]');
      if (Array.isArray(parsed)) setRecentIds(parsed.filter((v): v is string => typeof v === 'string'));
    } catch {
      // Ignore corrupt data.
    }
  }, []);

  const remember = useCallback((id: string) => {
    setRecentIds((prev) => {
      const next = [id, ...prev.filter((p) => p !== id)].slice(0, MAX_RECENT);
      writeStorage(RECENT_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const forget = useCallback((id: string) => {
    setRecentIds((prev) => {
      if (!prev.includes(id)) return prev;
      const next = prev.filter((p) => p !== id);
      writeStorage(RECENT_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  return { recentIds, remember, forget };
}

/** True on Apple platforms, where shortcuts use ⌘ instead of Ctrl. */
export function useIsMac(): boolean {
  const [mac, setMac] = useState(false);
  useEffect(() => {
    setMac(/mac|iphone|ipad/i.test(navigator.platform));
  }, []);
  return mac;
}
