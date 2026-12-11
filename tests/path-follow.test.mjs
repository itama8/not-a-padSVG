import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

// Run with node --test tests/path-follow.test.mjs and Chromium on PATH.
const chromium = process.env.CHROMIUM || 'chromium';
const chromiumAvailable = spawnSync(chromium, ['--version']).status === 0;
const site = new URL('../site/', import.meta.url);
const contentTypes = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.css': 'text/css' };

async function until(probe) {
  for (let tries = 0; tries < 200; tries++) {
    const value = await probe();
    if (value) return value;
    await delay(25);
  }
  assert.fail('Chromium or the Along a path lab did not become ready');
}

test('the path follower tracks mouse, touch, and keyboard along three shapes', {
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
  const profile = await mkdtemp(join(tmpdir(), 'not-padgtp-path-follow-'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const browser = spawn(chromium, [
    '--headless', '--no-first-run', '--disable-background-networking', '--remote-debugging-port=0',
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
    const send = (method, params) => new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression, returnByValue: true, awaitPromise: true,
      });
      assert.equal(exceptionDetails, undefined, exceptionDetails?.exception?.description ?? result.description);
      return result.value;
    };
    // Where a fraction of a path sits on screen.
    const at = (id, fraction) => evaluate(`(() => {
      const path = document.getElementById('${id}');
      const p = path.getPointAtLength(${fraction} * path.getTotalLength());
      const s = new DOMPoint(p.x, p.y).matrixTransform(path.getScreenCTM());
      return { x: s.x, y: s.y };
    })()`);
    const value = id => evaluate(`document.getElementById('${id}').value`);
    const text = id => evaluate(`document.getElementById('${id}').getAttribute('aria-valuetext')`);
    const mouse = (type, { x, y }) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    const touch = (type, points) => send('Input.dispatchTouchEvent', { type, touchPoints: points });
    const settle = () => delay(300);

    await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/lab/along-a-path.html' });
    await until(() => evaluate("document.getElementById('dial-big')?.textContent === '25%'"));

    // Walk: drag the dog from the start to home with the mouse.
    await mouse('mousePressed', await at('walk-track', 0));
    for (const f of [.2, .4, .6, .8, .95, 1]) await mouse('mouseMoved', await at('walk-track', f));
    await mouse('mouseReleased', await at('walk-track', 1));
    await settle();
    assert.equal(await value('walk-input'), '1200');
    assert.equal(await text('walk-input'), 'Walk logged, 1.2 kilometres');
    assert.equal(await evaluate("document.getElementById('walk').classList.contains('is-done')"), true);
    assert.equal(await evaluate("document.querySelectorAll('#walk-prints .print.is-on').length"), 11);
    // The rider sits on the path's end, not where the pointer was released.
    const home = await at('walk-track', 1);
    const rider = await evaluate("(() => { const r = document.getElementById('walk-rider').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
    assert.ok(Math.hypot(rider.x - home.x, rider.y - home.y) < 2, `rider ${JSON.stringify(rider)} vs end ${JSON.stringify(home)}`);
    assert.equal(await evaluate("document.activeElement.id"), 'walk-input', 'dragging focuses the native control');

    // Week: a tap near Saturday's point settles on Saturday; the keyboard steps day by day.
    const saturday = await evaluate("(() => { const c = document.querySelectorAll('#week-points circle')[5].getBoundingClientRect(); return { x: c.x + c.width / 2, y: c.y + c.height / 2 + 6 }; })()");
    await mouse('mousePressed', saturday);
    await mouse('mouseReleased', saturday);
    await settle();
    assert.equal(await value('week-input'), '5');
    assert.equal(await text('week-input'), 'Saturday, 12,100 steps');
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
    await settle();
    assert.equal(await text('week-input'), 'Friday, 7,300 steps');
    assert.equal(await evaluate("document.querySelector('#week .day.is-on').textContent"), 'Fri');

    // Dial: a touch drag up to the top and past it holds at 100% instead of wrapping to 0%.
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await touch('touchStart', [{ ...(await at('dial-track', .25)), id: 1 }]);
    for (const f of [.5, .75, .9, .97, .995, .02, .06]) await touch('touchMove', [{ ...(await at('dial-track', f)), id: 1 }]);
    await touch('touchEnd', []);
    await settle();
    assert.equal(await value('dial-input'), '100');
    assert.equal(await evaluate("document.getElementById('dial-big').textContent"), '100%');
    assert.equal(await text('dial-input'), '100%, $2,000 of a $2,000 payday');

    // Reset settles every follower back to its starting value.
    await evaluate("document.getElementById('reset').click()");
    await settle();
    assert.deepEqual([await value('walk-input'), await value('week-input'), await value('dial-input')], ['0', '3', '25']);
    assert.equal(await evaluate("document.getElementById('walk').classList.contains('is-done')"), false);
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
