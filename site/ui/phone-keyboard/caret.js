/* Moving a text field's caret by whole characters, and keeping it in view. */
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** The position `steps` characters from `at`, never inside an emoji or accent. */
export function stepCaret(value, at, steps) {
  const stops = Array.from(segmenter.segment(value), part => part.index);
  stops.push(value.length);
  let index = stops.findIndex(stop => stop >= at);
  if (stops[index] > at && steps > 0) index--;
  return stops[Math.max(0, Math.min(stops.length - 1, index + steps))];
}

const copied = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderStyle',
  'font', 'letterSpacing', 'textTransform', 'textIndent', 'tabSize', 'direction'];

/** Scripted edits do not scroll a textarea to its caret, so a long draft would type out of sight. */
export function revealCaret(field) {
  if (field.scrollHeight <= field.clientHeight) return;
  const style = getComputedStyle(field), copy = document.createElement('div'), mark = document.createElement('span');
  for (const name of copied) copy.style[name] = style[name];
  Object.assign(copy.style, { position: 'absolute', visibility: 'hidden', top: '0', left: '0',
    height: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'break-word' });
  // The copy has no scrollbar, so give up the width the field's own one takes.
  copy.style.boxSizing = 'border-box';
  copy.style.width = `${field.clientWidth + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)}px`;
  copy.textContent = field.value.slice(0, field.selectionEnd);
  mark.textContent = field.value.slice(field.selectionEnd) || '\u200b';
  copy.append(mark);
  (field.parentNode ?? document.body).append(copy);
  const text = mark.getClientRects()[0], line = parseFloat(style.lineHeight) || text.height;
  // The rectangle hugs the letters; the line adds equal space above and below them.
  const top = text.top - (line - text.height) / 2 - copy.getBoundingClientRect().top;
  copy.remove();
  const room = parseFloat(style.paddingBottom);
  if (top + line + room > field.scrollTop + field.clientHeight) field.scrollTop = top + line + room - field.clientHeight;
  else if (top - parseFloat(style.paddingTop) < field.scrollTop) field.scrollTop = top - parseFloat(style.paddingTop);
}
