/* Reads a swipe as words.
 *
 *   const words = createWords(text);                 // english.txt
 *   const swipe = createSwipe(words, centres);       // { a: [x, y], ... } in key widths
 *   swipe.read([[x, y], ...]);                       // [{ word, score }], best first
 *
 * A word is the line through its letters. Each plausible word is scored on four things:
 * how near the path passes to every letter in order, how closely the two lines run
 * together from end to end, how far the finger strays from the word, and how common it is. No DOM here, so it runs in tests.
 */
const A = 97;
const samples = 24;

export function createWords(text) {
  const entries = [];
  for (const line of text.split('\n')) {
    if (!line || line[0] === '#') continue;
    const space = line.lastIndexOf(' ');
    entries.push({ word: line.slice(0, space), common: Number(line.slice(space + 1)) });
  }
  return entries;
}

function resample(points, count) {
  const out = new Float32Array(count * 2);
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  let segment = 1, walked = 0;
  for (let n = 0; n < count; n++) {
    const target = total * n / (count - 1);
    let length = 0;
    while (segment < points.length) {
      length = Math.hypot(points[segment][0] - points[segment - 1][0], points[segment][1] - points[segment - 1][1]);
      if (walked + length >= target || segment === points.length - 1) break;
      walked += length; segment++;
    }
    const a = points[segment - 1] ?? points[0], b = points[segment] ?? a;
    const t = length ? Math.min(1, Math.max(0, (target - walked) / length)) : 0;
    out[n * 2] = a[0] + (b[0] - a[0]) * t;
    out[n * 2 + 1] = a[1] + (b[1] - a[1]) * t;
  }
  return { points: out, total };
}

// Tuned on real swipes: see site/lab/README.md.
export const swipeWeights = { reach: 2.1, letters: 1.3, along: .4, length: 1.8, common: .0475, ends: 1.4, tall: 1.15, stray: .8 };

export function createSwipe(entries, centres, weights = swipeWeights) {
  // Rows are further apart than columns, and thumbs are looser up and down than across.
  const flat = ([x, y]) => [x, y * weights.tall];
  const at = new Float32Array(52);
  for (let k = 0; k < 26; k++) [at[k * 2], at[k * 2 + 1]] = flat(centres[String.fromCharCode(A + k)]);
  // Words by first and last letter, so a swipe only meets words that start and end near it.
  const groups = Array.from({ length: 676 }, () => []);
  function add(word, common) {
    const letters = [];
    for (const char of word.toLowerCase()) {
      const k = char.charCodeAt(0) - A;
      if (k >= 0 && k < 26 && letters.at(-1) !== k) letters.push(k);
    }
    if (!letters.length) return;
    let length = 0;
    for (let i = 1; i < letters.length; i++) length += Math.hypot(at[letters[i] * 2] - at[letters[i - 1] * 2], at[letters[i] * 2 + 1] - at[letters[i - 1] * 2 + 1]);
    groups[letters[0] * 26 + letters.at(-1)].push({ word, common, letters: Uint8Array.from(letters), length, line: null });
  }
  for (const { word, common } of entries) add(word, common);

  const near = (x, y, reach) => {
    const found = [];
    for (let k = 0; k < 26; k++) {
      const d = Math.hypot(at[k * 2] - x, at[k * 2 + 1] - y);
      if (d <= reach) found.push([k, d * d]);
    }
    return found;
  };

  function read(points, count = 4) {
    if (points.length < 2) return [];
    const path = points.map(flat);
    let total = 0;
    for (let i = 1; i < path.length; i++) total += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
    const n = Math.min(72, Math.max(8, Math.ceil(total / .3)));
    const fine = resample(path, n).points, rough = resample(path, samples).points;
    const cost = new Float32Array(26 * n);
    for (let k = 0; k < 26; k++) for (let i = 0; i < n; i++) {
      const dx = fine[i * 2] - at[k * 2], dy = fine[i * 2 + 1] - at[k * 2 + 1];
      cost[k * n + i] = dx * dx + dy * dy;
    }
    const best = [], row = new Float32Array(n), pace = new Float32Array(64);
    const { letters: wl, along: wa, length: wn, common: wc, ends: we, reach, stray: ws } = weights;
    let floor = -Infinity;
    const keep = 60;
    for (const [first, d0] of near(path[0][0], path[0][1], reach)) for (const [last, d1] of near(path.at(-1)[0], path.at(-1)[1], reach)) {
      for (const entry of groups[first * 26 + last]) {
        const stretch = Math.log((total + .8) / (entry.length + .8));
        let score = entry.common * wc - wn * stretch * stretch - we * (d0 + d1);
        if (score <= floor) continue;
        // Each letter takes its nearest point on the path, in order.
        const { letters } = entry, m = letters.length;
        let sum = 0;
        if (m > 2) {
          let run = Infinity;
          for (let i = 0; i < n; i++) row[i] = run = Math.min(run, cost[letters[1] * n + i]);
          for (let j = 2; j < m - 1; j++) {
            const base = letters[j] * n;
            run = Infinity;
            for (let i = 0; i < n; i++) row[i] = run = Math.min(run, row[i] + cost[base + i]);
          }
          sum = row[n - 1];
        }
        score -= wl * sum;
        if (score <= floor) continue;
        const line = entry.line ??= resample(Array.from(letters, k => [at[k * 2], at[k * 2 + 1]]), samples).points;
        let gap = 0;
        for (let i = 0; i < samples * 2; i += 2) gap += (rough[i] - line[i]) ** 2 + (rough[i + 1] - line[i + 1]) ** 2;
        score -= wa * gap / samples * Math.sqrt(m);
        if (score <= floor) continue;
        best.push({ entry, score });
        if (best.length > keep * 2) { best.sort((a, b) => b.score - a.score); best.length = keep; floor = best[keep - 1].score; }
      }
    }
    // The slowest question goes only to the words still in the running.
    for (const found of best) {
      const { entry } = found, { letters } = entry;
      // Walk both lines together. Anywhere the finger went that this word has no reason to go,
      // or went in another order, such as doubling back, counts against it.
      const steps = Math.min(64, Math.max(2, Math.ceil(entry.length / .35)));
      const walk = entry.walk ??= resample(Array.from(letters, k => [at[k * 2], at[k * 2 + 1]]), steps).points;
      pace.fill(0);
      for (let i = 0; i < n; i++) {
        const x = fine[i * 2], y = fine[i * 2 + 1];
        let run = Infinity;
        for (let j = 0; j < steps; j++) {
          run = Math.min(run, pace[j]);
          pace[j] = run + (walk[j * 2] - x) ** 2 + (walk[j * 2 + 1] - y) ** 2;
        }
      }
      let stray = Infinity;
      for (let j = 0; j < steps; j++) stray = Math.min(stray, pace[j]);
      found.score -= ws * stray * .3;
    }
    return best.sort((a, b) => b.score - a.score).slice(0, count).map(({ entry, score }) => ({ word: entry.word, score }));
  }
  return { read, add };
}
