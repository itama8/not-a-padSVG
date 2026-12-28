# not-a-padSVG

not-a-padSVG is my personal site and a workshop for building a composable SVG
UI library. It's a home for my writing, short updates, videos, tools, and
experiments.

The workshop is inspired by Pasquale Vitiello’s
[Plotter project](https://plotter.pasqualevitiello.com)
([source repository](https://github.com/pasqualevitiello/plotter)). Small,
self-contained experiments develop one interaction at a time. The notepad
and its X-Ray layer showcase that work. As experiments mature, their SVG
artwork, rendering, behavior, and component declarations become pieces we
can reuse across the site and in other apps.

Open the [development showcase](https://itama8.github.io/not-a-padSVG/dev/) and
press Alt on desktop or tap anywhere on touch screen device for X-Ray.
The [labs](https://itama8.github.io/not-a-padSVG/dev/lab/) compare tile artwork
and motion at two sizes, explore the scatter layout, and exercise typing,
motion, and clipboard interaction. The [touchprint lab](site/lab/touchprint.html)
tests a fingerprint mark for demo recordings. Each lab states what it tests,
what to try, and what good looks like; see [`site/lab/README.md`](site/lab/README.md)
for the shared shell and conventions.

The website lives in [`site/`](site/) and uses HTML, CSS, and JavaScript with no
build step. Serve it over HTTP to load its modules. From the repository root,
run `python3 -m http.server --bind 127.0.0.1 --directory site 8000` and open
`http://127.0.0.1:8000/`.

## How components become reusable

Each experiment starts in [the lab](site/lab/), where we try one interaction
in isolation. When another page needs it, we move the shared artwork,
rendering, and behavior into [the component library](site/ui/). The lab and
X-Ray can then import the same component, so improvements carry over to both.

The SVG artwork can be swapped independently. Native controls handle
activation, focus, and accessible names, and each page decides where and how
to use the component.

## Checks

Run `node --test tests/*.test.mjs` from the repository root with Node 22.18 or
later and Python 3.9 or later. The checks cover tile autoplay, keyboard typing,
and the standalone keyboard export.

## Branches

| Branch | What it is | Where it's live |
| --- | --- | --- |
| `dev` | Where new ideas get built | https://itama8.github.io/not-a-padSVG/dev/ |
| `main` | What the public sees | https://itama8.github.io/not-a-padSVG/ |

A push to either branch rebuilds and deploys both. Promote reviewed public site
changes to `main`. The tile and scatter labs live under `/dev/`.

`version.txt` on the live site shows which commit of each branch is deployed.

## Live click counter

Run the site and the counter together from the repository root:

```sh
npx --yes wrangler@4.166.0 dev
```

Open the local URL Wrangler prints in two tabs. Reveal X-Ray with the wordmark,
then press **I WANT THIS** repeatedly. The tapping tab counts each tap
immediately and sends them in 250 ms batches. Both tabs converge on the same
total over WebSocket. A reconnect in the same tab retries any unacknowledged
taps. The tab flushes queued taps when it goes into the background if the
connection is ready. Wrangler keeps the shared total in `.wrangler/`.

For public testing, deploy the Worker from an authenticated Cloudflare account
with `npx --yes wrangler@4.166.0 deploy`. Set the GitHub repository Actions
variable `WANT_COUNTER_SOCKET` to the deployed Worker's WebSocket URL, including
`/api/want`, and run **Build and deploy site**. Deploy Worker changes first when
publishing a site that uses batching. The updated Worker also serves earlier
site builds. GitHub Pages injects that URL
into any build that includes the counter. Both Pages builds share one total
when they use the same endpoint.
