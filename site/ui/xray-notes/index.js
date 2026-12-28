/* X-Ray notes: narration that lives in the X-Ray layer and points at a drawing.
 *
 *   import { bindXray, mountXrayNotes } from '../ui/xray-notes/index.js';
 *   const xray = bindXray({ button });            // Alt peeks, a tap of Alt or the button keeps it
 *   mountXrayNotes(figure, xray, { mode });       // figure holds .xn-stage and ol.xn-notes
 *   // styles: notes.css beside this file
 *
 * Each note is `<li data-for="some-id">`. The id names an element inside the figure: an SVG
 * mark or an HTML row. With X-Ray off the notes stay in the page for screen readers but are
 * visually hidden, so the drawing reads on its own. With X-Ray on:
 *   wide figure   notes sit in the margin level with what they point at, joined by a leader
 *   narrow figure notes follow the drawing as a numbered list; the numbers sit on the marks
 * The page owns the words, the drawing and the layout around it.
 */

const NS = 'http://www.w3.org/2000/svg';

/** off → peek (Alt held) → kept (Alt tapped or button pressed). State lives on <html data-xray>. */
export function bindXray({ root = document.documentElement, button, holdMs = 260 } = {}) {
  const listeners = new Set();
  let state = 'off', altAt = 0, alone = false, before = 'off';
  const set = next => {
    if (next === state) return;
    state = next;
    root.dataset.xray = state;
    if (button) button.setAttribute('aria-pressed', String(state === 'kept'));
    listeners.forEach(fn => fn(state));
  };
  root.dataset.xray = state;
  button?.addEventListener('click', () => set(state === 'kept' ? 'off' : 'kept'));
  addEventListener('keydown', e => {
    if (e.key !== 'Alt') { alone = false; return; }
    if (e.repeat) return;
    e.preventDefault();
    altAt = performance.now(); alone = true; before = state;
    if (state === 'off') set('peek');
  });
  addEventListener('keyup', e => {
    if (e.key !== 'Alt') return;
    e.preventDefault();
    const tap = alone && performance.now() - altAt < holdMs;
    if (tap) set(before === 'kept' ? 'off' : 'kept');
    else if (state === 'peek') set('off');
  });
  addEventListener('blur', () => { if (state === 'peek') set('off'); });
  return { get state() { return state; }, set, on: fn => listeners.add(fn) };
}

export function mountXrayNotes(figure, xray, { wideAt = 860, gap = 10, mode = 'auto' } = {}) {
  const stage = figure.querySelector('.xn-stage');
  const notes = [...figure.querySelectorAll('.xn-notes > li[data-for]')];
  const overlay = document.createElementNS(NS, 'svg');
  overlay.setAttribute('class', 'xn-leaders');
  overlay.setAttribute('aria-hidden', 'true');
  figure.append(overlay);
  const anchorOf = li => figure.querySelector(`#${CSS.escape(li.dataset.for)}`);

  notes.forEach((li, i) => {
    li.style.setProperty('--n', `"${i + 1}"`);
    li.dataset.n = i + 1;
    const lit = on => {
      anchorOf(li)?.classList.toggle('xn-lit', on);
      overlay.querySelector(`[data-n="${i + 1}"]`)?.classList.toggle('xn-lit', on);
    };
    li.tabIndex = 0;
    li.addEventListener('pointerenter', () => lit(true));
    li.addEventListener('pointerleave', () => lit(false));
    li.addEventListener('focus', () => lit(true));
    li.addEventListener('blur', () => lit(false));
  });

  const layout = () => {
    const on = xray.state !== 'off';
    // mode: 'auto' picks by width; 'margin' and 'list' force a layout (labs compare them).
    const wide = mode === 'margin' || (mode === 'auto' && figure.clientWidth >= wideAt);
    figure.classList.toggle('xn-wide', wide);
    overlay.replaceChildren();
    figure.style.minHeight = '';
    notes.forEach(li => { li.style.top = ''; });
    if (!on) return;
    const box = figure.getBoundingClientRect();
    overlay.setAttribute('width', box.width);
    overlay.setAttribute('height', Math.max(box.height, figure.scrollHeight));
    const placed = notes.map(li => {
      const a = anchorOf(li);
      if (!a) return null;
      // An HTML row can name the mark its badge belongs on (data-mark), e.g. its dot in the graph.
      const mark = a.dataset.mark && figure.querySelector(`#${CSS.escape(a.dataset.mark)}`);
      const r = a.getBoundingClientRect();
      const isSvg = a instanceof SVGElement;
      const x = isSvg ? r.left + r.width / 2 : Math.min(r.right, stage.getBoundingClientRect().right);
      const m = mark?.getBoundingClientRect();
      return { li, a, isSvg, x: x - box.left, y: r.top + r.height / 2 - box.top, r, m };
    }).filter(Boolean);

    // Margin notes: level with their anchor, pushed down so they never overlap.
    if (wide) {
      let floor = 0;
      [...placed].sort((p, q) => p.y - q.y).forEach(p => {
        const top = Math.max(p.y - 12, floor);
        p.li.style.top = `${top}px`;
        p.ny = top + 10;
        floor = top + p.li.offsetHeight + gap;
      });
      figure.style.minHeight = `${Math.max(stage.offsetHeight, floor)}px`;
      overlay.setAttribute('height', figure.offsetHeight);
    }

    placed.forEach(p => {
      const n = p.li.dataset.n;
      const g = document.createElementNS(NS, 'g');
      g.dataset.n = n;
      overlay.append(g);
      // Badge on the mark: top-right of an SVG mark, at the row's start for an HTML row.
      const on = p.m || (p.isSvg && p.r);
      const bx = on ? on.right - box.left + 5 : p.r.left - box.left - 12;
      const by = on ? on.top - box.top - 3 : p.y - 6;
      const c = document.createElementNS(NS, 'circle');
      Object.entries({ cx: bx, cy: by, r: 7, class: 'xn-badge' }).forEach(([k, v]) => c.setAttribute(k, v));
      const t = document.createElementNS(NS, 'text');
      Object.entries({ x: bx, y: by + 3.2, class: 'xn-badge-n', 'text-anchor': 'middle' }).forEach(([k, v]) => t.setAttribute(k, v));
      t.textContent = n;
      g.append(c, t);
      if (!wide) return;
      const col = p.li.parentElement.getBoundingClientRect();
      const nx = col.left - box.left - 6;
      p.ny += col.top - box.top;
      const sx = p.isSvg ? bx + 7 : p.x;
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('class', 'xn-leader');
      path.setAttribute('pathLength', '1');
      path.setAttribute('d', `M ${sx} ${p.isSvg ? by : p.y} H ${Math.max(sx + 8, nx - 18)} L ${nx} ${p.ny}`);
      g.prepend(path);
    });
  };

  xray.on(() => requestAnimationFrame(layout));
  new ResizeObserver(() => requestAnimationFrame(layout)).observe(figure);
  figure.addEventListener('tm:render', () => requestAnimationFrame(layout));
  layout();
  return { layout, setMode(next) { mode = next; requestAnimationFrame(layout); } };
}
