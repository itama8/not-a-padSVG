import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const reference = new URL('../site/reference/phone-keyboards/', import.meta.url);
const read = path => readFile(new URL(path, reference), 'utf8');
const { keyboards } = JSON.parse(await read('layouts.json'));
const files = keyboards.flatMap(({ id, pages = [] }) => [
  { id, name: id, page: 'letters' },
  ...pages.map(({ page, rows }) => ({ id, name: `${id}-${page}`, page, rows })),
]);
const entities = { '&amp;': '&', '&lt;': '<', '&gt;': '>' };

test('phone keyboard files match their layout data', async () => {
  execFileSync('python3', [fileURLToPath(new URL('../scripts/build-phone-keyboards.py', import.meta.url)), '--check']);
  assert.deepEqual((await readdir(reference)).filter(file => file.endsWith('.svg')).sort(),
    files.map(({ name }) => `${name}.svg`).sort());
});

test('every keyboard has symbol and emoji pages, or says which are missing', () => {
  for (const { id, pages = [], missing } of keyboards) {
    const names = pages.map(({ page }) => page);
    if (!missing) assert.deepEqual(names, ['symbols', 'symbols-2', 'emoji'], id);
  }
});

for (const { name, page, rows } of files) {
  test(`${name}: expected keys, unique ids, and keys inside the board without overlap`, async () => {
    const svg = await read(`${name}.svg`);
    const height = Number(svg.match(/viewBox="0 0 400 ([\d.]+)"/)[1]);
    const keys = [...svg.matchAll(/data-key="(\w+)"[^>]*>\s*<rect class="key-outline" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)]
      .map(([, key, ...box]) => [key, ...box.map(Number)]);
    const names = keys.map(([key]) => key);
    assert.equal(names.length, svg.match(/data-key=/g).length);
    assert.equal(new Set(names).size, names.length);
    if (page === 'letters') {
      assert.equal(names.filter(key => /^Key[A-Z]$/.test(key)).join(''),
        Array.from('QWERTYUIOPASDFGHJKLZXCVBNM', letter => 'Key' + letter).join(''));
    } else {
      // Every page leads back to the letters, and draws each symbol or emoji in the data, in order.
      assert.ok(names.includes('Letters'));
      // Symbols is the key that opens the symbol page, so an emoji category cannot share its name.
      if (page === 'emoji') assert.ok(!names.includes('Symbols'));
      const items = rows.flatMap(row => row.keys);
      const emoji = items.flatMap(item => item.emoji?.split(' ') ?? []);
      const marks = items.flatMap(item => Array.from(item.marks ?? item.digits ?? ''));
      assert.ok(emoji.length || marks.length);
      assert.deepEqual([...svg.matchAll(/class="emoji flat">\s*<rect[^>]*>\s*<text[^>]*>([^<]+)</g)].map(match => match[1]), emoji);
      assert.deepEqual([...svg.matchAll(/<g data-key="\w+">\s*<rect[^>]*>\s*<text[^>]*>([^<]+)</g)]
        .map(match => entities[match[1]] ?? match[1]), marks);
    }
    const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) assert.ok(id.startsWith(`${name}-`), id);
    for (const [, target] of svg.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(target), target);
    keys.forEach(([key, x, y, w, h], index) => {
      assert.ok(x >= 1 && y >= 1 && x + w <= 399 && y + h <= height - 1, `${key} leaves the board`);
      for (const [other, ox, oy, ow, oh] of keys.slice(index + 1)) {
        assert.ok(x + w <= ox || ox + ow <= x || y + h <= oy || oy + oh <= y, `${key} overlaps ${other}`);
      }
    });
  });
}
