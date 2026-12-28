"""Build one SVG per phone keyboard page from the shared artwork and layouts.json.

Run without arguments to write the files, or with --check to fail if they are stale.
Styles and shared icons come from site/reference/phone-keyboard.svg. A keyboard's own
fields are its letters page; each entry in its "pages" overrides them for one more file.
"""

import argparse
import json
from pathlib import Path
import re
import sys
import unicodedata
from xml.sax.saxutils import escape


ROOT = Path(__file__).resolve().parents[1] / "site/reference"
OUT = ROOT / "phone-keyboards"
WIDTH = 400

# Icons the original artwork does not have, on the same 20-unit grid.
ICONS = {
    "grid": '<rect x="3" y="3" width="5" height="5" rx="1"/><rect x="12" y="3" width="5" height="5" rx="1"/>'
            '<rect x="3" y="12" width="5" height="5" rx="1"/><rect x="12" y="12" width="5" height="5" rx="1"/>',
    "gear": '<circle cx="10" cy="10" r="2.5"/><circle cx="10" cy="10" r="5.5"/>'
            '<path d="M10 2v2.5m0 11V18M2 10h2.5m11 0H18M4.3 4.3l1.8 1.8m7.8 7.8 1.8 1.8m0-11.4-1.8 1.8m-7.8 7.8-1.8 1.8"/>',
    "undo": '<path d="M6.5 4 3 7.5 6.5 11M3 7.5h9a4 4 0 0 1 0 8H7"/>',
    "clipboard": '<rect x="4" y="4" width="12" height="13.5" rx="2"/><path d="M7.5 2.5h5v3h-5ZM7.5 9.5h5m-5 3.5h5"/>',
    "sparkle": '<path d="M8.5 5Q9 10.5 14.5 11 9 11.5 8.5 17 8 11.5 2.5 11 8 10.5 8.5 5ZM15.5 2v4m-2-2h4"/>',
    "translate": '<path d="M2.5 5h8M6.5 3v2m2.5 0q-1 4-6 6.500M4.500 7.500q1.500 2.500 4 3.500M9.500 17l3.750-8.500L17 17m-6.250-2.750h5"/>',
    "more": '<path d="M4 10h.1m5.900 0h.1m5.900 0h.1"/>',
    "expand": '<path d="m6 8 4-4 4 4m-8 4 4 4 4-4"/>',
    "chevron": '<path d="m4 7.500 6 6 6-6"/>',
    "globe": '<circle cx="10" cy="10" r="7.5"/><ellipse cx="10" cy="10" rx="3.500" ry="7.500"/><path d="M2.500 10h15"/>',
    "search": '<circle cx="8.5" cy="8.5" r="5"/><path d="m12.500 12.500 4.500 4.500"/>',
    "left": '<path d="m12.500 4-6 6 6 6"/>',
    "back": '<path d="M16.500 10h-13m5-5-5 5 5 5"/>',
    "forward": '<path d="M3.500 10h13m-5-5 5 5-5 5"/>',
    "plus": '<path d="M10 3.500v13M3.500 10h13"/>',
    "keyboard": '<rect x="2" y="4.500" width="16" height="11" rx="2"/><path d="M5.500 8h.1m2.900 0h.1m2.900 0h.1m2.900 0h.1M7 12h6"/>',
    "clock": '<circle cx="10" cy="10" r="7.500"/><path d="M10 5.500V10l3 2"/>',
    "person": '<circle cx="10" cy="6" r="3"/><path d="M4 17q0-6 6-6t6 6"/>',
    "animal": '<circle cx="5" cy="5" r="2.200"/><circle cx="15" cy="5" r="2.200"/><circle cx="10" cy="11" r="6.500"/>'
              '<path d="M7.800 9.500h.1m4.200 0h.1M8.500 13q1.500 1.300 3 0"/>',
    "food": '<path d="M5 7h10l-1.200 10H6.200ZM3.500 7h13M10 7l1.500-5"/>',
    "ball": '<circle cx="10" cy="10" r="7.500"/><path d="M10 2.500v15M2.500 10h15"/>',
    "travel": '<path d="M3 14.500v-4L5 5.500h10l2 5v4ZM3 10.500h14M5.500 14.500V17m9-2.500V17"/>',
    "house": '<path d="m3 9.500 7-6.500 7 6.500M5 8v9h10V8"/>',
    "object": '<path d="M7.500 14q0-2-1.500-3.500a5 5 0 1 1 8 0Q12.500 12 12.500 14Zm.500 3h4"/>',
    "trophy": '<path d="M6 3h8v5a4 4 0 0 1-8 0ZM6 4.500H3q0 4 3.500 4.500M14 4.500h3q0 4-3.500 4.500M10 12v4m-3.500 1h7"/>',
    "marks": '<rect x="3" y="3" width="14" height="14" rx="2"/><path d="M7.500 6.500v4m0 3v.1M11 8q0-1.500 1.500-1.500T14 8q0 1-1.500 2v.700m0 2.800v.1"/>',
    "heart": '<path d="M10 16.500Q3 11.500 3 7.500a3.500 3.500 0 0 1 7-1 3.500 3.500 0 0 1 7 1q0 4-7 9Z"/>',
    "flag": '<path d="M5 17.500V3.500q3-1.500 5.500 0t5.500 0v7q-3 1.500-5.500 0T5 10.500"/>',
    "sticker": '<path d="M17 11.500V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h6.500ZM11.500 17v-3.500a2 2 0 0 1 2-2H17"/>',
}
SHARED = ("mic", "smile", "shift", "backspace", "return")


def n(value):
    return f"{round(value, 2):g}"


def mark_key(char):
    """The data-key of a symbol key: Digit1, Comma, Period, or the Unicode name, as in DollarSign."""
    if char in "0123456789":
        return f"Digit{char}"
    if char == ".":
        return "Period"
    return "".join(word.title() for word in re.split(r"[ -]", unicodedata.name(char)))


def scoped_style(source):
    """The original stylesheet, limited to these SVGs so inlining one cannot restyle a page."""
    def scope(match):
        parts = [part.strip() for part in match[2].split(",")]
        scoped = ["svg[data-keyboard]" if part == "svg" else f"[data-keyboard] {part}" for part in parts]
        return f"{match[1]}{', '.join(scoped)} {{"
    style = re.search(r"<style>\n(.*?)\n  </style>", source, re.S)[1]
    style = re.sub(r"^(\s*)([^@{}\n;]+?) \{", scope, style, flags=re.M)
    # rows that stay touch targets but have no visible key shape
    return style + """
    [data-keyboard] .hint { text-anchor: middle; }
    [data-keyboard] .flat .key-outline { stroke-opacity: 0; }
    [data-keyboard] .selected .key-outline { fill: currentColor; fill-opacity: .14; stroke-opacity: .38; }
    [data-keyboard] .start { text-anchor: start; }
    [data-keyboard] .heading { fill: currentColor; font-size: 11px; opacity: .7; }
    [data-keyboard] .pair { font-size: 11px; }
    [data-keyboard] .emoji text { font-family: "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif; text-anchor: middle; }"""


def build(keyboard, source):
    scale = WIDTH / keyboard["width"]
    height = keyboard["height"] * scale
    name, corner, centered = keyboard["id"], keyboard["corner"] * scale, keyboard["hints"] == "center"
    page = keyboard.get("page")
    kid = f"{name}-{page}" if page else name
    used, body, seen = set(), [], {}

    def unique(key):
        """Two keys can type the same mark; the later one gets a number."""
        seen[key] = seen.get(key, 0) + 1
        return key if seen[key] == 1 else f"{key}{seen[key]}"

    def icon(glyph, cx, cy, size):
        used.add(glyph)
        return (f'<use class="icon" href="#{kid}-{glyph}" x="{n(cx - size / 2)}" y="{n(cy - size / 2)}" '
                f'width="{n(size)}" height="{n(size)}"/>')

    def cap(key, x, y, w, h, *, text=None, glyph=None, hint=None, hint_icon=None, utility=True,
            flat=False, rounded=False, selected=False, size=20):
        key = unique(key)
        cx, has_hint = x + w / 2, hint or hint_icon
        middle = y + h * (.64 if centered and has_hint else .5)
        classes = " ".join(name for name, on in
                           (("utility", utility), ("return", key == "Enter"), ("flat", flat), ("selected", selected)) if on)
        radius = min(w, h) / 2 if rounded else corner
        lines = [f'<g data-key="{key}"' + (f' class="{classes}">' if classes else ">"),
                 f'  <rect class="key-outline" x="{n(x)}" y="{n(y)}" width="{n(w)}" height="{n(h)}" rx="{n(radius)}"/>']
        if glyph:
            lines.append("  " + icon(glyph, x + h / 2 if text else cx, middle, size))
        if glyph and text:
            lines.append(f'  <text class="key-legend start" x="{n(x + h / 2 + size * .8)}" y="{n(middle + 4.5)}">{escape(text)}</text>')
        elif text and "\n" in text:
            for line, dy in zip(text.split("\n"), (-2, 9)):
                lines.append(f'  <text class="key-legend pair" x="{n(cx)}" y="{n(middle + dy)}">{escape(line)}</text>')
        elif text:
            lines.append(f'  <text class="key-legend" x="{n(cx)}" y="{n(middle + (4.5 if utility else 7))}">{escape(text)}</text>')
        if hint and centered:
            lines.append(f'  <text class="alternate hint" x="{n(cx)}" y="{n(y + h * .28)}">{escape(hint)}</text>')
        elif hint:
            lines.append(f'  <text class="alternate" x="{n(x + w - 4)}" y="{n(y + 10)}">{escape(hint)}</text>')
        if hint_icon:
            lines.append("  " + icon(hint_icon, cx, y + h * .22, 11))
        body.extend("    " + line for line in lines + ["</g>"])

    strip = keyboard["strip"]
    if strip:
        sy = strip["y"] * scale
        body.append('  <g class="suggestions" aria-hidden="true">')
        for x, glyph in strip.get("icons", []):
            if "ring" in strip and glyph != "more":
                body.append(f'    <circle class="divider" cx="{n(x * scale)}" cy="{n(sy)}" r="{n(strip["ring"] * scale)}"/>')
            body.append("    " + icon(glyph, x * scale, sy, 18))
        for x, word in strip.get("words", []):
            body.append(f'    <text x="{n(x * scale)}" y="{n(sy + 4.5)}">{escape(word)}</text>')
        for x, word in strip.get("small", []):
            body.append(f'    <text x="{n(x * scale)}" y="{n(strip["smallY"] * scale + 4)}">{escape(word)}</text>')
        if "dividers" in strip:
            body.append('    <path class="divider" d="' +
                        "".join(f"M{n(x * scale)} {n(sy - 10)}v20" for x in strip["dividers"]) + '"/>')
        body.append("  </g>")

    for x, y, text in keyboard.get("headings", []):
        body.append(f'  <text class="heading" x="{n(x * scale)}" y="{n(y * scale)}">{escape(text)}</text>')

    for row in keyboard["rows"]:
        y, h = row["y"] * scale, row["h"] * scale
        # Rows marked strip share the space above the keys with word suggestions.
        body.append(f'  <g aria-label="{escape(row["label"])}"' + (' data-strip=""' if row.get("strip") else "") + ">")
        for item in row["keys"]:
            x, w = item["x"] * scale, item["w"] * scale
            run = item.get("letters") or item.get("digits")
            if "emoji" in item:
                size = item["size"] * scale
                for index, char in enumerate(item["emoji"].split()):
                    left = x + index * item["pitch"] * scale
                    key = unique("Emoji" + "_".join(f"{ord(c):X}" for c in char if c != "\ufe0f"))
                    body.extend([
                        f'    <g data-key="{key}" class="emoji flat">',
                        f'      <rect class="key-outline" x="{n(left)}" y="{n(y)}" width="{n(w)}" height="{n(h)}" rx="{n(corner)}"/>',
                        f'      <text x="{n(left + w / 2)}" y="{n(y + h / 2 + size * .35)}" font-size="{n(size)}">{char}</text>',
                        "    </g>"])
            elif "marks" in item:
                for index, char in enumerate(item["marks"]):
                    cap(mark_key(char), x + index * item["pitch"] * scale, y, w, h, utility=False, text=char)
            elif run:
                hints = item.get("hints", "")
                if hints and len(hints) != len(run):
                    raise SystemExit(f"{kid}: {len(hints)} hints for {len(run)} keys in {row['label']}")
                for index, char in enumerate(run):
                    cap(f"Digit{char}" if "digits" in item else f"Key{char.upper()}",
                        x + index * item["pitch"] * scale, y, w, h, utility=False,
                        text=char.upper() if keyboard.get("caps") else char,
                        hint=hints[index] if hints else None)
            else:
                cap(item["key"], x, y, w, h, text=item.get("text"), glyph=item.get("icon"),
                    hint=item.get("hint"), hint_icon=item.get("hintIcon"), flat=item.get("flat", False),
                    rounded=item.get("round", False), selected=item.get("selected", False),
                    size=item["size"] * scale if "size" in item else 20)
        body.append("  </g>")

    symbols = []
    for glyph in sorted(used):
        shapes = (re.search(rf'<symbol id="{glyph}" viewBox="0 0 20 20">\s*(.*?)\s*</symbol>', source, re.S)[1]
                  if glyph in SHARED else ICONS[glyph])
        shapes = re.sub(r">\s+<", "><", shapes)
        symbols.append(f'    <symbol id="{kid}-{glyph}" viewBox="0 0 20 20">{shapes}</symbol>')
    newline = "\n"
    label = keyboard.get("title", "Letters")
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDTH} {n(height)}" role="img" aria-labelledby="{kid}-title {kid}-description" data-keyboard="{name}" data-page="{page or 'letters'}">
  <!-- Generated by scripts/build-phone-keyboards.py from layouts.json. Edit those, not this file. -->
  <title id="{kid}-title">{escape(keyboard["name"])}: {escape(label)}</title>
  <desc id="{kid}-description">{escape(keyboard["summary"])} {escape(keyboard["version"])}.</desc>
  <style>
{scoped_style(source)}
  </style>
  <defs>
{newline.join(symbols)}
  </defs>
  <rect class="board-outline" x="1" y="1" width="{WIDTH - 2}" height="{n(height - 2)}" rx="12"/>
{newline.join(body)}
</svg>
"""


def pages(keyboards):
    """Each keyboard's letters page, then its other pages with the keyboard's fields filled in."""
    for keyboard in keyboards:
        yield keyboard
        for page in keyboard.get("pages", []):
            yield {**keyboard, **page}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true", help="exit 1 if a file is missing or stale")
    args = parser.parse_args()
    source = (ROOT / "phone-keyboard.svg").read_text(encoding="utf-8")
    stale = []
    for keyboard in pages(json.loads((OUT / "layouts.json").read_text(encoding="utf-8"))["keyboards"]):
        suffix = f"-{keyboard['page']}" if "page" in keyboard else ""
        path, svg = OUT / f"{keyboard['id']}{suffix}.svg", build(keyboard, source)
        if args.check:
            if not path.exists() or path.read_text(encoding="utf-8") != svg:
                stale.append(path.name)
        else:
            path.write_text(svg, encoding="utf-8")
    if stale:
        sys.exit(f"Stale: {', '.join(stale)}. Run python3 scripts/build-phone-keyboards.py")


if __name__ == "__main__":
    main()
