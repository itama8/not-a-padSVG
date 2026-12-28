/* Learns from the words a person keeps, picks and takes back.
 *
 *   const learner = createLearner({ load, save, record });
 *
 * `load()` returns the last saved profile or null, `save(profile)` keeps it, and `record(event)`
 * receives each finished word with its swipe, for tuning later. All three belong to the host,
 * so this file never decides where someone's words go.
 */
const limits = { words: 6000, pairs: 12000, swaps: 2000 };
export const learnWeights = { used: .5, usedMost: 1.6, after: 1.1, afterMost: 3, swap: 1, swapMost: 3 };

export function createLearner({ load = () => null, save = () => {}, record = () => {}, weights = learnWeights } = {}) {
  const words = new Map(), pairs = new Map(), swaps = new Map();
  let on = true, takenBack = false;
  const listeners = new Set();
  function restore(profile) {
    for (const [name, map] of [['words', words], ['pairs', pairs], ['swaps', swaps]])
      for (const [key, value] of profile?.[name] ?? []) map.set(key, value);
    for (const listener of listeners) listener();
  }
  restore(load());
  // Newest last, so trimming drops what has gone unused longest.
  function count(map, key, most, extra) {
    const seen = (map.get(key)?.[0] ?? 0) + 1;
    map.delete(key);
    map.set(key, [seen, extra]);
    if (map.size > most) map.delete(map.keys().next().value);
    return seen;
  }
  const grow = (seen, by, most) => seen ? Math.min(most, by * Math.log2(1 + seen)) : 0;
  return {
    get on() { return on; },
    set on(value) { on = value; },
    restore,
    onRestore(listener) { listeners.add(listener); },
    /** How much to raise each candidate, given the word before and what it is up against. */
    lift(word, previous, rivals) {
      if (!on) return 0;
      const key = word.toLowerCase();
      let raise = grow(words.get(key)?.[0], weights.used, weights.usedMost);
      if (previous) raise += grow(pairs.get(`${previous} ${key}`)?.[0], weights.after, weights.afterMost);
      let swap = 0;
      for (const rival of rivals) swap = Math.max(swap, swaps.get(`${rival.toLowerCase()} ${key}`)?.[0] ?? 0);
      return raise + Math.min(weights.swapMost, swap * weights.swap);
    },
    /** Words used at least twice, with the spelling last used. */
    known: () => [...words].filter(([, [seen]]) => seen > 1).map(([key, [, form]]) => form ?? key),
    /** A finished word. `outcome` is kept, picked (from the row), removed or typed. Returns the word if it is newly known. */
    note(event) {
      if (!on) return null;
      record(event);
      // Spelling a word out after taking a swipe back means the swipe could not find it. Once is enough.
      const spelled = takenBack && event.outcome === 'typed';
      takenBack = event.outcome === 'removed';
      if (takenBack) return null;
      const key = event.word.toLowerCase(), before = words.get(key)?.[0] ?? 0;
      let seen = count(words, key, limits.words, event.word);
      if (spelled && seen < 2) seen = count(words, key, limits.words, event.word);
      if (event.previous) count(pairs, `${event.previous} ${key}`, limits.pairs);
      if (event.outcome === 'picked') count(swaps, `${event.words[0].toLowerCase()} ${key}`, limits.swaps);
      save({ words: [...words], pairs: [...pairs], swaps: [...swaps] });
      return before < 2 && seen > 1 ? event.word : null;
    },
  };
}

/** The candidates in the order this person would want them. */
export function reorder(found, learner, previous) {
  if (!learner?.on) return found;
  const rivals = found.slice(0, 3).map(entry => entry.word);
  return found.map(entry => ({ ...entry, score: entry.score + learner.lift(entry.word, previous, rivals) }))
    .sort((a, b) => b.score - a.score);
}
