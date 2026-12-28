/* Word suggestions for the phone keyboard: pass createSuggestions(text) as its `suggest`.
 * `text` is english.txt or a promise of it. `own` holds words from the person's work, which would
 * otherwise lose to common ones: a swiped "pipes" reads as "press". Everything runs on the device.
 */
import { createWords, createSwipe } from './swipe.js';
import { reorder } from './learn.js';

export const typedWeights = { common: .045, slip: 1.1, wrong: 4, extra: 2.6, missing: 2.2, swapped: 1.8, unfinished: .5, left: .16 };

/** Words the tapped letters may have meant: neighbours hit, letters missed, doubled or swapped, or a word not finished yet. */
export function createTyped(entries, centres, weights = typedWeights) {
  const w = weights, slip = new Float32Array(676).fill(w.wrong);
  const letter = k => centres[String.fromCharCode(97 + k)];
  for (let a = 0; a < 26; a++) for (let b = 0; b < 26; b++)
    slip[a * 26 + b] = Math.min(w.wrong, w.slip * ((letter(a)[0] - letter(b)[0]) ** 2 + (letter(a)[1] - letter(b)[1]) ** 2));
  const plain = word => Uint8Array.from(word.toLowerCase().replace(/[^a-z]/g, ''), char => char.charCodeAt(0) - 97);
  const groups = Array.from({ length: 26 }, () => []);
  for (const { word, common } of entries) { const letters = plain(word); if (letters.length) groups[letters[0]].push({ word, common, letters }); }
  function read(text, count = 4) {
    const typed = plain(text), n = typed.length;
    if (!n) return [];
    const best = [];
    let floor = -Infinity, rows = [0, 1, 2].map(() => new Float32Array(n + 1));
    for (let first = 0; first < 26; first++) {
      if (slip[typed[0] * 26 + first] >= w.wrong && typed[1] !== first) continue;
      for (const { word, common, letters } of groups[first]) {
        const top = common * w.common;
        if (top <= floor) break; // Most common first, so nothing later can do better.
        if (letters.length < n - 2) continue;
        for (let i = 0; i <= n; i++) rows[1][i] = i * w.extra;
        let done = Infinity;
        const m = Math.min(letters.length, n + 2);
        for (let j = 1; j <= m; j++) {
          const [older, old, now] = rows;
          now[0] = j * w.missing;
          for (let i = 1; i <= n; i++) {
            let cost = Math.min(old[i - 1] + slip[typed[i - 1] * 26 + letters[j - 1]], old[i] + w.missing, now[i - 1] + w.extra);
            if (i > 1 && j > 1 && typed[i - 1] === letters[j - 2] && typed[i - 2] === letters[j - 1]) cost = Math.min(cost, older[i - 2] + w.swapped);
            now[i] = cost;
          }
          const left = letters.length - j;
          done = Math.min(done, now[n] + (left ? w.unfinished + left * w.left : 0));
          rows = [old, now, older];
        }
        const score = top - done;
        if (score <= floor) continue;
        best.push({ word, score });
        best.sort((a, b) => b.score - a.score);
        if (best.length > count) best.length = count;
        if (best.length === count) floor = best[count - 1].score;
      }
    }
    return best;
  }
  /** A new word, kept in order because reading stops at the first word too rare to win. */
  function add(word, common) {
    const letters = plain(word), group = groups[letters[0]];
    if (!letters.length || group.some(entry => entry.word === word)) return;
    const at = group.findIndex(entry => entry.common < common);
    group.splice(at < 0 ? group.length : at, 0, { word, common, letters });
  }
  return { read, add };
}

const ownCommon = 165;
const learnedCommon = 120;

/** Lifts known words and adds new ones, keeping the list in order. */
export function withOwn(entries, own) {
  const lift = new Map(own.map(word => [word.toLowerCase(), word]));
  const kept = entries.map(entry => {
    if (!lift.delete(entry.word.toLowerCase())) return entry;
    return { word: entry.word, common: Math.max(entry.common, ownCommon) };
  });
  for (const word of lift.values()) if (/^[A-Za-z']+$/.test(word)) kept.push({ word, common: ownCommon });
  return kept.sort((a, b) => b.common - a.common);
}

export function createSuggestions(text, own = [], learner = null) {
  let entries, listed, swipe, typed, shape;
  // Names and terms the list lacks. Two uses make a word worth offering.
  function teach(word) {
    if (!swipe || !word || word.length < 2 || !/^[A-Za-z']+$/.test(word) || listed.has(word.toLowerCase())) return;
    listed.add(word.toLowerCase());
    swipe.add(word, learnedCommon);
    typed.add(word, learnedCommon);
  }
  const teachAll = () => learner?.known().forEach(teach);
  learner?.onRestore(teachAll);
  const ready = Promise.resolve(text).then(value => { entries = withOwn(createWords(value), own); });
  return {
    ready,
    /** Letter centres in key widths. Cheap to repeat; only a new shape rebuilds the index. */
    layout(centres) {
      const next = Object.values(centres).flat().map(n => Math.round(n * 20)).join();
      if (!entries || next === shape) return;
      shape = next;
      swipe = createSwipe(entries, centres);
      typed = createTyped(entries, centres);
      listed = new Set(entries.map(entry => entry.word.toLowerCase()));
      teachAll();
    },
    get usable() { return Boolean(swipe); },
    swipe: (points, previous, count = 3) => reorder(swipe.read(points, 12), learner, previous).slice(0, count).map(entry => entry.word),
    typed: (word, previous) => reorder(typed.read(word, 8), learner, previous).slice(0, 3).map(entry => entry.word),
    /** Tell the learner how a word turned out. */
    note(event) { teach(learner?.note(event)); },
  };
}
