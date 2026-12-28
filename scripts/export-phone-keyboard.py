"""Write the complete phone keyboard component as a single ES module."""

import json
from pathlib import Path


root = Path(__file__).resolve().parents[1] / "site"
keyboard = root / "ui/phone-keyboard"
module = (keyboard / "index.js").read_text(encoding="utf-8")
typing = (keyboard / "typing.js").read_text(encoding="utf-8")
caret = (keyboard / "caret.js").read_text(encoding="utf-8")
emoji = (keyboard / "emoji.js").read_text(encoding="utf-8")
emoji_list = (keyboard / "emoji.txt").read_text(encoding="utf-8")
svg = (root / "reference/phone-keyboard.svg").read_text(encoding="utf-8")


def replace_once(source, marker, replacement):
    if source.count(marker) != 1:
        raise SystemExit(f"Expected one keyboard export marker: {marker}")
    return source.replace(marker, replacement, 1)


typing = replace_once(typing, "export function createPhoneKeyboardTyping(", "function createPhoneKeyboardTyping(")
typing = replace_once(typing, "export const pageKeys =", "const pageKeys =")
typing = replace_once(typing, "export function wordStart(", "function wordStart(")
module = replace_once(module, "import { createPhoneKeyboardTyping, pageKeys } from './typing.js?v=1.8.1';", typing.rstrip())
for name in ("stepCaret", "revealCaret"):
    caret = replace_once(caret, f"export function {name}(", f"function {name}(")
module = replace_once(module, "import { stepCaret, revealCaret } from './caret.js?v=1.8.1';", caret.rstrip())
for name in ("function withTone(", "function parseEmoji(", "function createEmojiSearch(", "function createEmojiPanel(", "const emojiStyles ="):
    emoji = replace_once(emoji, f"export {name}", name)
emoji = replace_once(emoji, "const embeddedEmoji = null;", f"const embeddedEmoji = {json.dumps(emoji_list, ensure_ascii=False)};")
module = replace_once(module, "import { createEmojiPanel, emojiStyles } from './emoji.js?v=1.8.1';", emoji.rstrip())
module = replace_once(module, "const embeddedArtwork = null;", f"const embeddedArtwork = {json.dumps(svg, ensure_ascii=False)};")
print(module, end="")
