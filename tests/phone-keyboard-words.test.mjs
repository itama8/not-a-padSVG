import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createWords, createSwipe } from '../site/ui/phone-keyboard/swipe.js';
import { createTyped, createSuggestions, withOwn } from '../site/ui/phone-keyboard/suggest.js';
import { createLearner, reorder } from '../site/ui/phone-keyboard/learn.js';

const words = createWords(await readFile(new URL('../site/ui/phone-keyboard/english.txt', import.meta.url), 'utf8'));
const centres = {};
for (const [row, letters, indent] of [[0, 'qwertyuiop', 0], [1, 'asdfghjkl', .5], [2, 'zxcvbnm', 1.5]])
  [...letters].forEach((letter, i) => { centres[letter] = [i + indent, row * 1.45]; });

test('swipes through the letters read as the word', () => {
  const swipe = createSwipe(words, centres);
  // Corners cut a little short of the key, as a moving thumb does.
  const path = word => [...word].flatMap((letter, i, all) => {
    const [x, y] = centres[letter], [px, py] = centres[all[i - 1] ?? letter];
    const end = i === 0 || i === all.length - 1 ? 0 : Math.min(.3, .4 / (Math.hypot(x - px, y - py) || 1));
    const to = [x + (px - x) * end, y + (py - y) * end];
    return [.33, .66, 1].map(t => [px + (to[0] - px) * t, py + (to[1] - py) * t]);
  });
  for (const word of ['the', 'check', 'press', 'slope', 'gradient', 'people', 'as', 'we'])
    assert.equal(swipe.read(path(word))[0].word, word);
  // Words from the person's own work beat commoner ones that run along the same line.
  assert.equal(swipe.read(path('pipes'))[0].word, 'press');
  const own = createSwipe(withOwn(words, ['manhole', 'pipes', 'Omakase']), centres);
  assert.equal(own.read(path('manhole'))[0].word, 'manhole');
  assert.equal(own.read(path('pipes'))[0].word, 'pipes');
  assert.equal(own.read(path('omakase'))[0].word, 'Omakase');
  assert.deepEqual(swipe.read([[0, 0]]), []);
});

test('tapped letters suggest the word meant, or the one being typed', () => {
  const typed = createTyped(words, centres);
  const guesses = text => typed.read(text, 3).map(entry => entry.word);
  for (const [slip, word] of [['teh', 'the'], ['hwllo', 'hello'], ['gradiet', 'gradient'], ['dont', "don't"], ['peolpe', 'people'], ['gradi', 'gradient']])
    assert.ok(guesses(slip).includes(word), `${slip}: ${guesses(slip)}`);
  assert.equal(guesses('pipe')[0], 'pipe');
});

test('learning favours words kept, picked and used after the same word, and survives a reload', () => {
  let saved = null;
  const learner = createLearner({ save: profile => { saved = JSON.parse(JSON.stringify(profile)); } });
  const found = [{ word: 'tablet', score: 5 }, { word: 'table', score: 4.4 }];
  const best = (from, previous) => reorder(found, from, previous)[0].word;
  assert.equal(best(learner, 'pipe'), 'tablet');
  learner.note({ word: 'tablet', words: ['tablet'], outcome: 'removed' });
  assert.equal(saved, null, 'a word taken back teaches nothing');
  learner.note({ word: 'table', words: ['tablet', 'table'], previous: 'pipe', outcome: 'picked' });
  assert.equal(best(learner, 'pipe'), 'table');
  assert.equal(best(createLearner({ load: () => saved }), 'pipe'), 'table');
  learner.on = false;
  assert.equal(best(learner, 'pipe'), 'tablet');
});

test('a word missing from the list is offered after two uses', async () => {
  const suggest = createSuggestions('the 200\nchart 120\n', [], createLearner());
  await suggest.ready;
  suggest.layout(centres);
  suggest.note({ word: 'Chainmap', words: [], outcome: 'typed' });
  assert.ok(!suggest.typed('chainm').includes('Chainmap'));
  suggest.note({ word: 'Chainmap', words: [], outcome: 'typed' });
  assert.equal(suggest.typed('chainm')[0], 'Chainmap');
});

test('a word spelled out after a swipe is taken back can be swiped next time', async () => {
  const suggest = createSuggestions('the 200\nlocalist 45\n', [], createLearner());
  await suggest.ready;
  suggest.layout(centres);
  const path = [...'localhost'].map(letter => centres[letter]);
  assert.equal(suggest.swipe(path)[0], 'localist');
  suggest.note({ word: 'localist', words: ['localist'], outcome: 'removed' });
  suggest.note({ word: 'localhost', words: [], outcome: 'typed' });
  assert.equal(suggest.swipe(path)[0], 'localhost');
});
