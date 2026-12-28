import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createEmojiSearch, parseEmoji, withTone } from '../site/ui/phone-keyboard/emoji.js';
import { createPhoneKeyboardTyping, wordStart } from '../site/ui/phone-keyboard/typing.js';

const selection = { value: 'abc', start: 1, end: 2 };

test('keyboard modes and Shift determine the next key value', () => {
  const typing = createPhoneKeyboardTyping();
  typing.activate('Shift', selection);
  assert.equal(typing.keyValue('KeyQ'), 'Q');
  assert.deepEqual(typing.activate('KeyQ', selection), {
    type: 'replace', text: 'Q', start: 1, end: 2,
  });
  assert.equal(typing.keyValue('KeyQ'), 'q');
  assert.equal(typing.supportsHold('KeyQ', '1'), true);
  assert.equal(typing.activate('KeyQ', selection, { held: true, alternate: '1' }).text, '1');

  typing.activate('Symbols', selection);
  assert.equal(typing.keyValue('KeyQ'), '1');
  assert.equal(typing.supportsHold('KeyO', '9'), false, 'a letter\'s own alternate stays on the letters');
  assert.equal(typing.activate('KeyW', selection, { held: true, alternate: '2' }).text, '²');
  typing.activate('Emoji', selection);
  assert.equal(typing.keyValue('KeyQ'), undefined);
  typing.activate('Symbols', selection);
  assert.equal(typing.mode, 'letters', 'ABC leaves the emoji for the letters');
  assert.equal(createPhoneKeyboardTyping().mode, 'letters');
});

test('rapid Shift taps lock capitals until Shift is tapped again', () => {
  const typing = createPhoneKeyboardTyping();
  const shift = now => typing.activate('Shift', selection, { now });
  shift(0);
  shift(301);
  assert.equal(typing.shift, 'off');

  shift(500);
  shift(650);
  assert.equal(typing.shift, 'locked');
  assert.equal(typing.activate('KeyA', selection).text, 'A');
  assert.equal(typing.activate('KeyB', selection).text, 'B');
  typing.activate('Symbols', selection);
  assert.equal(typing.activate('KeyA', selection).text, '@');
  assert.equal(typing.activate('KeyC', selection).text, 'C');
  shift(900);
  assert.equal(typing.activate('KeyD', selection).text, 'd');
});

test('the symbol pages have the reference key order, and go on to digits or back to letters', () => {
  const typing = createPhoneKeyboardTyping();
  const activate = id => typing.activate(id, selection);
  const row = ids => Array.from(ids, letter => typing.keyValue('Key' + letter)).join('');
  activate('Symbols');
  assert.equal(row('QWERTYUIOP'), '1234567890');
  assert.equal(row('ASDFGHJKL') + typing.keyValue('SymbolExtra'), '@#₹_&-+()/');
  assert.equal(row('ZXCVBNM'), '*"\x27:;!?');
  assert.equal(Array.from('QWERTYUIOP', letter => activate('Key' + letter).text).join(''), '1234567890');
  assert.equal(typing.mode, 'symbols');
  assert.equal(activate('Space').text, ' ');
  assert.equal(activate('Enter').text, '\n');
  activate('Backspace');
  assert.equal(typing.mode, 'symbols');

  activate('Shift');
  assert.equal(row('QWERTYUIOP'), '±×÷=≈≠≤≥√∞');
  assert.equal(row('ASDFGHJKL') + typing.keyValue('SymbolExtra'), '°²³ØΔπµΩθΣ');
  assert.equal(row('ZXCVBNM'), '%′½∠→↑ρ');
  activate('Shift');
  assert.equal(row('QWERTYUIOP'), '~`|•√π÷×§Δ');
  assert.equal(row('ASDFGHJKL') + typing.keyValue('SymbolExtra'), '€¥$¢^°={}\\');
  assert.equal(row('ZXCVBNM'), '%©®™✓[]');
  assert.equal(typing.keyValue('Period'), '>');
  assert.deepEqual(activate('Comma'), { type: 'replace', text: '<', start: 1, end: 2 });
  assert.equal(typing.mode, 'symbols', 'a number follows <');

  activate('Shift');
  activate('Shift');
  activate('Shift');
  assert.equal(activate('SymbolExtra').text, '/');
  assert.equal(typing.mode, 'letters');
  assert.equal(typing.keyValue('SymbolExtra'), undefined);

  // The page after each key of a measurement, so "≤ 1.2 m²" needs no extra trips.
  const after = (page, id, value, held) => {
    const keys = createPhoneKeyboardTyping();
    for (let i = 0; i <= page; i++) keys.activate(i ? 'Shift' : 'Symbols', selection);
    keys.activate(id, { value, start: value.length, end: value.length }, { held });
    return keys.mode;
  };
  assert.equal(after(1, 'KeyU', 'cover '), 'symbols');
  assert.equal(after(0, 'Period', '1'), 'symbols');
  assert.equal(after(0, 'Period', 'end'), 'letters');
  assert.equal(after(0, 'Space', '1.2'), 'symbols');
  assert.equal(after(0, 'Space', 'costs 5.'), 'letters');
  assert.equal(after(1, 'KeyS', '1.2 ', true), 'letters');
});

test('emoji search finds what a word means, and the list keeps its shape', async () => {
  const groups = parseEmoji(await readFile(new URL('../site/ui/phone-keyboard/emoji.txt', import.meta.url), 'utf8'));
  const search = createEmojiSearch(groups), first = query => search(query)[0]?.char;
  assert.equal(groups.length, 9);
  for (const [query, char] of [['thumbs', '👍'], ['heart', '❤️'], ['Party pop', '🎉'], ['check', '✅'], ['flags india', '🇮🇳'], ['construction', '🚧']])
    assert.equal(first(query), char, query);
  assert.deepEqual(search('zzq'), []);
  assert.deepEqual(search(' '), []);
  const all = groups.flatMap(group => group.emoji);
  assert.ok(all.some(({ char }) => char === '#️⃣'), 'the # key is not a comment');
  const one = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  for (const { char, tones } of all) for (const shown of tones ? [char, withTone(char, '🏽')] : [char])
    assert.equal([...one.segment(shown)].length, 1, shown);
});

test('Backspace deletes a selection or a whole grapheme, and Enter adds a line', () => {
  const typing = createPhoneKeyboardTyping();
  assert.deepEqual(typing.activate('Backspace', selection), {
    type: 'replace', text: '', start: 1, end: 2,
  });
  const value = 'x👨‍👩‍👧‍👦';
  assert.deepEqual(typing.activate('Backspace', { value, start: value.length, end: value.length }), {
    type: 'replace', text: '', start: 1, end: value.length,
  });
  assert.equal(typing.supportsHold('Backspace'), true);
  assert.equal(typing.supportsHold('Enter'), false);
  assert.deepEqual(typing.activate('Enter', selection), {
    type: 'replace', text: '\n', start: 1, end: 2,
  });
});

test('held Backspace steps back over words, marks, spaces and line breaks', () => {
  const steps = value => {
    const seen = [];
    for (let at = value.length; at > 0; at = wordStart(value, at)) seen.push(value.slice(0, at));
    return seen;
  };
  assert.deepEqual(steps('Keep 1.2 m, don\'t...'), [
    'Keep 1.2 m, don\'t...', 'Keep 1.2 m, don\'t', 'Keep 1.2 m, ', 'Keep 1.2 m', 'Keep 1.2 ', 'Keep ',
  ]);
  assert.deepEqual(steps('one\n  two'), ['one\n  two', 'one\n  ', 'one\n', 'one']);
  assert.equal(wordStart('', 0), 0);
  assert.equal(wordStart('\nx', 0), 0);
  assert.equal(wordStart('a 👨‍👩‍👧‍👦', 'a 👨‍👩‍👧‍👦'.length), 2);
});

test('the exported keyboard is a self-contained module with the public entry points', async () => {
  const script = fileURLToPath(new URL('../scripts/export-phone-keyboard.py', import.meta.url));
  const source = execFileSync('python3', [script]);
  assert.match(source.toString(), /const embeddedArtwork = "[^"]*<svg/);
  assert.match(source.toString(), /const embeddedEmoji = "# /);
  const keyboard = await import(`data:text/javascript;base64,${source.toString('base64')}`);
  assert.deepEqual(Object.keys(keyboard).sort(), [
    'mountPhoneKeyboard', 'phoneKeyboardMotion', 'phoneKeyboardVersion', 'suggestionHeight',
  ]);
  assert.equal(typeof keyboard.mountPhoneKeyboard, 'function');
});
