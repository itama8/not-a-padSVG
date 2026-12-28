/* Prompt box: one object that grows to hold a room, a text line and a keyboard.
 *
 *   const box = createPromptBox(host, { onSend, onProgress });
 *   box.addRoom('map', element);         // element keeps its own height
 *   box.open('map'); box.compose(); box.rest();
 *
 * The line is one textarea that is never remounted or covered. Rooms open above it
 * and keys below it, so a draft, its caret and its attached items outlive every state.
 * The host owns what the rooms show and what sending does.
 */
import { mountPhoneKeyboard, suggestionHeight } from '../phone-keyboard/index.js';
import { createSuggestions } from '../phone-keyboard/suggest.js';

const wordList = () => fetch(new URL('../phone-keyboard/english.txt', import.meta.url)).then(response => {
  if (!response.ok) throw new Error(`Could not load the word list (${response.status}).`);
  return response.text();
});

const icons = {
  map: '<path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20ZM9 4v13.5M15 6.5V20"/>',
  menu: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
  send: '<path d="M12 19V5m-6 6 6-6 6 6"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name]}</svg>`;
const REST = 52;
const keyRatio = 238 / 400;

export function createPromptBox(host, { onSend = () => {}, onProgress = () => {}, onChange = () => {}, words = [], learner = null, emojiMemory } = {}) {
  const el = document.createElement('section');
  el.className = 'pb';
  el.setAttribute('aria-label', 'Prompt box');
  el.innerHTML = `<div class="pb-rooms"></div>
    <div class="pb-line">
      <textarea rows="1" aria-label="Ask Sushi" autocomplete="off"></textarea>
      <div class="pb-glance" aria-hidden="true"></div>
      <div class="pb-chips"></div>
      <div class="pb-actions">
        <button type="button" class="pb-keys-toggle" aria-label="Keyboard" hidden></button>
        <button type="button" data-room="map" aria-label="Map" aria-expanded="false">${icon('map')}</button>
        <button type="button" data-room="omakase" aria-label="Omakase" aria-expanded="false">${icon('menu')}</button>
        <button type="button" class="pb-send" aria-label="Send" disabled>${icon('send')}</button>
      </div>
    </div>
    <div class="pb-keys"><div class="pb-keyhost"></div></div>`;
  host.append(el);
  const $ = selector => el.querySelector(selector);
  const glance = $('.pb-glance'), input = $('textarea'), send = $('.pb-send'), keyToggle = $('.pb-keys-toggle');
  const rooms = new Map();
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const state = { room: null, peek: null, composing: false, keys: false, touch: false, chips: [] };
  const feel = { stiffness: 380, damping: 33, slow: 1 };
  let keyboard, frame = 0, last = 0;

  // One spring per dimension. Retargeting keeps the velocity, so changing your mind
  // halfway bends the movement instead of restarting it.
  const dims = Object.fromEntries(['w', 'room', 'line', 'keys', 'open'].map(k => [k, { x: 0, v: 0, to: 0 }]));
  function paint() {
    for (const k of ['w', 'room', 'line', 'keys']) el.style.setProperty(`--pb-${k}`, `${Math.max(0, dims[k].x)}px`);
    onProgress(dims.open.x, state);
  }
  function step(now) {
    let left = Math.min(.04, (now - last) / 1000) / feel.slow, moving = false;
    last = now;
    for (; left > 0; left -= .002) {
      const dt = Math.min(.002, left);
      for (const d of Object.values(dims)) {
        d.v += ((d.to - d.x) * feel.stiffness - d.v * feel.damping) * dt;
        d.x += d.v * dt;
      }
    }
    for (const [k, d] of Object.entries(dims)) {
      const close = k === 'open' ? .001 : .2;
      if (Math.abs(d.to - d.x) < close && Math.abs(d.v) < close * 20) { d.x = d.to; d.v = 0; } else moving = true;
    }
    paint();
    frame = moving ? requestAnimationFrame(step) : 0;
  }

  function widths() {
    const space = host.clientWidth, phone = space < 560;
    if (phone) return state.composing || state.room ? space - 16 : space - 40;
    return state.room ? 640 : state.composing ? 600 : 400;
  }
  function layout(jump = false) {
    const shown = state.room ?? state.peek;
    const w = widths();
    el.style.setProperty('--pb-to-w', `${w}px`);
    el.toggleAttribute('data-composing', state.composing);
    el.toggleAttribute('data-keys', state.touch);
    if (shown) el.dataset.room = shown; else delete el.dataset.room;
    for (const [name, node] of rooms) {
      node.toggleAttribute('data-on', name === shown);
      node.inert = name !== shown;
    }
    for (const button of el.querySelectorAll('.pb-actions [data-room]'))
      button.setAttribute('aria-expanded', String(button.dataset.room === state.room));

    let line = REST;
    if (state.composing) {
      // Measure at the width the text will settle at, not the width it has now.
      const was = input.style.cssText;
      input.style.cssText = `right:auto;width:${w}px;height:0;overflow:hidden`;
      const text = Math.min(172, Math.max(REST, input.scrollHeight));
      input.style.cssText = was;
      input.style.height = `${text}px`;
      line = text + 46;
    } else {
      input.style.height = '';
      input.scrollTop = 0;
    }
    const keys = state.keys ? Math.min(w - 12, 464) * keyRatio + 8 + suggestionHeight : 0;
    if (keys) el.style.setProperty('--pb-keys-full', `${keys}px`);
    dims.w.to = w;
    dims.room.to = shown ? rooms.get(shown).offsetHeight : 0;
    dims.line.to = line;
    dims.keys.to = keys;
    dims.open.to = state.room ? 1 : 0;
    if (jump || still.matches) {
      cancelAnimationFrame(frame); frame = 0;
      for (const d of Object.values(dims)) { d.x = d.to; d.v = 0; }
      paint();
    } else if (!frame) { last = performance.now(); frame = requestAnimationFrame(step); }
    onChange(state);
  }

  function compose() {
    if (!state.composing) {
      state.composing = true;
      if (state.touch && !state.keys) keyToggle.click();
      layout();
    }
    if (document.activeElement !== input) input.focus({ preventScroll: true });
  }
  function open(room) {
    state.room = room;
    layout();
  }
  function rest() {
    state.composing = false;
    state.room = null;
    if (state.keys) keyboard?.close();
    input.blur();
    layout();
  }
  function hint() {
    input.placeholder = state.chips.length === 1 ? `Ask about ${state.chips[0].name}…`
      : state.chips.length ? `Ask about ${state.chips.length} items…` : 'Ask Sushi…';
    send.disabled = !input.value.trim();
    glance.textContent = input.value.trim().replace(/\s+/g, ' ');
    el.toggleAttribute('data-draft', Boolean(glance.textContent));
  }
  function submit() {
    const text = input.value.trim();
    if (!text) return;
    const chips = state.chips;
    keyboard?.finishWord();
    input.value = '';
    hint();
    keyboard?.refreshWords();
    rest();
    onSend(text, chips);
  }

  input.addEventListener('focus', compose);
  // The field can already have focus with the keys put away, and then no focus event comes.
  input.addEventListener('click', () => {
    compose();
    if (state.touch && !state.keys) keyToggle.click();
  });
  input.addEventListener('input', () => { hint(); layout(); });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); submit(); }
  });
  send.addEventListener('click', submit);
  // Buttons must not take the caret away from a half-written prompt.
  el.addEventListener('pointerdown', event => { if (event.target.closest('button')) event.preventDefault(); });
  for (const button of el.querySelectorAll('.pb-actions [data-room]'))
    button.addEventListener('click', () => open(state.room === button.dataset.room ? null : button.dataset.room));
  const ready = mountPhoneKeyboard($('.pb-keyhost'), {
    input, haptic: 20, suggest: createSuggestions(wordList(), words, learner), emojiMemory, launcher: keyToggle, restoreFocus: () => {},
    onReserve(rect) {
      if (state.keys === Boolean(rect)) return;
      state.keys = Boolean(rect);
      layout();
    },
  }).then(mounted => { keyboard = mounted; });

  hint();
  // Mid-movement, a resize bends the box towards its new size instead of snapping it there.
  const observer = new ResizeObserver(() => layout(!frame));
  observer.observe(host);

  return {
    el, input, state, feel, ready,
    get keyboard() { return keyboard; },
    open, compose, rest, submit,
    addRoom(name, node) { node.classList.add('pb-room'); node.inert = true; $('.pb-rooms').append(node); rooms.set(name, node); },
    /** A room small enough to stay up at rest. Shown whenever no other room is open. */
    peek(name) { state.peek = name; layout(); },
    /** Drawn keys on touch layouts. A physical or system keyboard is used otherwise. */
    touch(on) {
      state.touch = on;
      keyToggle.hidden = !on;
      if (on) input.setAttribute('inputmode', 'none'); else input.removeAttribute('inputmode');
      if (!on && state.keys) keyboard?.close();
      layout(true);
    },
    chips(items) {
      state.chips = items;
      $('.pb-chips').replaceChildren(...items.map(item => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = `${item.name} ×`; b.setAttribute('aria-label', `Remove ${item.name}`);
        b.addEventListener('click', item.remove);
        return b;
      }));
      hint();
    },
    layout,
  };
}
