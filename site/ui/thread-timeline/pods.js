// Seeded outlines and the filter that joins each pod to its draft.
export function gummyFilter(id) {
  return `<filter id="${id}" x="-40%" y="-40%" width="180%" height="180%" color-interpolation-filters="sRGB">
    <feGaussianBlur in="SourceGraphic" stdDeviation="2.1" result="blur"/>
    <feColorMatrix in="blur" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 18 -7" result="goo"/>
    <feGaussianBlur in="goo" stdDeviation="1.7" result="dome"/>
    <feSpecularLighting in="dome" surfaceScale="4" specularConstant=".8" specularExponent="22" lighting-color="#ffffff" result="sheen">
      <feDistantLight azimuth="232" elevation="52"/>
    </feSpecularLighting>
    <feComposite in="sheen" in2="goo" operator="in" result="sheenIn"/>
    <feComposite in="goo" in2="sheenIn" operator="arithmetic" k1="0" k2="1" k3=".38" k4="0"/>
  </filter>`;
}

// A hand-drawn-feeling closed curve around an ellipse. The seed keeps each
// pod's shape stable across remounts, so every exchange has its own character.
function blobPath(cx, cy, rx, ry, seed) {
  const noise = n => { const v = Math.sin(n * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };
  const count = 7, points = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + noise(seed) * .8, reach = 1 + (noise(seed * 3 + i) - .5) * .26;
    points.push([cx + Math.cos(angle) * rx * reach, cy + Math.sin(angle) * ry * reach]);
  }
  const at = i => points[(i + count) % count];
  const n = v => v.toFixed(2);
  let d = `M${n(at(0)[0])} ${n(at(0)[1])}`;
  for (let i = 0; i < count; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${n(p1[0] + (p2[0] - p0[0]) / 6)} ${n(p1[1] + (p2[1] - p0[1]) / 6)} ${n(p2[0] - (p3[0] - p1[0]) / 6)} ${n(p2[1] - (p3[1] - p1[1]) / 6)} ${n(p2[0])} ${n(p2[1])}`;
  }
  return d + "Z";
}
export function podGraphic(document, withDraft, seed, filterId) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "timeline-pod"); svg.setAttribute("viewBox", "0 0 44 50");
  svg.setAttribute("width", "44"); svg.setAttribute("height", "50"); svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = '<g class="timeline-pod-all"><ellipse class="timeline-pod-glow timeline-glow-big" cx="22" cy="15" rx="13" ry="9.5"/>'
    + (withDraft ? '<ellipse class="timeline-pod-glow timeline-glow-small" cx="22" cy="28" rx="8.5" ry="6.5"/>' : "")
    + `<g class="timeline-pod-body" filter="url(#${filterId})"><path class="timeline-pod-big" d="${blobPath(22, 15, 13, 9.5, seed + 1)}"/>`
    + (withDraft ? `<path class="timeline-pod-small" d="${blobPath(22, 28, 8.5, 6.5, seed + 57)}"/>` : "") + '</g></g>';
  return svg;
}
