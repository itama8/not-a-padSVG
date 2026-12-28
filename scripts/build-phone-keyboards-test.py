"""Write the "Type on phone keyboards" lab as one HTML file that opens without a server.

    python3 scripts/build-phone-keyboards-test.py phone-keyboards-test.html
"""

import base64
import json
import re
import sys
from pathlib import Path


site = Path(__file__).resolve().parents[1] / "site"
ui = site / "ui/phone-keyboard"
art = site / "reference/phone-keyboards"


def read(path):
    return path.read_text(encoding="utf-8")


def once(source, old, new):
    if source.count(old) != 1:
        raise SystemExit(f"Expected this once in the lab page: {old}")
    return source.replace(old, new)


def script(value):
    """JSON that is safe inside a script element."""
    return json.dumps(value, ensure_ascii=False).replace("</", "<\\/").replace("<!--", "<\\u0021--")


layouts = []
for keyboard in json.loads(read(art / "layouts.json"))["keyboards"]:
    pages = {"letters": read(art / f"{keyboard['id']}.svg")}
    for page in keyboard.get("pages", []):
        pages[page["page"]] = read(art / f"{keyboard['id']}-{page['page']}.svg")
    layouts.append({"id": keyboard["id"], "name": keyboard["name"], "missing": keyboard.get("missing"), "pages": pages})

# Modules import each other by name here, because a data: URL has no folder to be relative to.
names = re.compile(r"(from\s+')\.[^']*?([\w-]+)\.js(?:\?[^']*)?(')")
modules = {path.stem: read(path) for path in [*ui.glob("*.js"), site / "lab/lab.js"]}
modules["layout"] = f"""const layouts = {json.dumps(layouts, ensure_ascii=False)};
export const phoneLayouts = async () => layouts;
export const loadPhoneLayout = async id => layouts.find(layout => layout.id === id);
"""
imports = {f"lab/{name}": "data:text/javascript;base64," + base64.b64encode(names.sub(r"\1lab/\2\3", source).encode()).decode()
           for name, source in modules.items()}

html = read(site / "lab/phone-keyboards-typing.html")
html = re.sub(r'  <p class="lab-crumbs">.*?</p>\n', "", html)
html = re.sub(r'    <nav aria-label="Labs">.*?</nav>\n', "", html)
html = once(html, '<link rel="stylesheet" href="./lab.css">', f"<style>{read(site / 'lab/lab.css')}</style>")
html = once(html, "fetch('../ui/phone-keyboard/english.txt')", "Promise.resolve(new Response(document.querySelector('#english').textContent))")
html = names.sub(r"\1lab/\2\3", html)
html = once(html, '  <script type="module">', f"""  <script type="text/plain" id="english">{read(ui / 'english.txt')}</script>
  <script type="importmap">{script({"imports": imports})}</script>
  <script type="module">""")
Path(sys.argv[1]).write_text(html, encoding="utf-8")
