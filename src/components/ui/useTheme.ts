'use client';

import { useEffect, useState } from 'react';
import {
  DEFAULT_THEME,
  readStoredTheme,
  resolveTheme,
  setTheme,
  subscribeTheme,
  type ResolvedTheme,
  type ThemeSetting,
} from '@/lib/theme';

/**
 * React view of the shared theme state. Every consumer stays in sync because
 * changes go through `setTheme` (localStorage + html.dark + a window event).
 * The first render uses the default so server and client markup match.
 */
export function useTheme(): {
  setting: ThemeSetting;
  resolved: ResolvedTheme;
  setTheme: (setting: ThemeSetting) => void;
} {
  const [setting, setSetting] = useState<ThemeSetting>(DEFAULT_THEME);
  const [systemDark, setSystemDark] = useState(false);

  useEffect(() => {
    setSetting(readStoredTheme());
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemDark(mq.matches);
    const onMq = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onMq);
    const unsubscribe = subscribeTheme(setSetting);
    return () => {
      mq.removeEventListener('change', onMq);
      unsubscribe();
    };
  }, []);

  return { setting, resolved: resolveTheme(setting, systemDark), setTheme };
}
