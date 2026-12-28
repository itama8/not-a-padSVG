import { createPromptBox } from '../ui/prompt-box/index.js';
import { learner, bindLearning } from './learning.js';
import { loadPref, savePref } from './lab.js';

const $ = id => document.getElementById(id);
const stage = $('stage'), surface = $('surface'), world = $('world'), doc = $('doc');
const node = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const svg = (tag, attrs = {}) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };

const zones = [['Survey', 0, 0], ['Sewer line', 820, 0], ['Treatment', 1640, 0]];
const cards = [
  { id: 'levels', name: 'Ground levels', text: '214 points, March survey', x: 0, y: 70, w: 280, h: 150 },
  { id: 'photos', name: 'Site photos', text: '38 pictures along the road', x: 320, y: 70, w: 260, h: 190 },
  { id: 'brief', name: 'Client brief', text: 'PDF, 12 pages', x: 60, y: 300, w: 240, h: 170 },
  { id: 'pipes', name: 'Pipe table', text: '24 pipes, P-1 to P-24', x: 820, y: 70, w: 340, h: 230 },
  { id: 'section', name: 'Long section', text: 'Drawn from the pipe table', x: 820, y: 350, w: 560, h: 210 },
  { id: 'note', name: 'Road crossing', text: 'Keep 1.2 m of cover here', x: 1210, y: 90, w: 230, h: 130 },
  { id: 'tank', name: 'Settling tank', text: 'Two units, 18 m across', x: 1640, y: 70, w: 300, h: 200 },
  { id: 'flows', name: 'Design flows', text: 'Peak and average, 2055', x: 1980, y: 150, w: 240, h: 170 },
  { id: 'layout', name: 'Site layout', text: 'Draft B', x: 1660, y: 400, w: 440, h: 300 },
];
const picked = new Set();
let phone = false;

/* ---- rooms ---- */
const map = node('div', { className: 'pbl-map' });
const mapSvg = svg('svg', { role: 'img', 'aria-label': 'Map of the canvas. Click to move there.' });
const mapCards = svg('g'), view = svg('rect', { class: 'view', rx: 14 }), agent = svg('rect', { class: 'agent', rx: 30, visibility: 'hidden' });
mapSvg.append(mapCards, view, agent); map.append(mapSvg);
const menu = node('div', { className: 'pbl-menu' });
const peek = node('div', { className: 'pbl-peek' });
const work = node('div', { className: 'pbl-work' });

// Words from the project, so swiping finds them ahead of everyday look-alikes.
const jargon = 'Sushi Omakase manhole sewer invert inverts slope slopes gradient pipe pipes outfall culvert chainage catchment velocity diameter topsoil backfill steepen tank clarifier sludge influent effluent weir headloss localhost'.split(' ');
const box = createPromptBox(stage, {
  learner,
  emojiMemory: {
    load: () => JSON.parse(loadPref('emoji', 'null')),
    save: used => savePref('emoji', JSON.stringify(used)),
  },
  words: [...jargon, ...cards.flatMap(card => card.name.split(' '))],
  onSend: (text, chips) => { queue.push({ text, chips }); picked.clear(); marks(); if (!run) next(); },
  onProgress: t => frameMap(t),
});
box.addRoom('map', map); box.addRoom('omakase', menu); box.addRoom('peek', peek); box.addRoom('work', work);

/* ---- canvas ---- */
const cam = { x: 0, y: 0, z: 1 };
let flight = 0;
function drawCam() {
  world.style.transform = `translate(${cam.x}px,${cam.y}px) scale(${cam.z})`;
  const g = 28 * cam.z;
  surface.style.backgroundSize = `${g}px ${g}px`; surface.style.backgroundPosition = `${cam.x}px ${cam.y}px`;
  const v = seen();
  for (const k in v) view.setAttribute({ x: 'x', y: 'y', w: 'width', h: 'height' }[k], v[k]);
}
const seen = () => ({ x: -cam.x / cam.z, y: -cam.y / cam.z, w: stage.clientWidth / cam.z, h: stage.clientHeight / cam.z });
function fly(x, y, z = cam.z) {
  cancelAnimationFrame(flight);
  const from = { ...cam }, to = { x: stage.clientWidth / 2 - x * z, y: stage.clientHeight * .38 - y * z, z }, start = performance.now();
  const length = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420;
  (function go(now) {
    const p = length ? Math.min(1, Math.max(0, (now - start) / length)) : 1, e = 1 - (1 - p) ** 4;
    for (const k in to) cam[k] = from[k] + (to[k] - from[k]) * e;
    drawCam();
    if (p < 1) flight = requestAnimationFrame(go);
  })(start);
}
const goTo = c => { shut(); fly(c.x + c.w / 2, c.y + c.h / 2, phone ? .8 : 1); };
function build() {
  world.replaceChildren(...zones.map(([t, x, y]) => { const z = node('div', { className: 'pbl-zone', textContent: t }); z.style.cssText = `left:${x}px;top:${y}px`; return z; }));
  mapCards.replaceChildren(...zones.map(([t, x, y]) => Object.assign(svg('text', { x, y: y + 34 }), { textContent: t })));
  for (const c of cards) {
    const b = c.el = node('button', { className: 'pbl-card', type: 'button' }, node('strong', { textContent: c.name }), node('span', { textContent: c.text }));
    b.style.cssText = `left:${c.x}px;top:${c.y}px;width:${c.w}px;height:${c.h}px`;
    if (c.fresh) { b.dataset.new = ''; c.fresh = false; }
    b.addEventListener('click', () => { if (dragged) return; picked.has(c.id) ? picked.delete(c.id) : picked.add(c.id); marks(); });
    b.addEventListener('dblclick', () => read(c));
    world.append(b);
    c.map = svg('rect', { class: 'card', x: c.x, y: c.y, width: c.w, height: c.h, rx: 12 });
    mapCards.append(c.map, label(c));
  }
  marks();
}
function label(c) {
  const text = svg('text', { class: 'name', y: c.y + 46 });
  c.name.split(' ').forEach((word, i) => text.append(Object.assign(svg('tspan', { x: c.x + 16, dy: i * 44 }), { textContent: word })));
  return text;
}
function marks() {
  for (const c of cards) { c.el.setAttribute('aria-pressed', String(picked.has(c.id))); c.map.toggleAttribute('data-picked', picked.has(c.id)); }
  box.chips(cards.filter(c => picked.has(c.id)).map(c => ({ name: c.name, remove: () => { picked.delete(c.id); marks(); } })));
}
let drag = null, dragged = false, pinch = null;
const fingers = new Map();
const spread = () => {
  const [a, b] = fingers.values(), r = stage.getBoundingClientRect();
  return { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
};
const lift = e => { fingers.delete(e.pointerId); if (fingers.size < 2) pinch = null; };
surface.addEventListener('pointerdown', e => {
  cancelAnimationFrame(flight);
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size === 2) { drag = null; dragged = true; pinch = spread(); return; }
  if (fingers.size > 2) return;
  dragged = false;
  drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y };
});
addEventListener('pointermove', e => {
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && fingers.size === 2) {
    const now = spread(), z = Math.min(2, Math.max(.25, cam.z * now.d / pinch.d));
    cam.x = now.x - (pinch.x - cam.x) * z / cam.z; cam.y = now.y - (pinch.y - cam.y) * z / cam.z; cam.z = z;
    pinch = now; drawCam(); return;
  }
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!dragged && Math.hypot(dx, dy) < 5) return;
  dragged = true; cam.x = drag.cx + dx; cam.y = drag.cy + dy; drawCam();
});
addEventListener('pointerup', e => { lift(e); if (drag && !dragged && !e.target.closest('.pbl-card')) box.rest(); drag = null; });
addEventListener('pointercancel', e => { lift(e); drag = null; });
surface.addEventListener('wheel', e => {
  e.preventDefault(); cancelAnimationFrame(flight);
  const r = stage.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  const z = Math.min(2, Math.max(.25, cam.z * Math.exp(-e.deltaY * .0015)));
  cam.x = px - (px - cam.x) * z / cam.z; cam.y = py - (py - cam.y) * z / cam.z; cam.z = z; drawCam();
}, { passive: false });

/* The map opens at exactly what is on screen, then pulls back to the whole canvas.
   Closing runs it the other way, so the map reads as the same place seen from further off. */
function frameMap(t) {
  const right = Math.max(...cards.map(c => c.x + c.w)), foot = Math.max(...cards.map(c => c.y + c.h));
  const WORLD = { x: -60, y: -60, w: right + 120, h: foot + 120 };
  if (box?.state.room !== 'map' && !map.hasAttribute('data-on')) return;
  const v = seen(), p = Math.min(1, Math.max(0, t)), mix = (a, b) => a + (b - a) * p;
  mapSvg.setAttribute('viewBox', [mix(v.x, WORLD.x), mix(v.y, WORLD.y), mix(v.w, WORLD.w), mix(v.h, WORLD.h)].join(' '));
}
function mapMove(e) {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(mapSvg.getScreenCTM().inverse());
  return p;
}
let mapping = false;
mapSvg.addEventListener('pointerdown', e => { e.preventDefault(); mapping = true; mapSvg.setPointerCapture(e.pointerId); shut(); const p = mapMove(e); fly(p.x, p.y); });
mapSvg.addEventListener('pointermove', e => {
  if (!mapping || !(e.movementX || e.movementY)) return;
  cancelAnimationFrame(flight); const p = mapMove(e);
  cam.x = stage.clientWidth / 2 - p.x * cam.z; cam.y = stage.clientHeight * .38 - p.y * cam.z; drawCam();
});
for (const type of ['pointerup', 'pointercancel']) mapSvg.addEventListener(type, () => { mapping = false; });

/* ---- documents and menu ---- */
function read(c) {
  const back = node('button', { type: 'button', textContent: '← Canvas', onclick: shut });
  doc.replaceChildren(back, node('h2', { textContent: c.name }), node('p', { textContent: `${c.text}.` }),
    ...Array.from({ length: 5 }, () => node('p', { textContent: 'Sample text, so there is something to be reading. The box stays below it with the same draft, and closing this returns to the same spot on the canvas.' })));
  doc.hidden = false; doc.scrollTop = 0;
}
function shut() { doc.hidden = true; }
const file = id => { const c = cards.find(x => x.id === id); return node('button', { type: 'button', textContent: c.name, onclick: () => { read(c); box.open(null); } }); };
menu.append(
  node('div', {}, node('h3', { textContent: 'Files' }), file('pipes'), file('brief'), file('levels')),
  node('div', {}, node('h3', { textContent: 'Notes and documents' }), file('note'), file('flows'), file('layout')));

/* ---- scripted work ---- */
const queue = [];
let run = null, timer = 0;
const N = 24, ASK = 16;
const slope = i => (i === ASK ? .3 : 1 + (i * 7 % 9) / 10).toFixed(1);
const mark = i => !run ? 'ok' : i < run.at ? 'ok' : i > run.at ? 'wait' : run.ask ? 'ask' : 'now';
function next() {
  const job = queue.shift();
  if (!job) return;
  run = { at: 0, ask: false, answer: null, job };
  tick();
}
function tick() {
  clearTimeout(timer);
  if (run.at === ASK && !run.answer) { run.ask = true; show(); return; }
  if (run.at >= N) return done();
  show();
  timer = setTimeout(() => { run.at++; tick(); }, 210);
}
function answer(a) { run.answer = a; run.ask = false; tick(); }
function show() {
  const pipes = cards.find(c => c.id === 'pipes');
  pipes.el.dataset.working = '';
  for (const [k, v] of Object.entries({ x: pipes.x - 40, y: pipes.y - 40, width: pipes.w + 80, height: pipes.h + 80, visibility: 'visible' })) agent.setAttribute(k, v);
  peek.toggleAttribute('data-needs', run.ask);
  const label = node('span', { textContent: run.ask ? `P-${ASK + 1} is too flat, 0.3%` : `Checking pipe ${run.at + 1} of ${N}` });
  const ticks = node('div', { className: 'pbl-ticks', ariaHidden: 'true' });
  if (!phone || !run.ask) for (let i = 0; i < N; i += phone ? 2 : 1) { const t = node('i'); t.dataset.s = phone && i + 1 === run.at ? mark(i + 1) : mark(i); ticks.append(t); }
  const ask = () => [node('button', { type: 'button', textContent: 'Steepen', onclick: () => answer('Steepened to 1.0%') }), node('button', { type: 'button', textContent: 'Keep', onclick: () => answer('Kept at 0.3%') })];
  if (run.ask) peek.replaceChildren(label, ...ask());
  else peek.replaceChildren(label, ticks, node('button', { type: 'button', textContent: 'Open', onclick: () => box.open('work') }));
  const list = node('ol');
  for (let i = 0; i < N; i++) {
    const s = mark(i), li = node('li', {}, node('span', { textContent: `P-${i + 1}` }), node('span', { textContent: s === 'wait' ? '' : `${slope(i)}%` }),
      node('span', { textContent: i === ASK && run.answer ? run.answer : { ok: 'Fine', wait: 'Waiting', now: 'Checking', ask: 'Too flat to stay clean' }[s] }));
    li.dataset.s = s; list.append(li);
  }
  const foot = node('div', { className: 'pbl-peek' }, node('span', { textContent: queue.length ? `Next: ${queue[0].text}` : 'Nothing else waiting' }), ...(run.ask ? ask() : []),
    node('button', { type: 'button', textContent: 'Close', onclick: () => box.open(null) }));
  foot.style.padding = '8px 0 0';
  work.replaceChildren(node('h3', { textContent: run.job.text }), list, foot);
  list.scrollTop = Math.max(0, run.at * 29 - 70);
  if (box.state.peek !== 'peek') box.peek('peek');
}
let made = 0;
function done() {
  delete cards.find(c => c.id === 'pipes').el.dataset.working;
  agent.setAttribute('visibility', 'hidden');
  const c = { id: `check${made}`, name: 'Slope check', text: `24 pipes. P-17 ${run.answer.toLowerCase()}`, x: 820 + made % 4 * 290, y: 620 + Math.floor(made / 4) * 190, w: 270, h: 150, fresh: true };
  made++; cards.push(c); run = null; build();
  if (box.state.room === 'work') box.open(null);
  if (queue.length) return next();
  peek.removeAttribute('data-needs');
  peek.replaceChildren(node('span', { textContent: 'Slope check is on the canvas' }),
    node('button', { type: 'button', textContent: 'Show', onclick: () => { box.peek(null); goTo(c); } }),
    node('button', { type: 'button', textContent: 'Dismiss', onclick: () => box.peek(null) }));
}

/* ---- typing from anywhere, stepping back ---- */
addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (box.state.composing || box.state.room) box.rest(); else shut(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.key.length !== 1 || e.target === box.input) return;
  if (e.key === ' ' && e.target.closest?.('button')) return;
  if (e.target.closest?.('.lab-controls')) return;
  box.compose(); // focus moves before the key lands, so the browser types it into the box
});

/* ---- lab controls ---- */
const settings = {
  screen(v) { phone = v === 'phone'; stage.dataset.screen = v; box.el.classList.toggle('pbl-phone', phone); box.rest(); box.touch(phone); fly(phone ? 990 : 1120, phone ? 260 : 280, phone ? .8 : .9); if (run) show(); },
  motion(v) { Object.assign(box.feel, { firm: { stiffness: 380, damping: 33, slow: 1 }, loose: { stiffness: 300, damping: 21, slow: 1 }, slow: { stiffness: 380, damping: 33, slow: 6 } }[v]); },
  tone(v) { box.el.dataset.tone = v; },
};
for (const group of document.querySelectorAll('[data-set]')) group.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  for (const x of group.children) x.setAttribute('aria-pressed', String(x === b));
  settings[group.dataset.set](b.value);
});
// On a real phone the lab gets out of the way and the stage is the whole screen.
const small = innerWidth < 560;
document.documentElement.classList.toggle('pbl-full', small && matchMedia('(pointer: coarse)').matches);
$('feel').addEventListener('click', () => {
  const loose = $('feel').textContent === 'Firm';
  $('feel').textContent = loose ? 'Loose' : 'Firm';
  settings.motion(loose ? 'loose' : 'firm');
});
settings.tone('ink');
bindLearning($('learn'));
await box.ready;
// Strengths to compare by thumb. The label says so when a phone offers fewer.
const strengths = { timed: [['Buzz: strong', 35], ['Buzz: off', 0], ['Buzz: light', 10], ['Buzz: medium', 20]], fixed: [['Buzz: on', 20], ['Buzz: off', 0]], none: [['No buzz here', 0]] }[box.keyboard.haptics];
let strength = Number(loadPref('buzz', 0)) % strengths.length;
const setBuzz = () => { $('buzz').textContent = strengths[strength][0]; box.keyboard.setHaptic(strengths[strength][1]); };
$('buzz').addEventListener('click', () => {
  strength = (strength + 1) % strengths.length; setBuzz(); savePref('buzz', strength);
  if (box.keyboard.haptics === 'timed') navigator.vibrate(strengths[strength][1]);
});
setBuzz();
build();
settings.screen(small ? 'phone' : 'desktop');
if (phone) for (const b of document.querySelectorAll('[data-set=screen] button')) b.setAttribute('aria-pressed', String(b.value === 'phone'));
