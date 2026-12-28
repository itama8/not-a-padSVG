/* The emoji grid, its search, and the emoji someone used last.
 *
 *   const emoji = createEmojiPanel(deck, { onPick, onSearch, memory });
 *   emoji.showGrid(); emoji.showSearch(); emoji.hide();
 *
 * `deck` is the positioned box that holds the suggestion row and the keys. The grid covers both down
 * to the bottom row of keys, and search covers only the row above them. `memory` is { load, save } from
 * the host, for { recent, tone }. The list is fetched the first time either one is shown.
 */
// The export script embeds the list, like the artwork.
const embeddedEmoji = null;
let emojiRequest;
const keptRecents = 32;
const holdForTones = 420;
const starters = ['👍', '❤️', '😂', '🙏', '🎉', '✅', '👀', '🔥', '🚧', '📐'];
// Unicode has no order of use, so these come up first among equals.
const favourites = new Set([...starters, ...Array.from('😀😃😄😁😅🙂🙃😉😊😍😎🤔😮😢😴😬😐🙄😇👎👏🙌🤣😭🤷🤦👌🤞💪👋💯🚀⭐✨💡🎂📎📌🔧🔨🌧🌊💧🚰🚗🚚🏠🏗'),
  '⚠️', '✔️', '❌', '❓', '❗', '☀️', '☕', '🏗️', '🌧️', '✏️', '📏', '📷', '📅', '⏰', '🗺️']);
const skinTones = ['', '🏻', '🏼', '🏽', '🏾', '🏿'];
const toneNames = ['no skin tone', 'light', 'medium-light', 'medium', 'medium-dark', 'dark'];

/** Everyone in the emoji gets the tone, which is how the list marks what can take one. */
export function withTone(char, tone) {
  return tone ? char.replace(/(\p{Emoji_Modifier_Base})\uFE0F?/gu, `$1${tone}`) : char;
}

export function parseEmoji(text) {
  const groups = [];
  for (const line of text.split('\n')) {
    if (!line || line === '#' || line.startsWith('# ')) continue;
    if (line.startsWith('@ ')) { groups.push({ name: line.slice(2), emoji: [] }); continue; }
    const [char, name, words = '', marks = ''] = line.split('\t');
    groups.at(-1).emoji.push({ char, name, words, tones: marks.startsWith('t'), version: Number(marks.replace('t', '')) });
  }
  return groups;
}

/** Search by name and meaning. Every word must match, and the last may be unfinished. */
export function createEmojiSearch(groups) {
  const tokens = text => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const index = groups.flatMap(group => group.emoji).map(entry => ({ entry, name: tokens(entry.name), words: tokens(entry.words) }));
  const fit = (term, list, exact, begun) => {
    let best = 0;
    for (const word of list) if (word === term) return exact; else if (word.startsWith(term)) best = begun;
    return best;
  };
  const score = (term, { name, words }) => Math.max(fit(term, name, 6, 2.5), fit(term, words, 4, 1));
  return function search(query, recent = []) {
    const terms = tokens(query), found = [];
    if (!terms.length) return found;
    const used = new Set(recent);
    for (const item of index) {
      let total = 0;
      for (const term of terms) {
        const one = score(term, item) || (term.length > 3 && term.endsWith('s') ? score(term.slice(0, -1), item) * .9 : 0);
        if (!one) { total = 0; break; }
        total += one;
      }
      if (!total) continue;
      // A name with little else in it is a better answer: "red heart" over "heart with arrow".
      total -= Math.min(1, (item.name.length - terms.length) * .2);
      if (favourites.has(item.entry.char)) total += starters.includes(item.entry.char) ? 3.2 : 2.2;
      if (used.has(item.entry.char)) total += 1.5;
      found.push({ entry: item.entry, total });
    }
    return found.sort((a, b) => b.total - a.total).map(item => item.entry);
  };
}

/** Emoji newer than the phone's font show as boxes or as several pictures. Each version ships whole, so one stands for all. */
function drawable(groups) {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!context) return groups;
  context.font = '16px sans-serif';
  context.textBaseline = 'top';
  const width = context.measureText('😀').width, known = new Map([[0, true]]);
  const draws = char => {
    if (context.measureText(char).width > width * 1.4) return false;
    context.clearRect(0, 0, 32, 32);
    context.fillText(char, 0, 2);
    const { data } = context.getImageData(0, 0, 24, 24);
    // A missing emoji is a box in the text colour. A real one has colours of its own.
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 3] && Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 12) return true;
    return false;
  };
  return groups.map(group => ({ ...group, emoji: group.emoji.filter(({ char, version }) => {
    if (!known.has(version)) known.set(version, draws(char));
    return known.get(version);
  }) }));
}

function loadEmoji() {
  return emojiRequest ??= Promise.resolve(embeddedEmoji ?? fetch(new URL('./emoji.txt?v=1.8.0', import.meta.url)).then(response => {
    if (!response.ok) throw new Error(`Could not load the emoji list (${response.status}).`);
    return response.text();
  })).then(text => {
    const groups = drawable(parseEmoji(text));
    return { groups, search: createEmojiSearch(groups), byChar: new Map(groups.flatMap(group => group.emoji).map(entry => [entry.char, entry])) };
  }).catch(error => { emojiRequest = undefined; throw error; });
}

export const emojiStyles = `
  .deck { position: relative; }
  /* The padding is the bottom row of keys, which stays in reach. It is a share of the width, as the drawn keys are. */
  .emoji { position: absolute; inset: 0; padding-bottom: 17.6%; box-sizing: border-box; display: flex; flex-direction: column; pointer-events: none; }
  .emoji > * { pointer-events: auto; }
  .emoji-tabs { flex: none; display: flex; height: 42px; padding-inline: 4px; }
  .deck button:not(.hit) { border: 0; padding: 0; background: none; cursor: pointer; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
  .deck button:focus-visible { outline: 1px dashed currentColor; outline-offset: -2px; }
  .find-field:focus-within { box-shadow: inset 0 0 0 1.5px var(--keyboard-accent, currentColor); }
  .emoji-tabs button { position: relative; flex: 1; min-width: 0; display: grid; place-items: center; touch-action: manipulation; opacity: .62; }
  .emoji-tabs svg { width: 21px; height: 21px; fill: none; stroke: currentColor; }
  .emoji-tabs button[aria-current] { opacity: 1; color: var(--keyboard-accent, currentColor); }
  .emoji-tabs button[aria-current]::after { content: ''; position: absolute; bottom: 2px; width: 18px; height: 2.5px; border-radius: 2px; background: currentColor; }
  .emoji-grid { flex: 1; min-height: 0; margin: 3px 4px 0; overflow: hidden auto; overscroll-behavior: contain; touch-action: pan-y; scrollbar-width: none;
    border-radius: 8px 8px 0 0; mask-image: linear-gradient(#000 calc(100% - 12px), #0000); }
  .emoji-grid section { display: grid; grid-template-columns: repeat(var(--columns), 1fr); grid-auto-rows: 42px; padding-bottom: 12px; box-sizing: border-box; }
  .emoji-grid section:last-child { padding-bottom: 18px; }
  .emoji-grid::-webkit-scrollbar, .find-results::-webkit-scrollbar { display: none; }
  .emoji-cell { position: relative; display: grid; place-items: center; min-width: 0; font-size: 27px !important; line-height: 1; border-radius: 10px;
    transition: scale 180ms cubic-bezier(.2,1.6,.4,1); }
  .emoji-cell[data-down] { scale: .82; background: color-mix(in srgb, currentColor 12%, transparent) !important; transition-duration: 50ms; }
  .emoji-cell[data-tones]::after { content: ''; position: absolute; right: 4px; bottom: 5px; border: 2.5px solid; border-color: transparent currentColor currentColor transparent; opacity: .45; }
  .emoji-note { margin: 0; padding: 14px; text-align: center; font-size: 14px; opacity: .8; }
  .emoji-tones { position: absolute; z-index: 2; display: flex; padding: 4px; border-radius: 14px; box-shadow: 0 4px 16px #0006;
    color: var(--keyboard-paper, Canvas); background: var(--keyboard-accent, CanvasText); }
  .emoji-tones .emoji-cell { width: 42px; height: 42px; }
  .find { position: absolute; inset: 0 0 auto; height: 42px; display: flex; align-items: center; gap: 2px; padding-inline: 6px 0; box-sizing: border-box; background: var(--keyboard-paper, Canvas); }
  /* Without a suggestion row to stand in, it sits above the keys instead. */
  .deck[data-bare] .find { inset: auto 0 100%; height: max(48px, clamp(44px, 11cqh, 96px)); }
  .find-field { flex: none; display: flex; align-items: center; width: 40%; height: 36px; border-radius: 18px; background: color-mix(in srgb, currentColor 13%, transparent); }
  .find-field input { flex: 1; min-width: 0; height: 100%; padding: 0 0 0 14px; border: 0; outline: 0; background: none; color: inherit; font: 16px system-ui, sans-serif; caret-color: var(--keyboard-accent, currentColor); }
  .find-field input::placeholder { color: inherit; opacity: .65; }
  .find-field button { flex: none; width: 36px; height: 36px; font-size: 20px; line-height: 1; opacity: .8; touch-action: manipulation; }
  .find[data-done] .find-field input { opacity: .55; }
  .find-results { flex: 1; min-width: 0; display: flex; height: 100%; overflow: auto hidden; overscroll-behavior: contain; touch-action: pan-x; scrollbar-width: none; }
  .find-results .emoji-cell { flex: none; width: 42px; }
  .find-results .emoji-note { padding: 11px 8px; white-space: nowrap; }
  .emoji-said { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .deck[data-layer="emoji"] .words, .deck[data-layer="search"] .words { visibility: hidden; }
  @media (hover: hover) and (pointer: fine) { .emoji-cell:hover { background: color-mix(in srgb, currentColor 8%, transparent) !important; } }
  @media (prefers-reduced-motion: reduce) { .emoji-cell { transition: none; } }
`;

export function createEmojiPanel(deck, { onPick, onClose, memory } = {}) {
  let saved = null;
  try { saved = memory?.load(); } catch { /* An unreadable memory starts empty. */ }
  let recent = Array.isArray(saved?.recent) ? saved.recent.filter(char => typeof char === 'string').slice(0, keptRecents) : [];
  let tone = skinTones.includes(saved?.tone) ? saved.tone : '';
  let data = null, sections = [], columns = 8, tray = null, found = [];

  const make = (tag, className, props = {}) => Object.assign(document.createElement(tag), { className, ...props });
  const grid = make('div', 'emoji-grid'), tabs = make('div', 'emoji-tabs'), panel = make('div', 'emoji', { hidden: true });
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'Emoji categories');
  panel.append(tabs, grid);
  const find = make('div', 'find', { hidden: true });
  find.innerHTML = `<div class="find-field"><input type="text" inputmode="none" enterkeyhint="done" placeholder="Search" aria-label="Search emoji"
    autocomplete="off" autocapitalize="off" spellcheck="false"><button type="button" aria-label="Close emoji search">×</button></div>
    <div class="find-results" role="group" aria-label="Matching emoji"></div><span class="emoji-said" role="status"></span>`;
  const field = find.querySelector('input'), results = find.querySelector('.find-results'), said = find.querySelector('.emoji-said');
  deck.append(panel, find);

  const plain = char => char.replace(/[\u{1F3FB}-\u{1F3FF}]/gu, '');
  const entryFor = char => data?.byChar.get(char) ?? data?.byChar.get(plain(char));
  function cell(char, entry, tones = entry?.tones) {
    const button = make('button', 'emoji-cell', { type: 'button', textContent: char, tabIndex: -1 });
    button.setAttribute('aria-label', entry?.name ?? char);
    if (tones) button.dataset.tones = entry.char;
    return button;
  }
  const cells = list => list.map(entry => cell(entry.tones ? withTone(entry.char, tone) : entry.char, entry));
  const remember = () => { try { memory?.save({ recent, tone }); } catch { /* It still works for now. */ } };

  function pick(button) {
    const char = button.textContent;
    if (button.closest('.emoji-tones')) {
      tone = skinTones[button.dataset.tone];
      for (const other of deck.querySelectorAll('.emoji-grid section:not([data-recent]) [data-tones], .find-results [data-tones]'))
        other.textContent = withTone(other.dataset.tones, tone);
      closeTray();
    }
    // The recent row keeps its order while it is on screen, so a second tap lands on the same emoji.
    recent = [char, ...recent.filter(other => other !== char)].slice(0, keptRecents);
    remember();
    onPick(char);
  }
  function closeTray() { tray?.remove(); tray = null; }
  function openTray(button) {
    closeTray();
    const base = button.dataset.tones, box = button.getBoundingClientRect(), frame = deck.getBoundingClientRect();
    tray = make('div', 'emoji-tones');
    tray.setAttribute('role', 'group');
    tray.setAttribute('aria-label', 'Skin tones');
    tray.append(...skinTones.map((each, index) => {
      const option = cell(withTone(base, each), null, false);
      option.dataset.tone = index;
      option.tabIndex = 0;
      option.setAttribute('aria-label', toneNames[index]);
      return option;
    }));
    deck.append(tray);
    const left = box.left - frame.left + box.width / 2 - tray.offsetWidth / 2;
    tray.style.left = `${Math.max(4, Math.min(frame.width - tray.offsetWidth - 4, left))}px`;
    tray.style.top = `${box.top - frame.top - tray.offsetHeight - 4}px`;
  }

  /* Taps on emoji. The browser only makes clicks for one finger at a time, so quick thumbs are read
     from the pointers. A scroll cancels its pointer, and a tap that stops a fling picks nothing. */
  const presses = new Map();
  let scrolledAt = -Infinity, handled = null;
  const letGo = press => { clearTimeout(press.timer); presses.delete(press.pointer); delete press.button.dataset.down; };
  deck.addEventListener('pointerdown', event => {
    if (tray && !event.target.closest('.emoji-tones')) closeTray();
    if (event.target.closest('.emoji-tabs, .find-field button')) event.preventDefault(); // The caret stays where it is.
    const button = event.target.closest('.emoji-cell');
    handled = null;
    if (!button || event.button !== 0) return;
    event.preventDefault();
    if (event.timeStamp - scrolledAt < 90) { handled = button; return; }
    const press = { button, pointer: event.pointerId, x: event.clientX, y: event.clientY };
    button.dataset.down = '';
    presses.set(event.pointerId, press);
    if (button.dataset.tones) press.timer = setTimeout(() => { letGo(press); handled = button; openTray(button); }, holdForTones);
  });
  deck.addEventListener('pointermove', event => {
    const press = presses.get(event.pointerId);
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) { letGo(press); handled = press.button; }
  });
  deck.addEventListener('pointerup', event => {
    const press = presses.get(event.pointerId);
    if (!press) return;
    letGo(press);
    handled = press.button;
    pick(press.button);
  });
  deck.addEventListener('pointercancel', event => { const press = presses.get(event.pointerId); if (press) letGo(press); });
  deck.addEventListener('contextmenu', event => { if (event.target.closest('.emoji-cell')) event.preventDefault(); });
  // What is left is a keyboard or a screen reader.
  deck.addEventListener('click', event => {
    const button = event.target.closest('.emoji-cell');
    if (button && button !== handled) pick(button);
    handled = null;
  });
  find.querySelector('.find-field button').addEventListener('click', () => onClose());
  results.addEventListener('scroll', event => { scrolledAt = event.timeStamp; }, { passive: true });

  function sizeSections() {
    columns = Math.max(6, Math.floor(grid.clientWidth / 42)) || 8;
    grid.style.setProperty('--columns', columns);
    for (const { node, list } of sections) node.style.height = `${Math.ceil(list.length / columns) * 42 + 12}px`;
  }
  /** Fill the sections in and near view. A thousand buttons at once would stall a phone. */
  function fill(all = false) {
    const top = grid.scrollTop, room = grid.clientHeight;
    let current = 0, y = 0;
    sections.forEach((section, index) => {
      const height = Math.ceil(section.list.length / columns) * 42 + 12;
      if (y <= top + 21) current = index;
      if (!section.filled && (all || (y < top + room * 3 && y + height > top - room))) {
        section.filled = true;
        section.node.append(...section.make());
      }
      y += height;
    });
    sections.forEach(({ tab }, index) => index === current ? tab.setAttribute('aria-current', 'true') : tab.removeAttribute('aria-current'));
  }
  grid.addEventListener('scroll', event => { scrolledAt = event.timeStamp; closeTray(); fill(); }, { passive: true });
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', '0 0 20 20');
    use.setAttribute('class', 'icon');
    use.setAttribute('href', `#${{ Recent: 'clock', Smileys: 'smile' }[name] ?? name.toLowerCase()}`);
    svg.append(use);
    return svg;
  }
  function build() {
    const lists = data.groups.filter(group => group.emoji.length).map(group => ({ name: group.name, list: group.emoji, make: () => cells(group.emoji) }));
    const shown = recent.filter(entryFor);
    if (shown.length) lists.unshift({ name: 'Recent', list: shown, make: () => shown.map(char => cell(char, entryFor(char))) });
    sections = lists.map(section => {
      const node = make('section', ''), tab = make('button', '', { type: 'button', title: section.name });
      node.setAttribute('role', 'group');
      node.setAttribute('aria-label', section.name);
      node.toggleAttribute('data-recent', section.name === 'Recent');
      tab.setAttribute('aria-label', section.name);
      tab.append(icon(section.name));
      tab.addEventListener('click', () => {
        closeTray();
        grid.scrollTop = sections.slice(0, sections.indexOf(made)).reduce((sum, { list }) => sum + Math.ceil(list.length / columns) * 42 + 12, 0);
        fill();
      });
      const made = { ...section, node, tab, filled: false };
      return made;
    });
    tabs.replaceChildren(...sections.map(section => section.tab));
    grid.replaceChildren(...sections.map(section => section.node));
    sizeSections();
    grid.scrollTop = 0;
    fill();
    const first = grid.querySelector('button');
    if (first) first.tabIndex = 0;
  }
  // One Tab stop, then arrow keys.
  grid.addEventListener('keydown', event => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
    if (!step || !event.target.matches('.emoji-cell')) return;
    event.preventDefault();
    fill(true);
    const all = [...grid.querySelectorAll('.emoji-cell')], next = all[all.indexOf(event.target) + step];
    if (!next) return;
    event.target.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  });

  async function withData(place, then) {
    if (data) return then();
    if (!place.childElementCount) place.append(make('p', 'emoji-note', { textContent: 'Loading emoji…' }));
    try { data = await loadEmoji(); } catch {
      const again = make('button', 'emoji-note', { type: 'button', textContent: 'Couldn’t load emoji. Try again' });
      again.addEventListener('click', () => { place.replaceChildren(); void withData(place, then); });
      place.replaceChildren(again);
      return;
    }
    then();
  }
  function showResults() {
    if (find.hidden) return;
    const query = field.value.trim();
    const common = () => [...new Set([...recent, ...starters])].filter(entryFor).slice(0, 24);
    found = query ? cells(data.search(query, recent.map(plain)).slice(0, 60)) : common().map(char => cell(char, entryFor(char)));
    for (const button of found) button.tabIndex = 0;
    results.replaceChildren(...(found.length ? found : [make('p', 'emoji-note', { textContent: 'No match' })]));
    results.scrollLeft = 0;
    said.textContent = query ? `${found.length || 'No'} matching emoji` : '';
  }
  field.addEventListener('input', () => { field.scrollLeft = field.scrollWidth; void withData(results, showResults); });
  new ResizeObserver(() => { if (!panel.hidden && data) { sizeSections(); fill(); } }).observe(grid);

  function layer(name) {
    closeTray();
    panel.hidden = name !== 'emoji';
    find.hidden = name !== 'search';
    if (name) deck.dataset.layer = name; else delete deck.dataset.layer;
  }
  return {
    field,
    get searching() { return !find.hidden; },
    showGrid() { layer('emoji'); void withData(grid, () => { if (!panel.hidden) build(); }); },
    showSearch() {
      layer('search');
      find.removeAttribute('data-done');
      void withData(results, showResults);
    },
    /** Results stay for another tap after a pick, while the keys go back to the draft. */
    rest() { find.setAttribute('data-done', ''); },
    resume() { find.removeAttribute('data-done'); },
    hide() { layer(null); field.value = ''; results.replaceChildren(); },
    finds: query => Boolean(data?.search(query).length),
    pickFirst() { const button = field.value.trim() && results.querySelector('.emoji-cell'); if (button) pick(button); return Boolean(button); },
  };
}
