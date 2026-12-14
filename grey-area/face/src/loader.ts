// loader.ts - a small centred loader over a dimmed page, for anything that takes a while
// (starting norns B today; a first load or others later). While it shows, the page takes no
// clicks or keys. Drawn by src/bar/loader.tsx; plain TypeScript so any part of the page can
// call it.
//
//   const l = showLoader({ label: "Starting norns B…", cancel: () => stopB() });
//   l.done();               // or l.set("Almost…")
//
// label: optional, one short line that shimmers; "Doing x…" with an ellipsis for starts.
// cancel: optional; with it a Cancel button shows, and Escape does the same.
// anim: which little animation plays (loader-anim.ts), signal by default.
import type { Anim } from "./loader-anim";

export type LoaderOpts = { label?: string; cancel?: () => void; anim?: Anim };
export type Loader = LoaderOpts & { id: number };
type Listener = (l: Loader | null) => void;

let current: Loader | null = null;
let next = 1;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((f) => f(current));

export function showLoader(opts: LoaderOpts = {}) {
  const id = next++;
  current = { ...opts, id };
  emit();
  const mine = () => current?.id === id; // a newer loader replaced this one: leave it alone
  return {
    done() {
      if (!mine()) return;
      current = null;
      emit();
    },
    set(label: string) {
      if (!mine() || !current) return;
      current = { ...current, label };
      emit();
    },
  };
}

// the Cancel button and Escape: close, then tell whoever opened it
export function cancelLoader() {
  const c = current?.cancel;
  if (!c) return;
  current = null;
  emit();
  c();
}

export function onLoader(f: Listener) {
  listeners.add(f);
  f(current);
  return () => void listeners.delete(f);
}
