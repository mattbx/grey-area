// live-text.ts - the page's status line: the link to matron at the top left (face.ts). (How a
// file drop went is a toast instead, src/bar/drop-notice.tsx.) Kept general, by name, so
// another line can use it.
//
// Each line is two elements:
// - a visually hidden live region (role="status") that screen readers announce. It is written
//   only when the text changes, so nothing is announced twice.
// - the text you see, aria-hidden. The control bar's React code draws it (src/bar/live-text.tsx),
//   shimmering while something is in progress ("wait": loading, connecting, reconnecting).
//   Until React has taken it over (data-live="react"), or if the bar never loads, it is written
//   here as plain text, so the line never depends on React.
// Like the rest of the page outside the face, it never sends norns events.

export interface Line {
  text: string;
  /** "ok", "wait", "off" (stopped), "warn", "error" or "" (the CSS colours each) */
  state: string;
}

type Listener = (line: Line) => void;
const latest = new Map<string, Line>();
const listeners = new Map<string, Set<Listener>>();

/** a setter for the line called `name`, drawn in `live` (announced) and `shown` (seen) */
export function statusLine(name: string, live: HTMLElement, shown: HTMLElement) {
  return (text: string, state: string) => {
    if (live.textContent !== text) live.textContent = text;
    live.dataset.state = state;
    shown.dataset.state = state;
    if (shown.dataset.live !== "react" && shown.textContent !== text) shown.textContent = text;
    const line = { text, state };
    latest.set(name, line);
    for (const l of listeners.get(name) ?? []) l(line);
  };
}

/** calls back with each new text of the line `name` (and its latest one now); returns an
 * unsubscribe */
export function onLine(name: string, l: Listener): () => void {
  let set = listeners.get(name);
  if (!set) listeners.set(name, (set = new Set()));
  set.add(l);
  const now = latest.get(name);
  if (now) l(now);
  return () => set.delete(l);
}
