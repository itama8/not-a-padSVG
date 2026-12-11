/* Path follower: drag a piece of SVG artwork along any path.
 *
 * The host owns the artwork, layout, and meaning. This owns the motion:
 *   - a native <input type="range"> is the control. It holds the value, takes
 *     focus and arrow keys, and carries the accessible name and value text.
 *   - dragging the rider or the track moves the rider to the nearest point on
 *     the path, so the hand moves the thing itself (Bret Victor, nan.fyi).
 *   - an optional progress stroke draws the path in behind the rider with
 *     pathLength="1", the way the tile pens draw (Josh Comeau).
 *   - while dragging, the rider follows the hand exactly. On release, and on
 *     keyboard steps, it settles onto the input's step in 180 ms with ease-out
 *     (Emil Kowalski). Reduced motion jumps straight there.
 *
 *   import { mountPathFollower } from '../ui/path-follow/index.js';
 *   const follower = mountPathFollower({ track, rider, input, progress, onFrame });
 *
 * Steps are linear between input.min and input.max unless `stops` lists the
 * fraction of the path's length for each step (a chart's data points).
 */

const SETTLE_MS = 180;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const easeOut = t => 1 - (1 - t) ** 3;

/**
 * @param {Object} options
 * @param {SVGPathElement} options.track       the geometry the rider follows
 * @param {SVGGraphicsElement} options.rider   artwork moved with a transform; draw it around 0,0
 * @param {HTMLInputElement} options.input     the semantic control
 * @param {SVGPathElement} [options.progress]  drawn in behind the rider; given the track's d and pathLength="1"
 * @param {Element[]} [options.hit]            extra drag targets, such as a wide invisible copy of the track
 * @param {number[]} [options.stops]           fraction of the length for each step value 0..n-1
 * @param {boolean} [options.orient]           turn the rider to face along the path
 * @param {boolean} [options.closed]           a loop: dragging stops at the seam instead of jumping across it
 * @param {(value: number) => string} [options.valueText]  read out by screen readers
 * @param {(frame: { fraction: number, value: number, point: DOMPoint, angle: number, dragging: boolean }) => void} [options.onFrame]
 */
export function mountPathFollower({
  track, rider, input, progress, hit = [], stops, orient = false, closed = false, valueText, onFrame,
}) {
  const length = track.getTotalLength();
  const min = stops ? 0 : Number(input.min || 0);
  const max = stops ? stops.length - 1 : Number(input.max || 100);
  if (stops) Object.assign(input, { min: 0, max: stops.length - 1, step: 1 });
  const step = Number(input.step) || 1;
  if (progress) {
    progress.setAttribute('d', track.getAttribute('d'));
    progress.setAttribute('pathLength', '1');
  }

  const fractionOf = value => stops ? stops[value] : (value - min) / (max - min);
  const valueOf = fraction => {
    if (stops) {
      let best = 0;
      stops.forEach((stop, i) => { if (Math.abs(stop - fraction) < Math.abs(stops[best] - fraction)) best = i; });
      return best;
    }
    const raw = min + fraction * (max - min);
    return Math.min(max, Math.max(min, Math.round((raw - min) / step) * step + min));
  };

  // Nearest point on the path: a coarse pass every ~2 units, then a narrowing search.
  const samples = Math.max(64, Math.ceil(length / 2));
  const table = Array.from({ length: samples + 1 }, (_, i) => {
    const p = track.getPointAtLength(length * i / samples);
    return [p.x, p.y];
  });
  const distance = (at, x, y) => {
    const p = track.getPointAtLength(at);
    return (p.x - x) ** 2 + (p.y - y) ** 2;
  };
  function nearest(x, y) {
    let best = 0, bestDistance = Infinity;
    table.forEach(([px, py], i) => {
      const d = (px - x) ** 2 + (py - y) ** 2;
      if (d < bestDistance) { best = i; bestDistance = d; }
    });
    let lo = Math.max(0, best - 1) * length / samples, hi = Math.min(samples, best + 1) * length / samples;
    for (let i = 0; i < 12; i++) {
      const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3;
      if (distance(a, x, y) < distance(b, x, y)) hi = b; else lo = a;
    }
    return (lo + hi) / 2 / length;
  }

  let fraction = fractionOf(Number(input.value));
  let drag = null, settle = 0;

  function render(f, dragging = false) {
    fraction = Math.min(1, Math.max(0, f));
    const at = fraction * length;
    const point = track.getPointAtLength(at);
    let angle = 0;
    if (orient) {
      const a = track.getPointAtLength(Math.max(0, at - .5)), b = track.getPointAtLength(Math.min(length, at + .5));
      angle = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    }
    rider.setAttribute('transform', `translate(${point.x} ${point.y})${orient ? ` rotate(${angle})` : ''}`);
    if (progress) {
      progress.style.strokeDasharray = `${fraction} 2`;
      progress.style.opacity = fraction > .001 ? '' : '0';
    }
    onFrame?.({ fraction, value: Number(input.value), point, angle, dragging });
  }

  function settleTo(target) {
    cancelAnimationFrame(settle);
    const from = fraction;
    if (reduceMotion.matches || Math.abs(target - from) < .0005) return render(target);
    const started = performance.now();
    const frame = now => {
      const t = Math.min(1, (now - started) / SETTLE_MS);
      render(from + (target - from) * easeOut(t));
      if (t < 1) settle = requestAnimationFrame(frame);
    };
    settle = requestAnimationFrame(frame);
  }

  function setValue(value, { announce = true } = {}) {
    const previous = input.value;
    input.value = value;
    input.setAttribute('aria-valuetext', valueText ? valueText(Number(input.value)) : input.value);
    if (announce && input.value !== previous) input.dispatchEvent(new Event('input', { bubbles: true }));
    return input.value !== previous;
  }

  function pointerFraction(event) {
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(track.getScreenCTM().inverse());
    let f = nearest(p.x, p.y);
    // On a loop, don't let the rider jump across the seam: hold it at the end it came from.
    if (closed && drag && Math.abs(f - fraction) > .5) f = fraction > .5 ? 1 : 0;
    return f;
  }

  const targets = [rider, ...hit];
  const down = event => {
    if (event.button !== 0 || drag) return;
    event.preventDefault();
    cancelAnimationFrame(settle);
    input.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, type: event.pointerType, target: event.currentTarget };
    move(event);
  };
  const move = event => {
    if (drag?.id !== event.pointerId) return;
    const f = pointerFraction(event);
    // Live value while dragging, so the host's labels and snaps track the hand.
    if (setValue(valueOf(f), { announce: false }) && drag.type !== 'mouse') navigator.vibrate?.(8);
    render(f, true);
  };
  const up = event => {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  // Chrome ignores CSS touch-action on shapes inside an SVG, so a touch drag would be
  // taken over by scrolling and cancelled. Cancel scrolling only for touches that start
  // on the rider or the track, so the rest of the drawing still scrolls the page.
  const holdTouch = event => event.preventDefault();
  for (const target of targets) {
    target.addEventListener('touchstart', holdTouch, { passive: false });
    target.addEventListener('pointerdown', down);
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }
  const onInput = () => {
    if (drag) return;
    input.setAttribute('aria-valuetext', valueText ? valueText(Number(input.value)) : input.value);
    settleTo(fractionOf(Number(input.value)));
  };
  input.addEventListener('input', onInput);

  setValue(input.value, { announce: false });
  render(fraction);

  return {
    length,
    /** Move to a step value, settling as if the keyboard had done it. */
    set(value) { if (setValue(value)) return; settleTo(fractionOf(Number(input.value))); },
    get fraction() { return fraction; },
    destroy() {
      cancelAnimationFrame(settle);
      input.removeEventListener('input', onInput);
      for (const target of targets) {
        target.removeEventListener('touchstart', holdTouch);
        target.removeEventListener('pointerdown', down);
        target.removeEventListener('pointermove', move);
        target.removeEventListener('pointerup', up);
        target.removeEventListener('pointercancel', up);
      }
    },
  };
}
