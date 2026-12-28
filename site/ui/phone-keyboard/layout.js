/* Loads a phone's own keyboard for mountPhoneKeyboard's `layout` option.
 *
 *   mountPhoneKeyboard(host, { layout: await loadPhoneLayout('gboard') });
 *
 * A host that bundles its assets can skip this file and pass the same shape itself:
 * { pages: { letters, symbols, 'symbols-2', emoji } }, each the text of one SVG from
 * site/reference/phone-keyboards. Only `letters` is required.
 */
const base = new URL('../../reference/phone-keyboards/', import.meta.url);

async function load(path) {
  const response = await fetch(new URL(path, base));
  if (!response.ok) throw new Error(`Could not load ${path} (${response.status}).`);
  return response.text();
}

export const phoneLayouts = async () => JSON.parse(await load('layouts.json')).keyboards;

export async function loadPhoneLayout(id) {
  const keyboard = (await phoneLayouts()).find(item => item.id === id);
  if (!keyboard) throw new Error(`No phone layout called ${id}.`);
  const names = ['letters', ...(keyboard.pages ?? []).map(({ page }) => page)];
  const art = await Promise.all(names.map(name => load(name === 'letters' ? `${id}.svg` : `${id}-${name}.svg`)));
  return { id, name: keyboard.name, missing: keyboard.missing, pages: Object.fromEntries(names.map((name, index) => [name, art[index]])) };
}
