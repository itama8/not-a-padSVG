const letters = 'qwertyuiopasdfghjklzxcvbnm';
// Each page in key order: the top row, the middle row, then the bottom row. Shift goes round them.
const symbolPages = {
  symbols: Array.from('1234567890' + '@#₹_&-+()' + "*\"':;!?"),
  engineering: Array.from('±×÷=≈≠≤≥√∞' + '°²³ØΔπµΩθ' + '%′½∠→↑ρ'),
  moreSymbols: Array.from('~`|•√π÷×§Δ' + '€¥$¢^°={}' + '%©®™✓[]'),
};
const extraKey = { symbols: '/', engineering: 'Σ', moreSymbols: '\\' };
const pageOrder = Object.keys(symbolPages);
// What holding a symbol types, wherever that symbol sits.
const symbolAlternates = new Map(Object.entries({
  1: '½', 2: '²', 3: '³', 4: '¼', 5: '%', 0: '°', '-': '–', '+': '±', '*': '×', '/': '÷', '"': '″', "'": '′',
  '±': '∓', '×': '·', '=': '≡', '≈': '∼', '≤': '<', '≥': '>', '√': '∛', '∞': '∝',
  '°': '°C', '²': 'm²', '³': 'm³', 'Ø': '⌀', 'Δ': 'δ', 'π': 'φ', 'µ': 'λ', 'Ω': 'ω', 'θ': 'α', 'Σ': 'σ',
  '%': '‰', '′': '″', '½': '¾', '∠': '⊥', '→': '←', '↑': '↓', 'ρ': 'γ', '^': '⁴', '✓': '✗',
}));
// A number nearly always comes next, so these go to the digits instead of back to letters.
const beforeNumber = new Set('±∓×÷=≈≠≤≥<>√∛Ø⌀');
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
    if (id === 'SymbolExtra') return extraKey[mode];
    const key = letterKeys.get(id);
    if (!key) return undefined;
    if (symbolPages[mode]) return symbolPages[mode][key.index];
    if (mode === 'emoji') return undefined;
    return shift === 'off' ? key.letter : key.upper;
  }

  /** What holding a key types. Letters take theirs from the artwork. */
  function alternateFor(id, printed) {
    if (mode === 'letters') return printed || undefined;
    // A phone's own symbol page has only what is drawn on it.
    return symbolPages[mode] && !pages ? symbolAlternates.get(keyValue(id)) : undefined;
  }

  /** The page to show after typing `text` on a symbol page. `before` is what precedes it. */
  function pageAfter(text, before) {
    if (/^[0-9\n]$/.test(text)) return mode;
    if (text === ' ') return /[0-9]\.$/.test(before) ? 'letters' : mode;
    // 1.2, 1:200, 24/7, 0+100 and 5-10 carry on with digits.
    if (beforeNumber.has(text) || (/^[.,:/+-]$/.test(text) && /[0-9]$/.test(before))) return 'symbols';
    return 'letters';
  }

  function resetShiftTap() {
    lastShiftTap = -Infinity;
  }

  function activate(id, { value, start, end }, { held = false, alternate, glyph: pressed, now = performance.now() } = {}) {
    if (id === 'Shift') {
      if (symbolPages[mode]) {
        mode = pageOrder[(pageOrder.indexOf(mode) + 1) % pageOrder.length];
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
      if (id === 'Symbols') mode = mode === 'letters' ? 'symbols' : 'letters';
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
    const text = fixedKeys.get(id) ?? (held ? alternateFor(id, alternate) : glyph);
    if (text === undefined) return;
    if (symbolPages[mode]) mode = pageAfter(text, value.slice(0, start));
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
    alternateFor,
    supportsHold: (id, alternate) => id === 'Backspace' || alternateFor(id, alternate) !== undefined,
    /** Back to the letter keys, whatever is showing. */
    showLetters() { mode = 'letters'; },
    activate,
  };
}
