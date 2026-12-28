/* Thread map: draws agent threads as a git-log-style graph.
 *
 *   import { renderThreadMap, renderAtlas } from '../ui/thread-map/index.js';
 *   renderThreadMap(host, roots);   // roots: [{ k, title, kind, project, provider, at, items, user, switches, children }]
 *   renderAtlas(svg, atlas);        // atlas: { lanes, rows, anchors } — one dot per thread over time
 *
 * Ink rules (same as the showcase): blue is the person's ink, graphite is the app's.
 *   filled blue dot   a thread I typed in myself
 *   hollow dot        a thread only agents talked in
 *   solid edge        an agent launched a new top-level thread (t3_thread_launch)
 *   dashed 3 5 edge   a delegated child task (delegate_task)
 *   dotted edge       a fork
 *   double tick       the edge crosses into another repository
 *   extra ring        the thread switched model provider mid-way
 * Styles: thread-map.css beside this file.
 * The host owns the words around it. Each row is a real list item with id `tm-<k>`,
 * so notes and links can point at a node.
 */

const NS = 'http://www.w3.org/2000/svg';
const el = (parent, name, attrs = {}, text) => {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
};
const when = iso => iso ? new Date(iso).toLocaleString('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
const dotR = items => Math.min(8, 3 + Math.sqrt(items || 0) / 5);

/** Git-log layout for a forest. Re-renders on resize so the subagent combs wrap to fit. */
export function renderThreadMap(host, roots, { rowH = 44, colW = 20, combGap = 15 } = {}) {
  host.classList.add('tm');
  const svg = el(host, 'svg', { class: 'tm-graph', 'aria-hidden': 'true' });
  const list = document.createElement('ol');
  list.className = 'tm-rows';
  host.append(list);

  // 1. Order rows (pre-order, by time) and give each branch its own column.
  const rows = [];
  let maxCol = 0;
  const place = (n, col, parent) => {
    const item = { type: 'node', n, col, parent };
    rows.push(item);
    const kids = [...n.children].sort((a, b) => (a.at || '').localeCompare(b.at || ''));
    const leaves = kids.filter(c => c.kind === 'subagent' && !c.children.length);
    const rest = kids.filter(c => !leaves.includes(c));
    if (leaves.length) rows.push({ type: 'comb', parent: item, kids: leaves });
    rest.forEach((c, i) => place(c, i === 0 ? col : (maxCol = maxCol + 1), item));
  };
  roots.forEach(r => place(r, 0, null));
  const graphW = (maxCol + 1) * colW + 14;

  const draw = () => {
    svg.replaceChildren();
    list.replaceChildren();
    const width = host.clientWidth || 600;
    const labelX = graphW + 6;
    const perLine = Math.max(4, Math.floor((width - labelX - 12) / combGap));
    let y = 0;
    for (const r of rows) {
      r.y = y;
      if (r.type === 'comb') {
        r.lines = Math.ceil(r.kids.length / perLine);
        r.h = r.lines * combGap + 26;
      } else r.h = rowH;
      y += r.h;
    }
    svg.setAttribute('width', width);
    svg.setAttribute('height', y);
    svg.setAttribute('viewBox', `0 0 ${width} ${y}`);
    host.style.height = `${y}px`;
    const cx = col => 10 + col * colW;
    const edges = el(svg, 'g', { class: 'tm-edges' });
    const dots = el(svg, 'g', { class: 'tm-dots' });

    for (const r of rows) {
      if (r.type === 'comb') {
        const p = r.parent, px = cx(p.col), py = p.y + rowH / 2;
        r.kids.forEach((n, i) => {
          const x = labelX + 6 + (i % perLine) * combGap, yy = r.y + 10 + Math.floor(i / perLine) * combGap;
          el(edges, 'path', { class: 'tm-edge is-subagent', 'data-of': p.n.k, d: `M ${px} ${py} C ${px} ${yy}, ${x - 40} ${yy}, ${x} ${yy}` });
          const g = el(dots, 'g', { class: 'tm-dot', 'data-k': n.k, transform: `translate(${x} ${yy})` });
          el(g, 'circle', { r: Math.min(4.5, 2 + Math.sqrt(n.items || 0) / 8), class: n.user ? 'is-mine' : '' });
          el(g, 'title', {}, `${n.title} · ${n.provider} · ${n.items} items`);
        });
        const li = document.createElement('li');
        li.className = 'tm-row tm-comb';
        li.id = `tm-${r.parent.n.k}-children`;
        li.style.top = `${r.y + r.lines * combGap + 4}px`;
        li.style.left = `${labelX}px`;
        const providers = [...new Set(r.kids.map(k => k.provider))].join(', ');
        li.innerHTML = `<span class="tm-meta">${r.kids.length} delegated child tasks · ${providers}</span>`;
        list.append(li);
        continue;
      }
      const { n, col, parent } = r;
      const x = cx(col), yy = r.y + rowH / 2;
      if (parent) {
        const px = cx(parent.col), py = parent.y + rowH / 2;
        const d = px === x ? `M ${px} ${py} V ${yy}` : `M ${px} ${py} C ${px} ${py + 14}, ${x} ${py + 6}, ${x} ${py + 22} V ${yy}`;
        el(edges, 'path', { class: `tm-edge is-${n.kind}`, 'data-of': n.k, d });
        if (n.project !== parent.n.project) {
          const my = (px === x ? (py + yy) / 2 : py + 22 + (yy - py - 22) / 2);
          el(edges, 'path', { class: 'tm-cross', d: `M ${x - 5} ${my + 1} l 10 -5 M ${x - 5} ${my + 5} l 10 -5` });
        }
      }
      const g = el(dots, 'g', { class: 'tm-dot', 'data-k': n.k, id: `tm-dot-${n.k}`, transform: `translate(${x} ${yy})` });
      const rr = dotR(n.items);
      n.switches.slice(0, 3).forEach((_, i) => el(g, 'circle', { class: 'tm-switch', r: rr + 3 + i * 2.5 }));
      el(g, 'circle', { r: rr, class: n.user ? 'is-mine' : '' });

      const li = document.createElement('li');
      li.className = 'tm-row';
      li.id = `tm-${n.k}`;
      li.dataset.k = n.k;
      li.dataset.mark = `tm-dot-${n.k}`;
      li.style.top = `${r.y}px`;
      li.style.left = `${labelX}px`;
      li.style.height = `${rowH}px`;
      const how = n.kind === 'launch' ? 'launched by an agent' : n.kind === 'subagent' ? 'delegated by an agent' : n.kind === 'fork' ? 'forked' : 'started by me';
      const bits = [when(n.at), n.provider];
      if (!parent || n.project !== parent.n.project) bits.push(n.project);
      if (n.switches.length) bits.push(n.switches.map(([a, b]) => `${a}→${b}`).join(' '));
      if (n.items) bits.push(`${n.items} items`);
      li.innerHTML = `<span class="tm-title"></span><span class="tm-meta"></span><span class="sr-only"></span>`;
      li.children[0].textContent = n.title;
      li.children[0].title = n.title;
      li.children[1].textContent = bits.join(' · ');
      li.children[2].textContent = `, ${how}${n.user ? ', and I typed in it' : ''}.`;
      list.append(li);
    }
  };

  // Hovering a row or dot lights its line back to the root.
  const parentOf = new Map();
  rows.forEach(r => { if (r.type === 'node' && r.parent) parentOf.set(r.n.k, r.parent.n.k); });
  const light = k => {
    host.querySelectorAll('.is-lit').forEach(x => x.classList.remove('is-lit'));
    for (let at = k; at; at = parentOf.get(at)) {
      host.querySelectorAll(`[data-k="${at}"], .tm-edge[data-of="${at}"]`).forEach(x => x.classList.add('is-lit'));
    }
  };
  host.addEventListener('pointerover', e => { const t = e.target.closest('[data-k]'); if (t) light(t.dataset.k); });
  host.addEventListener('pointerleave', () => light(null));

  draw();
  let last = host.clientWidth;
  new ResizeObserver(() => { if (host.clientWidth !== last) { last = host.clientWidth; draw(); host.dispatchEvent(new Event('tm:render')); } }).observe(host);
  return { redraw: draw, light };
}

/** Every thread as one dot: x is when it started, y is its repository. */
export function renderAtlas(svg, { lanes, rows, anchors = {} }, { width = 760, laneH = 30 } = {}) {
  const left = 112, right = 14, top = 10, bottom = 26;
  const height = top + lanes.length * laneH + bottom;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  const maxD = Math.max(...rows.map(r => r[0])) || 1;
  const X = d => left + d / maxD * (width - left - right);
  // Deterministic jitter inside a lane so same-hour threads don't sit on each other.
  const Y = (lane, i) => top + lane * laneH + laneH / 2 + ((i * 7919) % 19 - 9) * .9;
  const grid = el(svg, 'g', { class: 'at-grid' });
  lanes.forEach((name, i) => {
    el(grid, 'line', { x1: left, x2: width - right, y1: top + i * laneH + laneH / 2, y2: top + i * laneH + laneH / 2 });
    el(grid, 'text', { x: left - 10, y: top + i * laneH + laneH / 2 + 3.5, 'text-anchor': 'end' }, name);
  });
  // Month ticks from the first thread's date.
  const start = new Date(anchors.startDate || '2026-10-13T00:00:00Z');
  for (let d = 0; d <= maxD; d++) {
    const day = new Date(start.getTime() + d * 864e5);
    if (day.getUTCDate() !== 1 && d !== 0) continue;
    const x = X(d);
    el(grid, 'line', { class: 'at-tick', x1: x, x2: x, y1: top, y2: height - bottom + 4 });
    el(grid, 'text', { x, y: height - 8, 'text-anchor': d ? 'middle' : 'start' }, day.toLocaleString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }));
  }
  const pts = rows.map((r, i) => [X(r[0]), Y(r[1], i)]);
  const edges = el(svg, 'g', { class: 'at-edges' });
  rows.forEach((r, i) => {
    if (r[4] < 0) return;
    const [x1, y1] = pts[r[4]], [x2, y2] = pts[i];
    const lift = Math.min(40, Math.abs(x2 - x1) * .5 + Math.abs(y2 - y1) * .3 + 6);
    el(edges, 'path', { class: `at-edge is-${r[3]}`, d: `M ${x1} ${y1} Q ${(x1 + x2) / 2} ${Math.min(y1, y2) - lift} ${x2} ${y2}` });
  });
  const dots = el(svg, 'g', { class: 'at-dots' });
  const named = Object.fromEntries(Object.entries(anchors).map(([k, v]) => [v, k]));
  const kinds = { R: 'started by hand', L: 'launched by an agent', S: 'delegated child task', F: 'fork' };
  rows.forEach((r, i) => {
    const [x, y] = pts[i];
    const c = el(dots, 'circle', { cx: x, cy: y, r: Math.min(5, 1.6 + Math.sqrt(r[5]) / 9), class: r[6] > 0 ? 'is-mine' : '' });
    if (named[i]) c.id = `atlas-${named[i]}`;
    el(c, 'title', {}, `${lanes[r[1]]} · ${kinds[r[3]]} · ${r[5]} items${r[6] ? ` · ${r[6]} messages from me` : ''}`);
  });
  return { pointOf: i => pts[i] };
}
