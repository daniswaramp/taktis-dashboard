import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const read = (name: string) => readFileSync(join(__dirname, '..', 'public', name), 'utf8');
const geometry = (svg: string) => [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);
const fills = (svg: string) => new Set([...svg.matchAll(/fill="(#[0-9a-fA-F]{6})"/g)].map((m) => m[1].toUpperCase()));

test('dark logo keeps the exact artwork and drops the navy fill', () => {
  const light = read('taktis-logo.svg');
  const dark = read('taktis-logo-dark.svg');
  assert.deepEqual(geometry(dark), geometry(light));
  assert.ok(fills(light).has('#0C2C49'));
  assert.ok(!fills(dark).has('#0C2C49'));
});

test('mark variants share geometry and the dark mark has no navy', () => {
  const mark = read('taktis-mark.svg');
  const markDark = read('taktis-mark-dark.svg');
  assert.deepEqual(geometry(markDark), geometry(mark));
  assert.ok(!fills(markDark).has('#0C2C49'));
  // The mark is a strict subset of the full logo's navy artwork.
  const fullNavy = geometry(read('taktis-logo.svg'))[0];
  for (const sub of geometry(mark)[0].split(/(?=M)/)) assert.ok(fullNavy.includes(sub));
});
