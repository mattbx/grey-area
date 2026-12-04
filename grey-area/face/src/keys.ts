// keys.ts - the norns' keyboard shortcuts, and whether a key press belongs to the page's own UI
// rather than to the norns.
//
// The norns shortcuts (face.ts) and the controls toggle's ? (src/bar/) listen on the whole
// window. A key typed into an open menu, the panel (a dialog) or a text field is for that
// instead: a menu uses letters and digits to jump to items, and typing in a field mustn't play
// the norns. Only key downs are filtered; a key up always reaches the norns, so a key held
// before a menu opened is still let go.

const PAGE_UI = '[role="menu"], [role="dialog"], [role="alertdialog"], input, textarea, select, [contenteditable]';

/** true when this key down is for a menu, dialog or text field, not for the norns */
export function forPageUI(e: KeyboardEvent): boolean {
  const t = e.target;
  return t instanceof Element && t.closest(PAGE_UI) !== null;
}

/** keyboard: keys 1 2 3 hold K1-K3; each pair turns an encoder left / right. Here, not in face.ts,
 * so the controls help (src/bar/controls-help.tsx) and the tests can read them without a page. */
export const KEYMAP: Record<string, number> = { Digit1: 1, Digit2: 2, Digit3: 3 };
export const ENCMAP: Record<string, [number, number]> = {
  KeyQ: [1, -1], KeyW: [1, 1],
  KeyA: [2, -1], KeyS: [2, 1],
  KeyZ: [3, -1], KeyX: [3, 1],
};
/** Space is a second K1: a big key to hold with one hand while the other taps 2 or 3, for the
 * K1 combos (norns' menu shortcuts, and scripts that use K1 as a shift). Not in KEYMAP, so the
 * help can give it a row of its own. */
export const SPACE_K1 = "Space";

/** the norns key (1-3) a key code holds, or undefined */
export function keyFor(code: string): number | undefined {
  return code === SPACE_K1 ? 1 : KEYMAP[code];
}

/** adds or takes away one source (a key code, a pointer, the latch) from the set holding a key
 * down; true when that flips the key, so matron hears one down and one up however many sources
 * overlap */
export function hold(sources: Set<string>, source: string, down: boolean): boolean {
  const was = sources.size > 0;
  if (down) sources.add(source);
  else sources.delete(source);
  return sources.size > 0 !== was;
}
