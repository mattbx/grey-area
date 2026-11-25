// keys.ts - whether a key press belongs to the page's own UI rather than to the norns.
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
