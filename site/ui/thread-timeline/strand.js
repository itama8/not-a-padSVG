// One path is drawn twice, with a travelling gradient over the base stroke.
export function createStrand(document, id, filter) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "timeline-string");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `<defs>${filter}
    <linearGradient id="${id}" gradientUnits="userSpaceOnUse" y1="0" y2="0">
      <stop offset="0" stop-opacity="0"/><stop offset=".5"/><stop offset="1" stop-opacity="0"/>
    </linearGradient>
  </defs><path class="timeline-string-line"/><path class="timeline-string-glow" stroke="url(#${id})"/>`;

  const line = svg.querySelector(".timeline-string-line");
  const glow = svg.querySelector(".timeline-string-glow");
  const gradient = svg.querySelector("linearGradient");
  const view = document.defaultView;
  const reducedMotion = view.matchMedia("(prefers-reduced-motion: reduce)");
  let centers = [];
  let frame = 0;
  svg.dataset.motion = "none";
  svg.dataset.peak = "0";

  function draw(center, opacity, wave) {
    const start = centers[0] ?? 0;
    const end = centers.at(-1) ?? start;
    let path = `M${start} 0`;
    if (wave) {
      let peak = Number(svg.dataset.peak);
      for (let x = Math.max(start, center - 120); x <= Math.min(end, center + 120); x += 3) {
        const y = wave(x);
        peak = Math.max(peak, Math.abs(y));
        path += `L${x.toFixed(1)} ${y.toFixed(2)}`;
      }
      svg.dataset.peak = String(peak);
    }
    path += `L${end} 0`;
    line.setAttribute("d", path);
    glow.setAttribute("d", path);
    gradient.setAttribute("x1", center - 80);
    gradient.setAttribute("x2", center + 80);
    glow.style.opacity = opacity;
  }

  function stop() {
    view.cancelAnimationFrame(frame);
    frame = 0;
    svg.dataset.moving = "false";
    draw(centers[0] ?? 0, 0);
  }

  function measure(track, steps) {
    const left = track.getBoundingClientRect().left;
    centers = steps.map(step => {
      const box = step.getBoundingClientRect();
      return box.left - left + box.width / 2;
    });
    if (!frame) stop();
  }

  function play({ from, to, draft, replay = false }) {
    stop();
    const humpDuration = to === null ? 0 : 460;
    const rippleDuration = draft === null ? 0 : 640;
    svg.dataset.motion = humpDuration && rippleDuration ? "both" : humpDuration ? "exchange" : rippleDuration ? "note" : "none";
    svg.dataset.peak = "0";
    if (replay) svg.dataset.replays = String(Number(svg.dataset.replays ?? 0) + 1);
    if (reducedMotion.matches || !(humpDuration || rippleDuration)) return;
    svg.dataset.moving = "true";

    const began = view.performance.now();
    function tick(now) {
      const elapsed = now - began;
      if (elapsed >= humpDuration + rippleDuration) {
        stop();
        return;
      }
      if (elapsed < humpDuration) {
        const t = Math.max(0, elapsed / humpDuration);
        const eased = t * t * (3 - 2 * t);
        const destination = centers[to] ?? 0;
        const origin = centers[from] ?? destination;
        const center = origin + (destination - origin) * eased;
        const lift = Math.sin(Math.PI * t);
        draw(center, lift * .9, x => -6.5 * lift * Math.exp(-(((x - center) / 22) ** 2)));
      } else {
        const t = (elapsed - humpDuration) / rippleDuration;
        const center = centers[draft] ?? 0;
        const strength = Math.min(1, t / .1) * Math.exp(-3.4 * t) * (1 - t);
        const spread = 16 + 46 * t;
        draw(center, strength, x => {
          const distance = Math.abs(x - center);
          return 5 * strength * Math.exp(-((distance / spread) ** 2)) * Math.cos(2 * Math.PI * (distance / 44 - 2.1 * t));
        });
      }
      frame = view.requestAnimationFrame(tick);
    }
    frame = view.requestAnimationFrame(tick);
  }

  reducedMotion.addEventListener("change", stop);
  return {
    svg, measure, play,
    destroy() {
      stop();
      reducedMotion.removeEventListener("change", stop);
    },
  };
}
