"""Write site/ui/phone-keyboard/emoji.txt from Unicode's emoji order and CLDR's English search words.

    python3 -I scripts/make-emoji-list.py FOLDER > site/ui/phone-keyboard/emoji.txt

FOLDER holds four downloads:
    emoji-test.txt   https://unicode.org/Public/emoji/latest/emoji-test.txt
    ann.json         annotations/en/annotations.json in cldr-json's cldr-annotations-full
    annd.json        annotationsDerived/en/annotations.json in cldr-annotations-derived-full
    unicode-license.txt  https://www.unicode.org/license.txt
"""

import json
import re
import sys
from pathlib import Path

folder = Path(sys.argv[1])
read = lambda name: (folder / name).read_text(encoding="utf-8")
notes = {
    **json.loads(read("ann.json"))["annotations"]["annotations"],
    **json.loads(read("annd.json"))["annotationsDerived"]["annotations"],
}
labels = {
    "Smileys & Emotion": "Smileys", "People & Body": "People", "Animals & Nature": "Nature",
    "Food & Drink": "Food", "Travel & Places": "Travel",
}
tones = [chr(code) for code in range(0x1F3FB, 0x1F400)]
line_shape = re.compile(r"^([0-9A-F ]+?)\s*; fully-qualified\s*# \S+ E([\d.]+) (.+)$")

rows, group = [], None
for line in read("emoji-test.txt").splitlines():
    if line.startswith("# group: "):
        group = line[9:]
    elif match := line_shape.match(line):
        char = "".join(chr(int(code, 16)) for code in match[1].split())
        rows.append((group, char, match[2], match[3]))

# Skin tones are left out of the list. An emoji is marked "t" when colouring every person in it
# the same, which is what the keyboard does, gives an emoji that exists.
listed = {char for _, char, _, _ in rows}
bases = {char[0] for char in listed if len(char) > 1 and char[1] in tones}


def toned(char, tone):
    return re.sub("([" + "".join(bases) + "])\ufe0f?", lambda found: found[1] + tone, char)


print("# Emoji in keyboard order, with search words. Tab separated: emoji, name, search words, then")
print("# t for one that takes a skin tone and the Emoji version for those from 13.0 on.")
print("# Made by scripts/make-emoji-list.py from Unicode emoji-test.txt and CLDR English annotations.")
print("# Changed: skin tones and repeated words left out; some group names shortened.")
print("#")
for line in read("unicode-license.txt").strip().splitlines():
    print(f"# {line}".rstrip() if line.strip() else "#")
group = None
for row_group, char, version, name in rows:
    if any(tone in char for tone in tones):
        continue
    if row_group != group:
        group = row_group
        print(f"@ {labels.get(group, group)}")
    note = notes.get(char) or notes.get(char.replace("\ufe0f", "")) or {}
    seen = set(re.findall(r"[a-z0-9]+", name.lower()))
    words = []
    for word in re.findall(r"[a-z0-9]+", " ".join(note.get("default", [])).lower()):
        if word not in seen:
            seen.add(word)
            words.append(word)
    takes = toned(char, tones[0]) != char and all(toned(char, tone) in listed for tone in tones)
    marks = ("t" if takes else "") + (version if float(version) >= 13 else "")
    print("\t".join([char, name, " ".join(words), marks]).rstrip("\t"))
