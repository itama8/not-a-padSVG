# Lab conventions

The case: the old labs were four one-off pages. `tiles.html` was a 60KB file
with every SVG pasted twice (108px + 54px) and 300 lines of showcase CSS
copied into it, so adding a tile meant four coordinated edits. The keyboard
labs had 34px controls and no statement of what was under test. The scatter
lab's sliders had no explanation of what good looks like. Nothing linked the
labs together.

## The shape

- `lab.css` — one shell: breadcrumbs, header (`lab-head`, `lab-lede`),
  controls (`lab-controls` with 44px targets), status (`lab-status`), stage
  (`lab-stage`), cards (`lab-grid`, `lab-card`), index list (`lab-index`).
  Page-specific motion and artwork stay out of it.
- `lab.js` — shared helpers, no build step: `bindSchemeToggle`,
  `loopTiles`, `announce`, `loadPref`/`savePref`. Labs differ only in the
  controls their experiment needs.
- `index.html` — the lab directory. Every lab states what it tests, what to
  try, and what good looks like, in the page as well as in the index.
- `tiles.html` — data-driven: one `SECTIONS` array (title, blurb, one SVG
  string per card). The shell renders both sizes, the frame, replay-on-tap,
  and the loop. Budgeting, Pets Walks, Inventory, and AI Agents use declarations,
  artwork, and motion from `site/ui/`. The lab and showcase also share the base
  tile stylesheet. One-off concepts keep their SVG in the page until they earn
  a home in `site/ui/`.

## Rules for a new lab

1. Link `lab.css`; copy the crumb/head/lede/controls skeleton from the
   smallest matching lab.
2. Put controls for the experiment in `lab-controls` (global) or beside the
   section they affect (e.g. the currency picker lives in Budgeting).
   Every control keeps a real `<label>`, 44px minimum, and a hint line that
   says what good looks like.
3. Keep artwork swappable and activation on semantic buttons (per `AGENTS.md`).
   The page owns layout and orchestration; reusable pieces move to `site/ui/`.
4. Add the lab to `index.html` with the same three lines: tests / try / good.
5. Reusable behavior goes in `lab.js`; page-only motion stays in the page.

## Callers and assets affected

- `tiles.html` (rewritten, ~49KB → data + renderer; same artwork and motion),
  `scatter.html`, `keyboard.html`, `keyboard-motion.html` (shell + lede +
  44px controls; behavior unchanged).
- New: `lab.css`, `lab.js`, `index.html` (this README's proposal).
- Untouched: `scatter.js` (same control IDs), `site/ui/*`, `site/index.html`.

## Swipe typing: how it was tuned

The weights in `site/ui/phone-keyboard/swipe.js` come from real swipes, in the MIT-licensed
[FUTO swipe dataset](https://huggingface.co/datasets/futo-org/swipe.futo.org). The data is not in
this repository. Weights were chosen on the first 24 MB of `dev.jsonl` and checked on the first
24 MB of `test.jsonl`, which come from different people (58 in each).

On the 4,548 checked swipes, for words in our list and with no project words added, the first
guess was right 88.9% of the time and the word was in the first three 96.1%. Another 223 swipes
were of words we do not have, mostly names. The previous word is not used yet.

Do not tune on the checked set. Rerun both when a weight or the word list changes.

### Emoji and symbols

The case: emoji were 26 faces on the letter keys, and ± ≤ ≥ ² ³ Ø were missing.

- The grid covers the suggestions and three rows of keys, so the box keeps its height. The bottom row
  stays, with Search in it, and Backspace moves down to join it.
- Search has its own field. Keys, swipes, sliding on Space and Backspace all act on that field while it
  is open, and the draft keeps its text and caret. A swipe read as several possible words takes the first
  that finds an emoji. After a pick, the results stay for another tap and the keys go back to the draft.
- Words looked up are not learned or recorded.
- Emoji newer than the phone's font are left out, tested once per Emoji version.
- After a symbol such as ± or ≤, or a point after a digit, the numbers show. Other symbols return to letters.

The artwork for the categories, the Search key and the moved Backspace is in `phone-keyboard.svg`
(`data-emoji-only`, `data-emoji-drop`), used by every host of the keyboard.

### Learning from real use

`node scripts/lab-server.mjs` serves the site and prints where recordings go, a folder outside the
repository. Opening the lab with `?key=` and the key from that folder records each finished word
with its swipe, what was offered, and whether it was kept, corrected or taken back. Without the key
the lab learns only inside that browser. `node scripts/swipe-report.mjs` shows how often the first
guess was right and which words go wrong.

Recordings are what someone typed. Never commit them, and never tune only on one person's.
