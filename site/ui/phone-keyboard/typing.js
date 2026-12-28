const letters = 'qwertyuiopasdfghjklzxcvbnm';
const symbolPages = {
  symbols: Array.from('1234567890' + '@#₹_&-+()' + "*\"':;!?"),
  moreSymbols: Array.from('~`|•√π÷×§Δ' + '€¥$¢^°={}' + '%©®™✓[]'),
};
const emoji = Array.from('😀😃😄😁😅😂🙂🙃😉😊😍😎🤔😮😢😴😬😐🙄😇👍👎👏🙌🎉🔥');
const letterKeys = new Map(Array.from(letters, (letter, index) => {
  const upper = letter.toUpperCase();
  return [`Key${upper}`, { letter, upper, index }];
}));
const fixedKeys = new Map([['Enter', '\n'], ['Space', ' '], ['Tab', '\t']]);
// Boards drawn as separate pages have one key per destination instead of a toggle.
export const pageKeys = { Letters: 'letters', Symbols: 'symbols', MoreSymbols: 'moreSymbols', Emoji: 'emoji' };
const shiftDoubleTapMs = 300;

const words = new Intl.Segmenter(undefined, { granularity: 'word' });

/** Where a word delete from `at` starts. The space before the word stays, and a line break is its own step. */
export function wordStart(value, at) {
  if (value[at - 1] === '\n') return at - 1;
  const lineStart = value.lastIndexOf('\n', at - 1) + 1;
  const line = value.slice(lineStart, at).trimEnd();
  if (!line) return at > 0 ? lineStart : 0;
  const parts = [...words.segment(line)];
  let index = parts.length - 1;
  // A run of the same mark, such as "...", goes in one step.
  while (index > 0 && !parts[index].isWordLike && parts[index - 1].segment === parts[index].segment) index--;
  return lineStart + parts[index].index;
}

/** `pages`, for a board drawn as separate pages, maps each mode it has to what that page's keys type. */
export function createPhoneKeyboardTyping(pages) {
  let mode = 'letters';
  let shift = 'off';
  let lastShiftTap = -Infinity;
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

  function keyValue(id) {
    if (pages && !(mode === 'letters' && letterKeys.has(id))) return pages[mode][id];
    if (id === 'Comma') return mode === 'moreSymbols' ? '<' : ',';
    if (id === 'Period') return mode === 'moreSymbols' ? '>' : '.';
    if (id === 'SymbolExtra') {
      if (mode === 'symbols') return '/';
      if (mode === 'moreSymbols') return '\\';
    }
    const key = letterKeys.get(id);
    if (!key) return undefined;
    if (symbolPages[mode]) return symbolPages[mode][key.index];
    if (mode === 'emoji') return emoji[key.index];
    return shift === 'off' ? key.letter : key.upper;
  }

  function resetShiftTap() {
    lastShiftTap = -Infinity;
  }

  function activate(id, { value, start, end }, { held = false, alternate, glyph: pressed, now = performance.now() } = {}) {
    if (id === 'Shift') {
      if (symbolPages[mode]) {
        mode = mode === 'symbols' ? 'moreSymbols' : 'symbols';
      } else if (mode === 'letters') {
        if (shift === 'off') {
          shift = 'once';
          lastShiftTap = now;
        } else {
          shift = shift === 'once' && now - lastShiftTap <= shiftDoubleTapMs ? 'locked' : 'off';
          resetShiftTap();
        }
      }
      return;
    }
    resetShiftTap();
    if (pages && id in pageKeys) {
      if (!pages[pageKeys[id]]) return;
      mode = pageKeys[id];
      if (shift === 'once') shift = 'off';
      return;
    }
    if (id === 'Symbols' || id === 'Emoji') {
      if (id === 'Symbols') mode = symbolPages[mode] ? 'letters' : 'symbols';
      else mode = mode === 'emoji' ? 'letters' : 'emoji';
      if (shift === 'once') shift = 'off';
      return;
    }
    if (id === 'Backspace') {
      const previous = held ? wordStart(value, start) : start > 0 ? segmenter.segment(value).containing(start - 1).index : 0;
      return { type: 'replace', text: '', start: start === end ? previous : start, end };
    }

    // A key pressed on a layer that has since closed still types what it showed.
    if (pressed !== undefined) return { type: 'replace', text: pressed, start, end };
    const glyph = keyValue(id);
    const text = fixedKeys.get(id) ?? (held ? alternate : glyph);
    if (text === undefined) return;
    if (symbolPages[mode] && glyph !== undefined && !/^[0-9]$/.test(glyph)) mode = 'letters';
    if (shift === 'once' && letterKeys.has(id)) shift = 'off';
    return { type: 'replace', text, start, end };
  }

  return {
    get mode() { return mode; },
    get shift() { return shift; },
    get isSymbols() { return Boolean(symbolPages[mode]); },
    keyValue,
    resetShiftTap,
    /** A swiped word uses up a single Shift, as a tapped letter does. */
    endShift() { if (shift === 'once') shift = 'off'; resetShiftTap(); },
    supportsHold: (id, alternate) => id === 'Backspace' || (mode === 'letters' && Boolean(alternate)),
    activate,
  };
}
