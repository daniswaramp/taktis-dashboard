/**
 * Theme helpers shared by the app shell, the workspace switcher and the
 * inline boot script in the root layout.
 *
 * `html.dark` is the single source of truth for dark mode. The user's choice
 * (`light` | `dark` | `system`) lives in localStorage under `taktis-theme`.
 */

export type ThemeSetting = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'taktis-theme';
export const DEFAULT_THEME: ThemeSetting = 'system';
export const THEME_CHANGE_EVENT = 'taktis-theme-change';

export const THEME_OPTIONS: ReadonlyArray<{ value: ThemeSetting; label: string }> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

/** Narrow an unknown stored value to a valid setting (old `light`/`dark` values stay valid). */
export function parseThemeSetting(value: unknown): ThemeSetting {
  return value === 'light' || value === 'dark' || value === 'system' ? value : DEFAULT_THEME;
}

/** Resolve a setting plus the OS preference to the concrete theme to render. */
export function resolveTheme(setting: ThemeSetting, systemPrefersDark: boolean): ResolvedTheme {
  if (setting === 'light') return 'light';
  if (setting === 'dark') return 'dark';
  return systemPrefersDark ? 'dark' : 'light';
}

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function readStoredTheme(): ThemeSetting {
  try {
    return parseThemeSetting(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

/** Toggle the `dark` class on <html>. */
export function applyResolvedTheme(resolved: ResolvedTheme): void {
  document.documentElement.classList.toggle('dark', resolved === 'dark');
}

/** Persist and apply a setting, then notify other listeners in this tab. */
export function setTheme(setting: ThemeSetting): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, setting);
  } catch {
    // Ignore storage restrictions; the choice still applies for this page view.
  }
  applyResolvedTheme(resolveTheme(setting, systemPrefersDark()));
  window.dispatchEvent(new CustomEvent<ThemeSetting>(THEME_CHANGE_EVENT, { detail: setting }));
}

/**
 * Subscribe to setting changes made in this tab (setTheme) or another tab
 * (storage event). Returns an unsubscribe function.
 */
export function subscribeTheme(listener: (setting: ThemeSetting) => void): () => void {
  const onChange = (e: Event) => listener(parseThemeSetting((e as CustomEvent<ThemeSetting>).detail));
  const onStorage = (e: StorageEvent) => {
    if (e.key !== THEME_STORAGE_KEY) return;
    const setting = parseThemeSetting(e.newValue);
    applyResolvedTheme(resolveTheme(setting, systemPrefersDark()));
    listener(setting);
  };
  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(THEME_CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * Inline script run in <head> before first paint. Keep it dependency free and
 * wrapped in try/catch: it must never throw. It mirrors resolveTheme() and
 * keeps following the OS while the setting is `system`.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var k=${JSON.stringify(
  THEME_STORAGE_KEY,
)},r=document.documentElement,m=window.matchMedia('(prefers-color-scheme: dark)');function s(){var v=null;try{v=localStorage.getItem(k)}catch(e){}return v==='light'||v==='dark'?v:'system'}function a(){var t=s();r.classList.toggle('dark',t==='dark'||(t==='system'&&m.matches))}a();if(m.addEventListener)m.addEventListener('change',function(){if(s()==='system')a()});else if(m.addListener)m.addListener(function(){if(s()==='system')a()})}catch(e){}})();`;
