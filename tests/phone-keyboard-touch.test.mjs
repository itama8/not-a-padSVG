import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

// Run with node --test tests/phone-keyboard-touch.test.mjs and Chromium on PATH.
const chromium = process.env.CHROMIUM || 'chromium';
const chromiumAvailable = spawnSync(chromium, ['--version']).status === 0;
const site = new URL('../site/', import.meta.url);
const contentTypes = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.css': 'text/css', '.txt': 'text/plain' };

async function until(probe) {
  for (let tries = 0; tries < 100; tries++) {
    const value = await probe();
    if (value) return value;
    await delay(25);
  }
  assert.fail('Chromium or the keyboard lab did not become ready');
}

test('phone keyboard touch input, launcher toggle, and responsive showcase placement', {
  skip: !chromiumAvailable && 'Chromium is unavailable',
}, async () => {
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    const type = contentTypes[extname(path)];
    try {
      if (type) {
        const file = await readFile(new URL('.' + path, site));
        response.writeHead(200, { 'Content-Type': type }).end(file);
        return;
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    response.writeHead(404).end();
  });
  const profile = await mkdtemp(join(tmpdir(), 'not-padgtp-touch-'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  // The legacy CDP touch path supports lifting a single contact by ID.
  const browser = spawn(chromium, [
    '--headless', '--no-first-run', '--disable-background-networking',
    '--disable-features=SyntheticPointerActions', '--remote-debugging-port=0',
    '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: 'ignore' });
  let browserError;
  browser.on('error', error => { browserError = error; });
  let socket;
  try {
    const port = await until(async () => {
      if (browserError) throw browserError;
      assert.equal(browser.exitCode, null, 'Chromium exited before opening DevTools');
      return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0];
    });
    const tabs = await fetch('http://127.0.0.1:' + port + '/json/list').then(response => response.json());
    socket = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    });

    const pending = new Map();
    let nextId = 0;
    socket.onmessage = ({ data }) => {
      const { id, result, error } = JSON.parse(data);
      if (!pending.has(id)) return;
      const { resolve, reject } = pending.get(id);
      pending.delete(id);
      if (error) reject(new Error(error.message));
      else resolve(result);
    };
    socket.onclose = () => {
      for (const { reject } of pending.values()) reject(new Error('Chromium DevTools disconnected'));
      pending.clear();
    };
    const send = (method, params) => new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression, returnByValue: true, awaitPromise: true,
      });
      assert.equal(exceptionDetails, undefined, result.description);
      return result.value;
    };
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/lab/keyboard-motion.html' });
    await until(() => evaluate("document.querySelector('#launcher')?.disabled === false"));
    await evaluate([
      "document.querySelector('#launcher').click()",
      "window.keyboard = document.querySelector('#phone-keyboard').shadowRoot",
      "window.key = id => keyboard.querySelector('button[data-key=\"' + id + '\"]')",
      "window.field = keyboard.querySelector('textarea')",
      "window.releases = []",
      "keyboard.addEventListener('pointerup', event => releases.push([event.isTrusted, event.pointerType]))",
    ].join('\n'));

    const point = async (key, id) => {
      const { x, y, width, height } = await evaluate("window.key('" + key + "').getBoundingClientRect().toJSON()");
      return { x: x + width / 2, y: y + height / 2, id };
    };
    const touch = (type, ...touchPoints) => send('Input.dispatchTouchEvent', { type, touchPoints });
    const down = p => touch('touchStart', p);
    const up = p => touch('touchEnd', p);
    const move = p => touch('touchMove', p);
    const tap = async p => { await down(p); await up(p); };
    const value = () => evaluate('field.value');
    const clear = () => evaluate("field.value = ''");
    const pressed = () => evaluate("[...keyboard.querySelectorAll('[data-down]')].map(cap => cap.dataset.key)");
    const a = await point('KeyA', 1);
    const s = await point('KeyS', 2);

    for (let i = 0; i < 6; i++) {
      await tap(a);
      await tap(s);
    }
    assert.equal(await value(), 'as'.repeat(6));

    // Overlapping thumbs type in the order they landed, whichever lifts first.
    for (const [first, second] of [[a, s], [s, a]]) {
      await clear();
      await evaluate('releases.length = 0');
      for (let i = 0; i < 6; i++) {
        await down(a);
        await delay(25);
        await down(s);
        assert.deepEqual(await pressed(), ['KeyA', 'KeyS']);
        assert.equal(await evaluate("keyboard.querySelector('.key-preview').textContent"), 's');
        await up(first);
        await up(second);
        assert.deepEqual(await pressed(), []);
      }
      assert.equal(await value(), 'as'.repeat(6));
      assert.deepEqual(await evaluate('releases'), Array.from({ length: 12 }, () => [true, 'touch']));
    }

    await clear();
    const otherA = { ...a, x: a.x + 4, id: 2 };
    await down(a);
    await down(otherA);
    await up(a);
    assert.deepEqual(await pressed(), ['KeyA']);
    await up(otherA);
    assert.equal(await value(), 'aa');

    await clear();
    await down(a);
    await touch('touchCancel');
    assert.deepEqual(await pressed(), []);
    assert.equal(await value(), '');

    // A quick drift keeps the key. A slow slide chooses the key under the finger.
    const glyph = () => evaluate("keyboard.querySelector('.key-preview').textContent");
    await down(a);
    await move({ ...a, x: a.x + 30 });
    await up({ ...a, x: a.x + 30 });
    assert.equal(await value(), 'a');
    await clear();
    await down(a);
    await delay(200);
    await move({ ...a, x: s.x });
    assert.equal(await glyph(), 's');
    assert.deepEqual(await pressed(), ['KeyS']);
    await up({ ...a, x: s.x });
    assert.equal(await value(), 's');
    // Leaving the keyboard is how to take a press back.
    await down(a);
    await delay(200);
    await move({ ...a, y: a.y - 200 });
    assert.deepEqual(await pressed(), []);
    await up({ ...a, y: a.y - 200 });
    assert.equal(await value(), 's');
    // Every point on the board belongs to a key: between rows, and beside the middle row.
    const row = await evaluate("[key('KeyA').getBoundingClientRect().bottom, key('KeyZ').getBoundingClientRect().top]");
    assert.ok(row[1] - row[0] > 3);
    await clear();
    await tap({ ...a, y: row[0] + 1 });
    await tap({ ...(await point('KeyZ', 1)), y: row[1] - 1 });
    await tap({ ...a, x: await evaluate("key('KeyA').getBoundingClientRect().left - 8") });
    assert.equal(await value(), 'aza');
    // Shift covers one letter even when the next lands early, and ?123 works as a chord.
    await clear();
    const rolled = async (one, two) => {
      const [p, q] = [await point(one, 1), await point(two, 2)];
      await down(p); await down(q); await up(p); await up(q);
    };
    await tap(await point('Shift', 1));
    await rolled('KeyT', 'KeyH');
    await rolled('Symbols', 'KeyQ');
    await rolled('Symbols', 'KeyE');
    assert.equal(await value(), 'Th1e');
    // Sliding along Space moves the caret by characters and types nothing.
    const space1 = await point('Space', 1);
    const caret = () => evaluate('field.selectionStart');
    const slide = async (steps, wait = 45) => {
      const by = Math.sign(steps) * 9;
      await down(space1);
      await delay(200);
      await move({ ...space1, x: space1.x + by * 1.5 });
      for (let i = 1; i <= Math.abs(steps); i++) {
        await delay(wait);
        await move({ ...space1, x: space1.x + by * (1.5 + i) + Math.sign(by) * .2 });
      }
    };
    await evaluate("field.value = 'flow 👩‍🔧 rate'; field.setSelectionRange(field.value.length, field.value.length)");
    await slide(-5);
    assert.equal(await evaluate("keyboard.querySelector('.board').hasAttribute('data-caret')"), true);
    assert.equal(await caret(), 'flow 👩‍🔧'.length);
    await touch('touchEnd');
    assert.equal(await evaluate("keyboard.querySelector('.board').hasAttribute('data-caret')"), false);
    await slide(-1);
    await touch('touchEnd');
    assert.equal(await caret(), 'flow '.length, 'an emoji is one step');
    await slide(1);
    await touch('touchEnd');
    assert.equal(await caret(), 'flow 👩‍🔧'.length);
    assert.equal(await value(), 'flow 👩‍🔧 rate');
    await evaluate('field.setSelectionRange(0, 4)');
    await slide(1);
    await touch('touchEnd');
    assert.deepEqual(await evaluate('[field.selectionStart, field.selectionEnd]'), [4, 4]);
    // A smeared quick tap is still a space, and so is a held one.
    await clear();
    await down(space1);
    await move({ ...space1, x: space1.x + 18 });
    await up({ ...space1, x: space1.x + 18 });
    await down(space1);
    await delay(200);
    await up(space1);
    assert.equal(await value(), '  ');
    // A long draft follows the caret, both while typing and while sliding.
    await evaluate("field.value = Array.from({ length: 30 }, (_, i) => 'line ' + i).join('\\n'); field.setSelectionRange(field.value.length, field.value.length); field.scrollTop = 0");
    await tap(a);
    assert.ok(await evaluate('field.scrollTop + field.clientHeight >= field.scrollHeight - 1'));
    await evaluate('field.setSelectionRange(3, 3)');
    await slide(-2);
    await touch('touchEnd');
    assert.equal(await evaluate('field.scrollTop'), 0);

    await clear();
    await tap(s);

    const edge = await evaluate("key('KeyA').getBoundingClientRect().right + 4");
    await down(a);
    await move({ ...a, x: edge });
    await up({ ...a, x: edge });
    assert.equal(await value(), 'sa');
    await evaluate([
      "key('KeyA').dispatchEvent(new PointerEvent('click', { pointerType: 'touch', detail: 1 }))",
      "key('KeyA').dispatchEvent(new MouseEvent('click', { detail: 1 }))",
    ].join('\n'));
    assert.equal(await value(), 'sa');

    await evaluate("field.setSelectionRange(0, 1)");
    await tap(a);
    assert.equal(await value(), 'aa');
    assert.deepEqual(await evaluate('[field.selectionStart, field.selectionEnd]'), [1, 1]);
    await evaluate("key('KeyS').focus()");
    const space = { key: ' ', code: 'Space', windowsVirtualKeyCode: 32 };
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...space });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...space });
    assert.equal(await value(), 'asa');
    await evaluate("key('KeyS').click()");
    assert.equal(await value(), 'assa');

    await send('Emulation.setTouchEmulationEnabled', { enabled: false });
    const mouse = { x: a.x, y: a.y, button: 'left', clickCount: 1 };
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...mouse });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...mouse });
    assert.equal(await value(), 'assaa');

    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    const e = await point('KeyE', 1);
    await down(e);
    await until(async () => (await value()) === 'assa3a');
    await move({ ...e, y: e.y - 55 });
    await up(e);
    assert.equal(await value(), 'assa3a');

    const backspace = await point('Backspace', 1);
    const draft = 'abcdefghijklmnop';
    await evaluate("field.value = '" + draft + "'");
    await tap(backspace);
    assert.equal(await value(), draft.slice(0, -1));

    // Held, it takes whole words and leaves the space before each.
    await evaluate("field.value = 'one two three four five six'");
    await down(backspace);
    await until(async () => (await value()).length < 27);
    assert.equal(await value(), 'one two three four five ');
    await until(async () => (await value()) === 'one two three ');
    await up(backspace);
    const released = await value();
    await delay(300);
    assert.equal(await value(), released);

    await down(backspace);
    await until(async () => (await value()).length < released.length);
    await touch('touchCancel');
    const cancelled = await value();
    await delay(300);
    assert.equal(await value(), cancelled);

    await evaluate("field.value = 'first'");
    await tap(await point('Enter', 1));
    await tap(a);
    assert.equal(await value(), 'first\na');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const actionPoint = async selector => {
      const { x, y, width, height } = await evaluate(
        "keyboard.querySelector('" + selector + "').getBoundingClientRect().toJSON()");
      return { x: x + width / 2, y: y + height / 2, id: 1 };
    };
    const open = () => evaluate("keyboard.querySelector('.panel').hasAttribute('data-open')");
    const launch = () => evaluate("document.querySelector('#launcher').click()");
    await launch();
    assert.equal(await open(), false);
    assert.equal(await value(), 'first\na');
    await launch();
    assert.equal(await open(), true);
    await tap(await actionPoint('.close'));
    assert.equal(await open(), false);
    assert.equal(await value(), 'first\na');
    assert.equal(await evaluate("document.activeElement.id"), 'launcher');
    await launch();
    await tap(await actionPoint('.send'));
    await until(async () => !await open());
    assert.equal(await value(), '');
    await send('Browser.grantPermissions', { origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
    assert.equal(await evaluate('navigator.clipboard.readText()'), 'first\na');

    await launch();
    const shift = await point('Shift', 1);
    const symbols = await point('Symbols', 1);
    await tap(shift);
    await tap(shift);
    assert.equal(await evaluate("key('Shift').getAttribute('aria-label')"), 'Shift, Caps Lock on');
    await tap(a);
    await tap(s);
    assert.equal(await value(), 'AS');

    await tap(symbols);
    assert.equal(await evaluate("key('Shift').getAttribute('aria-label')"), 'Engineering symbols');
    assert.equal(await evaluate("key('Shift').hasAttribute('aria-pressed')"), false);
    const one = await point('KeyQ', 1);
    await down(one);
    assert.equal(await evaluate("keyboard.querySelector('.key-preview').textContent"), '1');
    await up(one);
    await tap(await point('KeyP', 1));
    assert.equal(await value(), 'AS10');
    assert.equal(await evaluate("key('KeyQ').getAttribute('aria-label')"), '1, hold for ½');
    await until(() => evaluate("keyboard.querySelector('.key-preview').hidden"));
    const symbolA = await point('KeyA', 1);
    assert.ok(symbolA.x < a.x);
    assert.equal(await evaluate("key('SymbolExtra').hidden"), false);
    assert.ok(await evaluate(`
      [...keyboard.querySelectorAll('[data-symbol-offset] [data-key], g[data-key="SymbolExtra"]')].every(cap => {
        const outline = cap.querySelector('rect').getBoundingClientRect();
        const hit = key(cap.dataset.key).getBoundingClientRect();
        return Math.abs(outline.x + outline.width / 2 - hit.x - hit.width / 2) < 1;
      })
    `));
    await down(symbolA);
    const slash = await point('SymbolExtra', 2);
    await down(slash);
    await up(slash);
    await up(symbolA);
    assert.equal(await value(), 'AS10@/');
    assert.equal(await evaluate("key('SymbolExtra').hidden"), true);
    assert.equal(await evaluate("key('Shift').getAttribute('aria-label')"), 'Shift, Caps Lock on');

    await tap(symbols);
    await tap(shift);
    await tap(shift);
    assert.equal(await evaluate("key('Shift').getAttribute('aria-label')"), 'Numbers and symbols');
    assert.equal(await evaluate("key('KeyR').getAttribute('aria-label')"), '•');
    await tap(await point('KeyR', 1));
    await tap(a);
    await tap(shift);
    await tap(s);
    assert.equal(await value(), 'AS10@/•As');

    // The emoji grid scrolls without typing, and search never types into the draft.
    await clear();
    await tap(await point('Emoji', 1));
    const cell = '.emoji-grid .emoji-cell:nth-child(12)';
    await until(() => evaluate(`Boolean(keyboard.querySelector('${cell}'))`));
    const emoji = await actionPoint(cell);
    await down(emoji);
    for (let i = 1; i <= 8; i++) { await delay(16); await move({ ...emoji, y: emoji.y - i * 12 }); }
    await up({ ...emoji, y: emoji.y - 96 });
    await until(() => evaluate("keyboard.querySelector('.emoji-grid').scrollTop > 20"));
    await delay(400);
    assert.equal(await value(), '');
    await tap(await actionPoint('.emoji-tabs button'));
    await delay(150);
    const [left, right] = [await actionPoint('.emoji-grid .emoji-cell'), { ...(await actionPoint('.emoji-grid .emoji-cell:nth-child(3)')), id: 2 }];
    await down(left); await down(right); await up(left); await up(right);
    assert.equal(await value(), '😀😄');
    await tap(await point('Backspace', 1));
    assert.equal(await value(), '😀');
    await tap(await point('Search', 1));
    for (const id of ['KeyF', 'KeyI', 'KeyR', 'KeyE']) await tap(await point(id, 1));
    assert.equal(await evaluate("keyboard.querySelector('.find input').value"), 'fire');
    assert.equal(await value(), '😀');
    await tap(await actionPoint('.find-results .emoji-cell'));
    await tap(s);
    assert.equal(await value(), '😀🔥s');
    assert.equal(await evaluate("keyboard.querySelector('.find').hidden"), true);

    // The same component is hosted by X-Ray. Exercise actual launcher clicks and
    // obstacle placement across roomy, narrow, and short viewports.
    await send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: 'Math.random = () => .42' });
    for (const [width, height] of [[2000, 1091], [1440, 1200], [390, 844], [844, 390], [320, 568], [768, 1024]]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await send('Page.navigate', { url: origin + '/index.html' });
      await until(() => evaluate(`document.querySelector('[data-experiment="phone-keyboard"]')?.getAttribute('aria-expanded') === 'false'`));
      await evaluate("document.querySelector('#mark').click()");
      const before = await evaluate("document.querySelector('.art').getBoundingClientRect().toJSON()");
      const clickLauncher = async () => {
        const r = await evaluate(`document.querySelector('[data-experiment="phone-keyboard"]').getBoundingClientRect().toJSON()`);
        const point = { x: r.x + r.width / 2, y: r.y + r.height / 2, button: 'left', clickCount: 1 };
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point });
      };
      await clickLauncher();
      assert.equal(await evaluate("document.querySelector('#app').hasAttribute('data-composing')"), true, `${width}×${height} opens`);
      const placement = await evaluate(`(() => {
        const panel = document.querySelector('#phone-keyboard').shadowRoot.querySelector('.panel').getBoundingClientRect();
        const controls = [...document.querySelectorAll('#xray .tile, #xray .ai, #xray .station')]
          .filter(el => !el.classList.contains('stowed'));
        const intersects = r => r.left < panel.right && r.right > panel.left && r.top < panel.bottom && r.bottom > panel.top;
        return {
          overlaps: controls.filter(el => intersects(el.getBoundingClientRect())).map(el => el.getAttribute('aria-label') || el.id),
          beside: controls.some(el => el.getBoundingClientRect().bottom > panel.top),
          inkClear: (() => {
            const matrix = document.querySelector('.art').getScreenCTM();
            const a = new DOMPoint(138, 98).matrixTransform(matrix);
            const b = new DOMPoint(462, 420).matrixTransform(matrix);
            return !intersects({ left: a.x, top: a.y, right: b.x, bottom: b.y });
          })(),
          art: document.querySelector('.art').getBoundingClientRect().toJSON(),
          panel: panel.toJSON(),
        };
      })()`);
      assert.equal(placement.inkClear, true, `${width}×${height} keeps wordmark ink clear`);
      assert.deepEqual(placement.overlaps, [], `${width}×${height} leaves the keyboard clear`);
      if (width >= 1400) assert.equal(placement.beside, true, 'roomy screens use the space beside the keyboard');
      if (width === 1440) assert.deepEqual(placement.art, before, 'wordmark stays put when already clear');
      if (width === 1440) {
        for (const [nextWidth, nextHeight] of [[390, 844], [844, 390], [1440, 1200]]) {
          await send('Emulation.setDeviceMetricsOverride', {
            width: nextWidth, height: nextHeight, deviceScaleFactor: 1, mobile: false,
          });
          await delay(80); // ResizeObserver and the host's animation frame both finish.
          assert.equal(await evaluate(`(() => {
            const panel = document.querySelector('#phone-keyboard').shadowRoot.querySelector('.panel').getBoundingClientRect();
            const svg = document.querySelector('.art');
            const matrix = svg.getScreenCTM();
            const a = new DOMPoint(138, 98).matrixTransform(matrix);
            const b = new DOMPoint(462, 420).matrixTransform(matrix);
            return b.x <= panel.left || a.x >= panel.right || b.y <= panel.top || a.y >= panel.bottom;
          })()`), true, 'resizing the open keyboard keeps wordmark ink clear');
        }
      }
      await clickLauncher();
      assert.equal(await evaluate("document.querySelector('#app').hasAttribute('data-composing')"), false, `${width}×${height} closes`);
      assert.deepEqual(await evaluate("document.querySelector('.art').getBoundingClientRect().toJSON()"), before, 'close restores the wordmark');
    }
  } finally {
    socket?.close();
    if (browser.pid && browser.exitCode === null && browser.signalCode === null) {
      const exited = once(browser, 'exit');
      browser.kill();
      await exited;
    }
    server.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});
