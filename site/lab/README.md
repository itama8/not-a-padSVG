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

## Making SVG components: what we take from the sources

The case: [Josh Comeau](https://www.joshwcomeau.com/), [nan.fyi](https://nan.fyi/svg-paths),
[Bartosz Ciechanowski](https://ciechanow.ski/curves-and-surfaces/),
[Bret Victor](https://worrydream.com/ExplorableExplanations/), and
[Emil Kowalski](https://emilkowal.ski/ui/great-animations) all make SVG that
people handle, not just look at. These are the habits worth keeping when we
build a component here. [`along-a-path.html`](along-a-path.html) and
[`site/ui/path-follow/`](../ui/path-follow/index.js) put them to work.

1. **Move the thing itself.** Drag the dog, the chart marker, or the knob,
   not a slider beside it. Tapping anywhere on the path jumps there. (Bret
   Victor, nan.fyi)
2. **Show where you have been.** The path draws in behind the rider with
   `pathLength="1"` and `stroke-dasharray`, the same trick the tile pens use.
   (Josh Comeau)
3. **Follow the hand exactly, then settle.** While dragging, the rider sits
   on the nearest point to your finger. On release or a key press, it eases
   onto the nearest step in 180 ms with ease-out, and can be interrupted.
   (Emil Kowalski)
4. **Snap to what means something.** Chart steps are the data points (`stops`),
   not even slices of the line. A loop stops at its ends instead of wrapping.
5. **Keep a native control underneath.** A visually hidden `<input type=range>`
   holds the value. It gives focus, arrow keys, Home/End, and the screen
   reader sentence (`valueText`), with no custom key handling. A focus ring
   on the rider shows where the keys go. (Matches `AGENTS.md`.)
6. **Use one colour for one meaning.** Blue is what the person has put in:
   their walk, their chosen day, and their savings. Graphite is the
   structure. (Ciechanowski)
7. **Add whimsy where it is earned, and keep it small.** Paw prints pop in
   with a slight overshoot as the dog passes. The home tick draws only on
   arrival. Reduced motion keeps the result and drops the travel. (Josh
   Comeau)
8. **Keep the artwork swappable.** The component moves whatever `rider` you
   give it along whatever `track` you give it. The host decides what a value
   means and what to draw around it.

Gotcha found while building it: Chrome ignores CSS `touch-action` on shapes
inside an SVG, so a touch drag gets cancelled by scrolling. The follower
cancels scrolling only for touches that start on the rider or the track, so
the rest of the drawing still scrolls the page.

Candidates for next: a price or budget chart with two riders for a range;
a route map where the rider turns to face along the road (`orient`); and a
timeline that scrubs a tile's motion. Other ideas from the same sources are a
"boop" hover that springs back after about 150 ms, and `linear()` spring
easings generated from stiffness and damping.
