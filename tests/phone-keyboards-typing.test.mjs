import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import test, { after, before } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

// Runs the typing component on every phone layout, with real touches in Chromium.
// PHONE_KEYBOARDS_PAGE=/path/to/phone-keyboards-test.html runs it on the single-file build instead.
const chromium = process.env.CHROMIUM || 'chromium';
const skip = spawnSync(chromium, ['--version']).status !== 0 && 'Chromium is unavailable';
const site = new URL('../site/', import.meta.url);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.css': 'text/css', '.json': 'application/json', '.txt': 'text/plain' };
const { keyboards } = JSON.parse(await readFile(new URL('reference/phone-keyboards/layouts.json', site), 'utf8'));

async function until(probe, what = 'the page') {
  for (let tries = 0; tries < 200; tries++) {
    const value = await probe();
    if (value) return value;
    await delay(25);
  }
  assert.fail(`Timed out waiting for ${what}`);
}

let server, profile, browser, port, tab, socket, send;
before(async () => {
  if (skip) return;
  server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    try {
      const file = await readFile(new URL('.' + path, site));
      response.writeHead(200, { 'Content-Type': `${types[extname(path)] ?? 'application/octet-stream'}; charset=utf-8` }).end(file);
    } catch { response.writeHead(404).end(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  profile = await mkdtemp(join(tmpdir(), 'phone-keyboards-'));
  browser = spawn(chromium, ['--headless', '--no-first-run', '--disable-background-networking',
    '--disable-features=SyntheticPointerActions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });
  port = await until(async () => (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0], 'Chromium');
});
after(async () => {
  socket?.close();
  if (browser?.pid && browser.exitCode === null) { const exited = once(browser, 'exit'); browser.kill(); await exited; }
  server?.close();
  if (profile) await rm(profile, { recursive: true, force: true, maxRetries: 5 });
});

// Each test gets its own tab. Emulated touches can leave Chromium holding a finger, and in the
// same tab that swallows the next page's taps before they reach it.
async function newTab() {
  const old = tab;
  tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  if (old) { socket.close(); await fetch(`http://127.0.0.1:${port}/json/close/${old.id}`); }
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  const pending = new Map();
  let next = 0;
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data), waiting = pending.get(id);
    pending.delete(id);
    if (error) waiting?.reject(new Error(error.message)); else waiting?.resolve(result);
  };
  send = (method, params) => new Promise((resolve, reject) => {
    pending.set(++next, { resolve, reject });
    socket.send(JSON.stringify({ id: next, method, params }));
  });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 1000, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
}

const evaluate = async expression => {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  assert.equal(exceptionDetails, undefined, result.description);
  return result.value;
};
const touch = (type, ...touchPoints) => send('Input.dispatchTouchEvent', { type, touchPoints });
const down = p => touch('touchStart', p), up = p => touch('touchEnd', p), move = p => touch('touchMove', p);
const tap = async p => { await down(p); await up(p); };
const value = () => evaluate('field.value');
const clear = (text = '') => evaluate(`field.value = ${JSON.stringify(text)}; field.setSelectionRange(field.value.length, field.value.length)`);
const point = async (key, id = 1) => {
  const { x, y, width, height } = await evaluate(`key(${JSON.stringify(key)}).getBoundingClientRect().toJSON()`);
  return { x: x + width / 2, y: y + height / 2, id };
};
const press = async key => tap(await point(key));
const pageKeys = () => evaluate(`[...page().querySelectorAll('.hit')].map(b => {
  const cap = page().querySelector('g[data-key="' + b.dataset.key + '"]');
  return { id: b.dataset.key, label: b.getAttribute('aria-label'), inert: b.getAttribute('aria-disabled') === 'true',
    text: (cap.classList.contains('emoji') ? cap.textContent : cap.querySelector('.key-legend')?.textContent ?? '').trim(), alt: cap.querySelector('.alternate')?.textContent };
})`);
async function open(id, suggest) {
  const page = process.env.PHONE_KEYBOARDS_PAGE;
  const base = page ? `file://${page}` : `http://127.0.0.1:${server.address().port}/lab/phone-keyboards-typing.html`;
  await newTab();
  await send('Page.navigate', { url: `${base}?keyboard=${id}&suggest=${suggest}` });
  await until(() => evaluate("location.href !== 'about:blank' && document.querySelector('#launcher')?.disabled === false"), id);
  await evaluate(`
    window.keyboard = document.querySelector('#phone-keyboard').shadowRoot;
    window.page = () => keyboard.querySelector('.page:not([hidden])');
    window.key = id => page().querySelector('button[data-key="' + id + '"]');
    window.field = keyboard.querySelector('textarea');
    keyboard.querySelector('.panel').scrollIntoView({ block: 'end' });`);
  await until(() => evaluate("getComputedStyle(keyboard.querySelector('.surface')).opacity === '1'"), 'the keyboard to open');
}

for (const { id, name, pages = [] } of keyboards) {
  const has = page => page === 'letters' || pages.some(entry => entry.page === page);

  test(`${name}: every key on every page types what it shows, changes page, or is marked unusable`, { skip }, async () => {
    await open(id, 0);
    const routes = { letters: [], symbols: ['Symbols'], 'symbols-2': ['Symbols', 'MoreSymbols'], emoji: ['Emoji'] };
    const targets = { Letters: 'letters', Symbols: 'symbols', MoreSymbols: 'symbols-2', Emoji: 'emoji' };
    const outlines = () => evaluate("page().querySelector('svg').dataset.page ?? 'letters'");
    for (const page of Object.keys(routes).filter(has)) {
      const reach = async () => {
        if (await outlines() === page) return;
        if (await outlines() !== 'letters') await press('Letters');
        for (const step of routes[page]) await press(step);
        assert.equal(await outlines(), page);
      };
      await reach();
      for (const { id: key, label, inert, text } of await pageKeys()) {
        await reach();
        await clear('ab');
        await press(key);
        const typed = await value(), at = `${page} ${key}`;
        assert.ok(label, `${at} has a name`);
        if (inert) assert.equal(typed, 'ab', `${at} is unusable`);
        else if (key in targets) assert.equal(await outlines(), targets[key], at);
        else if (key === 'Shift') { assert.equal(typed, 'ab'); await delay(320); await press('Shift'); }
        else if (key === 'Backspace') assert.equal(typed, 'a', at);
        else if (key === 'Enter') assert.equal(typed, 'ab\n', at);
        else if (key === 'Space') assert.equal(typed, 'ab ', at);
        else if (key === 'Tab') assert.equal(typed, 'ab\t', at);
        else assert.equal(typed, 'ab' + (/^Key[A-Z]$/.test(key) ? text.toLowerCase() : text), at);
      }
      if (await outlines() !== 'letters') await press('Letters');
    }
  });

  test(`${name}: overlapping thumbs, loose taps, holds, Shift and page chords`, { skip }, async () => {
    await open(id, 0);
    const a = await point('KeyA', 1), s = await point('KeyS', 2);
    for (const [first, second] of [[a, s], [s, a]]) {
      await clear();
      for (let i = 0; i < 4; i++) { await down(a); await down(s); await up(first); await up(second); }
      assert.equal(await value(), 'asasasas', 'thumbs type in the order they land');
    }
    await clear();
    await down(a); await move({ ...a, x: a.x + 30 }); await up({ ...a, x: a.x + 30 });
    assert.equal(await value(), 'a', 'a quick drift keeps the key');
    await down(a); await delay(200); await move({ ...a, x: s.x }); await up({ ...a, x: s.x });
    assert.equal(await value(), 'as', 'a slow slide picks the key under the finger');
    await clear();
    const [low, high, left] = await evaluate("[key('KeyA').getBoundingClientRect().bottom, key('KeyZ').getBoundingClientRect().top, key('KeyA').getBoundingClientRect().left]");
    await tap({ ...a, y: low + .5 });
    await tap({ ...await point('KeyZ'), y: high - .5 });
    await tap({ ...a, x: left - 6 });
    assert.equal(await value(), 'aza', 'gaps belong to the nearest key');

    // A held letter types its corner mark where the phone draws one, and itself where it does not.
    const { alt } = (await pageKeys()).find(key => key.id === 'KeyA');
    await clear();
    await down(a); await delay(520); await up(a);
    assert.equal(await value(), alt && [...alt].length === 1 ? alt : 'a');

    await clear('one two three four');
    const back = await point('Backspace');
    await down(back);
    await until(async () => await value() === 'one two ', 'word deletes');
    await up(back);
    const kept = await value();
    await delay(300);
    assert.equal(await value(), kept, 'deleting stops on release');

    await clear('flow rate');
    const space = await point('Space');
    await down(space); await delay(200);
    for (const x of [14, 23.2, 32.4, 41.6]) { await move({ ...space, x: space.x - x }); await delay(45); }
    assert.equal(await evaluate("page().querySelector('g[data-key=Space] .key-legend').textContent"), '‹   ›');
    await touch('touchEnd');
    assert.deepEqual(await evaluate('[field.value, field.selectionStart]'), ['flow rate', 6]);

    if (await evaluate("Boolean(key('Shift'))")) {
      await clear();
      await press('Shift');
      assert.equal(await evaluate("page().querySelector('g[data-key=KeyA] .key-legend').textContent"), 'A');
      await down(a); await down(s); await up(a); await up(s);
      assert.equal(await value(), 'As', 'Shift covers one letter');
      const shift = await point('Shift');
      await tap(shift); await tap(shift);
      assert.equal(await evaluate("key('Shift').getAttribute('aria-label')"), 'Shift, Caps Lock on');
      assert.notEqual(await evaluate("getComputedStyle(page().querySelector('.caps-mark')).display"), 'none');
      await tap(a); await tap(s);
      assert.equal(await value(), 'AsAS');
      await tap(shift);
      await down({ ...shift, id: 3 }); await tap(a); await up({ ...shift, id: 3 });
      assert.equal(await value(), 'AsASA', 'a held Shift applies to the next key');
    }
    if (has('symbols')) {
      await clear();
      const symbols = await point('Symbols', 3);
      await tap(symbols);
      const one = await point('Digit1', 1);
      await press('Letters');
      // The page opens as the second finger lands, so that finger types from it.
      await down(symbols);
      await tap(one); await up(symbols);
      assert.equal(await value(), '1', 'a held page key applies to the next key');
      const [first, second] = (await pageKeys()).filter(key => !key.inert && /Ampersand|QuestionMark/.test(key.id));
      const [p, q] = [await point(first.id, 1), await point(second.id, 2)];
      await down(p); await down(q); await up(p); await up(q);
      assert.equal(await value(), '1' + first.text + second.text, 'the second mark survives the page closing');
      assert.ok(await evaluate("Boolean(key('KeyA'))"), 'a symbol returns to letters');
    }

    // Assistive clicks, and a mouse.
    await clear();
    await evaluate("key('KeyS').click()");
    await send('Emulation.setTouchEmulationEnabled', { enabled: false });
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: a.x, y: a.y, button: 'left', clickCount: 1 });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    assert.equal(await value(), 'sa');
  });

  test(`${name}: swiped words and suggestions`, { skip }, async () => {
    await open(id, 1);
    const swipe = async word => {
      const stops = [];
      for (const letter of word) stops.push(await point(`Key${letter.toUpperCase()}`));
      await down(stops[0]);
      for (let i = 1; i < stops.length; i++) for (const t of [.25, .5, .75, 1]) {
        await delay(12);
        await move({ id: 1, x: stops[i - 1].x + (stops[i].x - stops[i - 1].x) * t, y: stops[i - 1].y + (stops[i].y - stops[i - 1].y) * t });
      }
      await up(stops.at(-1));
    };
    const offered = () => evaluate("[...keyboard.querySelectorAll('.words button')].filter(b => b.checkVisibility()).map(b => b.textContent)");
    assert.deepEqual(await offered(), [], 'the phone’s own strip shows until there are words');
    await swipe('hello');
    await until(async () => await value() === 'Hello', 'the first swipe');
    assert.equal((await offered()).length, 3);
    // The words must fit above the first row of keys, so neither covers the other.
    assert.ok(await evaluate("keyboard.querySelector('.words').getBoundingClientRect().bottom <= page().querySelector('g[data-key=KeyQ] rect').getBoundingClientRect().top + 1"));
    await swipe('people');
    assert.equal(await value(), 'Hello people');
    await press('Backspace');
    assert.equal(await value(), 'Hello', 'Backspace takes back a swiped word');
    await clear('');
    for (const letter of 'HWLLO') await press(`Key${letter}`);
    const words = await offered();
    assert.ok(words.includes('hello'), `offers hello for hwllo: ${words}`);
    const { x, y, width, height } = await evaluate("[...keyboard.querySelectorAll('.words button')].find(b => b.textContent === 'hello').getBoundingClientRect().toJSON()");
    await tap({ x: x + width / 2, y: y + height / 2, id: 1 });
    await until(async () => await value() === 'hello', 'the picked word');
  });
}

test('switching keyboards keeps the draft and types on each one', { skip }, async () => {
  await open(keyboards[0].id, 1);
  await evaluate("window.problems = []; addEventListener('error', e => problems.push(e.message)); addEventListener('unhandledrejection', e => problems.push(String(e.reason)))");
  await press('KeyA');
  let draft = 'a';
  // Twice round, and once more with several changes made faster than a keyboard loads.
  for (const ids of [...keyboards, ...keyboards].map(({ id }) => [id]).concat([['gboard', 'samsung', 'ios', 'sogou', 'swiftkey']])) {
    await evaluate(`(async () => {
      const choice = document.querySelector('#keyboard');
      for (const id of ${JSON.stringify(ids)}) { choice.value = id; choice.dispatchEvent(new Event('change')); await new Promise(done => setTimeout(done)); }
    })()`);
    const { id, name } = keyboards.find(keyboard => keyboard.id === ids.at(-1));
    await until(() => evaluate(`!document.querySelector('#launcher').disabled && document.querySelector('#status').textContent.startsWith(${JSON.stringify(name)})`),
      `${id}; the page says: ${await evaluate("document.querySelector('#status').textContent")}`);
    await evaluate("window.keyboard = document.querySelector('#phone-keyboard').shadowRoot; window.field = keyboard.querySelector('textarea')");
    await until(() => evaluate("getComputedStyle(keyboard.querySelector('.surface')).opacity === '1'"), `${id} to open`);
    assert.equal(await evaluate("page().querySelector('svg').dataset.keyboard"), id);
    assert.equal(await evaluate("keyboard.querySelectorAll('.panel').length + document.querySelectorAll('#launcher svg').length"), 2, 'one keyboard is mounted');
    assert.equal(await value(), draft, 'the draft moves across');
    await evaluate('field.setSelectionRange(field.value.length, field.value.length)');
    await press('KeyS');
    draft += 's';
    assert.equal(await value(), draft, id);
  }
  assert.deepEqual(await evaluate('problems'), []);
});
