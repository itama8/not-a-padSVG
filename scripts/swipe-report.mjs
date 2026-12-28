/* How well the keyboard reads recorded swipes, and which words it gets wrong.
 *
 *   node scripts/swipe-report.mjs
 *
 * Replays every swipe that ended in a known word, with the current weights and no learning.
 */
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createWords, createSwipe } from '../site/ui/phone-keyboard/swipe.js';

const data = process.env.LAB_DATA ?? join(homedir(), '.local/share/sushi-keyboard');
const events = (await readFile(join(data, 'swipes.jsonl'), 'utf8').catch(() => '')).split('\n').filter(Boolean).map(line => JSON.parse(line));
const swiped = events.filter(event => event.points), count = outcome => swiped.filter(event => event.outcome === outcome).length;
const percent = (part, whole) => whole ? `${(part / whole * 100).toFixed(1)}%` : 'none yet';
console.log(`${swiped.length} swipes: ${count('kept')} kept, ${count('picked')} corrected from the row, ${count('removed')} taken back. ${events.length - swiped.length} typed words.`);
console.log(`Right first time as used: ${percent(count('kept'), swiped.length)}`);
const words = createWords(await readFile(new URL('../site/ui/phone-keyboard/english.txt', import.meta.url), 'utf8'));
const centres = {};
for (const [row, letters, indent] of [[0, 'qwertyuiop', 0], [1, 'asdfghjkl', .5], [2, 'zxcvbnm', 1.5]])
  [...letters].forEach((letter, i) => { centres[letter] = [i + indent, row * 55 / 38]; });
const reader = createSwipe(words, centres), final = swiped.filter(event => event.outcome !== 'removed');
let first = 0;
for (const event of final) if (reader.read(event.points, 1)[0]?.word.toLowerCase() === event.word.toLowerCase()) first++;
console.log(`Replayed with today's weights, no learning or project words: ${percent(first, final.length)}`);
const wrong = new Map();
swiped.forEach((event, i) => {
  // What came straight after a word was taken back is usually what was meant.
  const meant = event.outcome === 'picked' ? event.word : event.outcome === 'removed' ? `(then ${swiped[i + 1]?.word ?? 'nothing'})` : null;
  if (meant) { const pair = `${event.words[0]} → ${meant}`; wrong.set(pair, (wrong.get(pair) ?? 0) + 1); }
});
for (const [pair, times] of [...wrong].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`${String(times).padStart(4)}  ${pair}`);
