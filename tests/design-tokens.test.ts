import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';

const ROOT = join(__dirname, '..');
const SCAN_DIRS = ['src/components', 'src/app'];

/** Raw Tailwind palette classes, e.g. `text-neutral-500` or `hover:bg-red-50`. */
const RAW_PALETTE =
  /(?<![\w-])(?:text|bg|border|ring|from|to|divide|placeholder|outline|fill|stroke)-(?:neutral|gray|zinc|slate|stone|red|blue|amber|green|emerald|indigo|sky|rose|orange|yellow|purple|violet|pink)-\d{2,3}(?![\w-])/g;

/** Arbitrary hex colors, e.g. `bg-[#2383E2]` or `border-[#fff]/50`. */
const ARBITRARY_HEX =
  /(?<![\w-])(?:text|bg|border|ring|from|to|via|divide|placeholder|outline|fill|stroke|decoration|accent|shadow|caret)-\[#[0-9a-fA-F]{3,8}\]/g;

function collect(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) collect(full, out);
    else if (full.endsWith('.tsx')) out.push(full);
  }
  return out;
}

function findViolations(pattern: RegExp): string[] {
  const hits: string[] = [];
  for (const dir of SCAN_DIRS) {
    for (const file of collect(join(ROOT, dir))) {
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        for (const match of line.matchAll(pattern)) {
          hits.push(`${relative(ROOT, file)}:${i + 1}  ${match[0]}`);
        }
      });
    }
  }
  return hits;
}

test('components use design-token utilities, not raw Tailwind palette classes', () => {
  const hits = findViolations(RAW_PALETTE);
  assert.deepEqual(
    hits,
    [],
    `Use token utilities (text-fg, bg-sidebar, border-line, text-danger-fg, ...) instead:\n${hits.join('\n')}`,
  );
});

test('components do not use arbitrary hex colors', () => {
  const hits = findViolations(ARBITRARY_HEX);
  assert.deepEqual(
    hits,
    [],
    `Define a token in globals.css instead of an arbitrary hex color:\n${hits.join('\n')}`,
  );
});

test('globals.css defines class-based dark mode and the core tokens', () => {
  const css = readFileSync(join(ROOT, 'src/app/globals.css'), 'utf8');
  assert.match(css, /@custom-variant dark \(&:where\(\.dark, \.dark \*\)\);/);
  for (const token of [
    '--bg',
    '--bg-sidebar',
    '--text',
    '--text-secondary',
    '--text-tertiary',
    '--border',
    '--hover',
    '--accent',
    '--selection',
    '--danger',
    '--brand',
  ]) {
    assert.match(css, new RegExp(`${token}:`), `missing ${token}`);
  }
  for (const color of [
    'default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red',
  ]) {
    assert.match(css, new RegExp(`--color-text-${color}:`), `missing text color ${color}`);
    assert.match(css, new RegExp(`--color-bg-${color}:`), `missing bg color ${color}`);
  }
});
