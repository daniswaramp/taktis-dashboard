import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { parseThemeSetting, resolveTheme, THEME_BOOT_SCRIPT, THEME_STORAGE_KEY } from '../src/lib/theme';

test('resolveTheme: explicit settings ignore the OS preference', () => {
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('light', false), 'light');
  assert.equal(resolveTheme('dark', true), 'dark');
  assert.equal(resolveTheme('dark', false), 'dark');
});

test('resolveTheme: system follows the OS preference', () => {
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');
});

test('parseThemeSetting accepts the legacy light/dark values and defaults to system', () => {
  assert.equal(parseThemeSetting('light'), 'light');
  assert.equal(parseThemeSetting('dark'), 'dark');
  assert.equal(parseThemeSetting('system'), 'system');
  assert.equal(parseThemeSetting(null), 'system');
  assert.equal(parseThemeSetting(undefined), 'system');
  assert.equal(parseThemeSetting('solarized'), 'system');
});

/** Run the boot script against a fake document/localStorage/matchMedia. */
function runBootScript(stored: string | null, osDark: boolean) {
  const classes = new Set<string>();
  const listeners: Array<() => void> = [];
  const media = {
    matches: osDark,
    addEventListener: (_: string, fn: () => void) => listeners.push(fn),
  };
  const storage = new Map<string, string>();
  if (stored !== null) storage.set(THEME_STORAGE_KEY, stored);
  const sandbox = {
    document: {
      documentElement: {
        classList: {
          toggle: (name: string, force: boolean) => {
            if (force) classes.add(name);
            else classes.delete(name);
          },
        },
      },
    },
    window: { matchMedia: () => media },
    localStorage: { getItem: (k: string) => storage.get(k) ?? null },
  };
  vm.runInNewContext(THEME_BOOT_SCRIPT, sandbox);
  return {
    isDark: () => classes.has('dark'),
    setOs: (dark: boolean) => {
      media.matches = dark;
      listeners.forEach((fn) => fn());
    },
    setStored: (v: string) => storage.set(THEME_STORAGE_KEY, v),
  };
}

test('boot script matches resolveTheme for every setting/OS combination', () => {
  for (const stored of ['light', 'dark', 'system', null, 'garbage']) {
    for (const osDark of [true, false]) {
      const { isDark } = runBootScript(stored, osDark);
      const expected = resolveTheme(parseThemeSetting(stored), osDark) === 'dark';
      assert.equal(isDark(), expected, `stored=${stored} osDark=${osDark}`);
    }
  }
});

test('boot script follows OS changes only while the setting is system', () => {
  const sys = runBootScript('system', false);
  assert.equal(sys.isDark(), false);
  sys.setOs(true);
  assert.equal(sys.isDark(), true);

  const fixed = runBootScript('light', false);
  fixed.setOs(true);
  assert.equal(fixed.isDark(), false);

  const switched = runBootScript('system', false);
  switched.setStored('light');
  switched.setOs(true);
  assert.equal(switched.isDark(), false);
});

test('root layout wires the boot script into <head> and suppresses hydration warnings', () => {
  const layout = readFileSync(join(__dirname, '..', 'src/app/layout.tsx'), 'utf8');
  assert.match(layout, /THEME_BOOT_SCRIPT/);
  assert.match(layout, /<html lang="en" suppressHydrationWarning>/);
});
