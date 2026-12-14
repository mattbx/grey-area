// devices.ts - places the norns (one, or A and B), the virtual grid and the virtual arc on the
// page: the canvas.
//
// Two ways to lay out. A fresh page arranges the devices itself (the sums are in layout.ts): on
// a wide window they are scaled to fit its height, the first on the left and the rest stacked
// on its right when that draws them bigger than one column does; a narrow window keeps one
// column and scrolls. Two norns sit side by side as one pair, A on the left.
//
// Once a device is dragged by its grab spot (its top-right corner) or moved with the arrow keys,
// every device keeps a place of its own on the canvas (places.ts, in canvas units: a device's
// natural size). The whole canvas is then scaled as one to fit the window, so nothing moves
// relative to anything else when the window does. A device that comes on with no place goes
// into a free spot beside its partner; one that goes off keeps its place for when it's back.
// Arrange (the bar's button, Home on a grab spot, or a double click on one) forgets the places
// and lays out as a fresh page does.
//
// The blocks (#device, #device-b, #grid-wrap, #arc-wrap) are absolutely placed in #devices; this
// file moves them and animates them when they move. src/bar/device-handles.tsx draws the grab
// spots and calls startDrag, moveBy and arrange. The order (in the page, for Tab, and the
// controls help's) and the places are saved in this browser as { order, places }.
//
// Plain TypeScript, like the face, the grid and the arc: the page lays out without React, and
// the screen's 128 x 64 canvas is only moved and scaled as a whole, never redrawn here.

import { animate } from "motion";
import { cleanOrder, deviceName, DEVICES, fit, pairBox, type Area, type Box, type DeviceId, type Fit, type Rect } from "./layout";
import { bounds, clashes, cleanPlaces, nearestFree, freeSpot, SNAP, stepPast, type Place, type Rect as Unit } from "./places";

type Controls = ReturnType<typeof animate>;

const STORE = "ga-device-layout";
const GAP = 16;
const TOP = 16; // main's padding-top in style.css (the logo and the control bar are a column at the left)
const BOTTOM = 16;
const WIDE = 768; // narrower windows keep one column that scrolls (Tailwind's md)
const MIN_SCALE = 0.4; // below this a fitted column scrolls instead of shrinking
// each block's height / width until it can be measured (norns before its skin has loaded)
const FALLBACK: Record<DeviceId, number> = {
  norns: 1030 / 1575,
  "norns-b": 793.7 / 816.5,
  grid: 0.5,
  arc: 0.286,
  twister: 459.63 / 370,
  keys: 230 / 760,
};
/** the gap between norns A and B when arranged as a pair, in px at their natural size */
export const PAIR_GAP = 24;
/** each device's partner: where it goes when it comes on with no place yet */
const PARTNER: Record<DeviceId, DeviceId | null> = {
  norns: null,
  "norns-b": "norns",
  grid: "norns",
  arc: "norns",
  twister: "norns",
  keys: "norns",
};
// Animate UI's spring.reflow and transition.fade (@animate-ui/react/utils/motion), copied
// here so the layout doesn't load React
const REFLOW = { type: "spring", stiffness: 500, damping: 40 } as const;
const FADE = { duration: 0.2, ease: [0.23, 1, 0.32, 1] } as const;

const container = document.getElementById("devices");
const blocks = {
  norns: document.getElementById("device"),
  "norns-b": document.getElementById("device-b"),
  grid: document.getElementById("grid-wrap"),
  arc: document.getElementById("arc-wrap"),
  twister: document.getElementById("twister-wrap"),
  keys: document.getElementById("keys-wrap"),
} as Record<DeviceId, HTMLElement | null>;
const help = document.getElementById("controls-help");
// the shortcuts under the devices, on windows too narrow to have them at the bottom left
const helpBelow = document.getElementById("controls-help-below");
const banner = document.getElementById("audio-alert");
const announcer = document.getElementById("devices-status");
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

let { order, places } = load();
/** where each shown block rests, in #devices' coordinates */
const rects: Partial<Record<DeviceId, Rect>> = {};
/** each block's glide (FLIP), and separately its fade in: stopping a glide must never leave
 * a block half faded */
const anims = new Map<DeviceId, Controls>();
const fades = new Map<DeviceId, Controls>();
let laidOut = false;
/** the last layout's scale (px per canvas unit) and where canvas unit 0,0 falls in #devices */
let view = { scale: 1, x: 0, y: 0 };

// ---- saving ----

function load(): { order: DeviceId[]; places: Record<string, Place> | null } {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || "null");
    return { order: cleanOrder(saved?.order), places: cleanPlaces(saved?.places, DEVICES) };
  } catch {
    return { order: cleanOrder(null), places: null };
  }
}

/** saves the order and the places (none while arranged) */
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify(places ? { order, places } : { order }));
  } catch {
    /* a private window */
  }
}

// ---- for the grab spots and the controls help (src/bar/) ----

/** free: the devices have places of their own (Arrange would put them back) */
export type DevicesState = { order: DeviceId[]; shown: DeviceId[]; dragging: DeviceId | null; free: boolean };
type Listener = (s: DevicesState) => void;
const listeners = new Set<Listener>();
let state: DevicesState = { order, shown: [], dragging: null, free: !!places };

function emit() {
  state = { order: [...order], shown: shown(), dragging: drag?.id ?? null, free: !!places };
  for (const l of listeners) l(state);
}

/** the order, the devices shown and the one being dragged, now */
export function devicesState(): DevicesState {
  return state;
}

/** calls back with each change (and the state now); returns an unsubscribe */
export function onDevices(l: Listener): () => void {
  listeners.add(l);
  l(state);
  return () => listeners.delete(l);
}

// ---- for the cables (cables.ts) ----

type MoveListener = () => void;
const moveListeners = new Set<MoveListener>();
/** calls back whenever a device may have moved: a layout, a drag, the start of a glide */
export function onDevicesMove(l: MoveListener): () => void {
  moveListeners.add(l);
  return () => moveListeners.delete(l);
}
function moved() {
  for (const l of moveListeners) l();
}
/** whether anything is moving now (a drag or a glide): the cables follow every frame while it is */
export function devicesMoving(): boolean {
  return !!drag || anims.size > 0;
}
/** each device shown, as drawn now (glides and drags included), in #devices' coordinates, with
 * px per canvas unit */
export function drawnDevices(): { id: DeviceId; x: number; y: number; w: number; h: number; unit: number }[] {
  if (!container) return [];
  const box = container.getBoundingClientRect();
  return shown().flatMap((id) => {
    const el = blocks[id];
    if (!el) return [];
    const b = el.getBoundingClientRect();
    return [{ id, x: b.left - box.left, y: b.top - box.top, w: b.width, h: b.height, unit: b.width / natural(id) }];
  });
}

/** the block a device is drawn in (its grab spot goes inside it) */
export function deviceBlock(id: DeviceId): HTMLElement | null {
  return blocks[id];
}

// ---- measuring ----

function shown(): DeviceId[] {
  return order.filter((id) => blocks[id] && !blocks[id].hidden);
}

/** height / width, measured: the transform during an animation scales both alike */
function ratio(id: DeviceId) {
  const b = blocks[id]?.getBoundingClientRect();
  return b && b.width > 0 && b.height > 0 ? b.height / b.width : FALLBACK[id];
}

/** the widest a device is drawn: grid.ts and arc.ts set data-w for each size */
function natural(id: DeviceId) {
  return Number(blocks[id]?.dataset.w) || 760;
}

/** where a block is now, transform included, in #devices' coordinates */
function visual(el: HTMLElement, box: DOMRect) {
  const b = el.getBoundingClientRect();
  return { x: b.left - box.left, y: b.top - box.top, w: b.width };
}

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** the area the devices may fill, in #devices' coordinates, and whether it is a wide window */
function area(box: DOMRect): { area: Area; wide: boolean } {
  const vh = window.innerHeight;
  const wide = document.documentElement.clientWidth >= WIDE;
  const top = box.top + window.scrollY;
  return { area: { x: 0, y: 0, w: box.width, h: wide ? vh - top - BOTTOM : vh - TOP - BOTTOM }, wide };
}

/** room kept round the devices, and extra space between them, in canvas units: the cables'
 * jacks, arches and the Mac's jacks while two norns run (cables.ts sets it) */
export type Pad = { top: number; right: number; bottom: number; left: number; gap: number };
const NO_PAD: Pad = { top: 0, right: 0, bottom: 0, left: 0, gap: 0 };
let pad: Pad = NO_PAD;
export function setCanvasPad(p: Pad) {
  if (JSON.stringify(p) === JSON.stringify(pad)) return;
  pad = p;
  schedule(true);
}

/** fit() for these boxes, keeping `pad` clear round them. On wide windows the controls help sits
 * at the bottom left; if the devices would cover it, they fit beside it or above it instead,
 * whichever draws them bigger. */
function fitAroundHelp(boxes: Box[], box: DOMRect, p: Pad = NO_PAD): Fit {
  const { area: a, wide } = area(box);
  const opts = { gap: GAP, fitHeight: wide, minScale: MIN_SCALE };
  // with room to keep: fit once to learn the scale, then again in the area less the room
  const fitIn = (t: Area) => {
    const f0 = fit(boxes, t, opts);
    if (p === NO_PAD) return f0;
    const s = f0.scale;
    const inner = { x: t.x + p.left * s, y: t.y + p.top * s, w: t.w - (p.left + p.right) * s, h: t.h - (p.top + p.bottom) * s };
    return fit(boxes, inner, { ...opts, gap: GAP + p.gap * s });
  };
  const f = fitIn(a);
  const hb = help?.getBoundingClientRect();
  if (!wide || !hb || !hb.width || !hb.height) return f;
  const h: Rect = { x: hb.left - box.left, y: hb.top - box.top, w: hb.width, h: hb.height };
  const all = Object.values(f.rects);
  const room = (r: Rect) => (p === NO_PAD ? r : { x: r.x - p.left * f.scale, y: r.y - p.top * f.scale, w: r.w + (p.left + p.right) * f.scale, h: r.h + (p.top + p.bottom) * f.scale });
  if (!all.some((r) => overlaps(room(r), h))) return f;
  const beside = { ...a, x: h.x + h.w + GAP, w: a.w - (h.x + h.w + GAP) };
  const above = { ...a, h: h.y - GAP - a.y };
  const tries = [beside, above].filter((t) => t.w > 0 && t.h > 0).map(fitIn);
  return tries.reduce((best, t) => (t.scale > best.scale ? t : best), tries[0] ?? f);
}

/** a device's size in canvas units */
const size = (id: DeviceId) => ({ w: natural(id), h: natural(id) * ratio(id) });
const unitRect = (id: DeviceId): Unit => ({ ...places![id], ...size(id) });

/** arranged: as a fresh page lays out, the two norns as one pair */
function arranged(box: DOMRect): Fit {
  const ids = shown();
  const pair = ids.includes("norns") && ids.includes("norns-b");
  const p = pair ? pairBox(natural("norns"), ratio("norns"), PAIR_GAP) : null;
  const boxes = ids
    .filter((id) => !(pair && id === "norns-b"))
    .map((id) => (p && id === "norns" ? { id, w: p.w, ratio: p.ratio } : { id, w: natural(id), ratio: ratio(id) }));
  const f = fitAroundHelp(boxes, box, pad);
  if (p && f.rects.norns) {
    // split the pair's block in two: A on the left, B on the right, the gap between
    const r = f.rects.norns, k = r.w / p.w, w = natural("norns") * k;
    f.rects.norns = { ...r, w };
    f.rects["norns-b"] = { x: r.x + r.w - w, y: r.y, w, h: r.h };
  }
  view = { scale: f.scale, x: 0, y: 0 };
  return f;
}

/** placed: every device at its own place, the whole canvas scaled to fit as one */
function placed(box: DOMRect): Fit {
  const ids = shown();
  let added = false;
  // a device that has come on with no place: a free spot beside its partner
  for (const id of ids) {
    if (places![id]) continue;
    const others = ids.filter((o) => places![o]).map(unitRect);
    const partner = PARTNER[id] && places![PARTNER[id]!] && ids.includes(PARTNER[id]!) ? unitRect(PARTNER[id]!) : null;
    places![id] = freeSpot(size(id), partner, others);
    added = true;
  }
  if (added) save();
  // a device whose size changed (norns A back to the full face when B goes, a bigger grid) may
  // now reach over another: the later one in the order is shown at the nearest free spot,
  // without forgetting its own place, so it goes back there when there's room again
  const shownAt: Record<string, Unit> = {};
  for (const id of ids) {
    const u = unitRect(id), sz = { w: u.w, h: u.h };
    const others = Object.values(shownAt);
    shownAt[id] = clashes(u, sz, others) ? { ...nearestFree(u, sz, others), ...sz } : u;
  }
  const inner = bounds(Object.values(shownAt));
  if (!inner) return { mode: "column", scale: 1, rects: {}, h: 0 };
  // the room the cables need round the devices
  const b = { x: inner.x - pad.left, y: inner.y - pad.top, w: inner.w + pad.left + pad.right, h: inner.h + pad.top + pad.bottom };
  const canvas = fitAroundHelp([{ id: "canvas", w: b.w, ratio: b.h / b.w }], box);
  const c = canvas.rects.canvas, s = canvas.scale;
  view = { scale: s, x: c.x - b.x * s, y: c.y - b.y * s };
  const rects: Record<string, Rect> = {};
  for (const id of ids) {
    const u = shownAt[id];
    rects[id] = { x: view.x + u.x * s, y: view.y + u.y * s, w: u.w * s, h: u.h * s };
  }
  return { mode: "column", scale: s, rects, h: canvas.h };
}

/** the layout for the window now */
function arrange(box: DOMRect): Fit {
  return places ? placed(box) : arranged(box);
}

/** places for every device shown, from where they are drawn now: the first move of an
 * arranged page keeps everything where it is */
function takePlaces() {
  if (places) return;
  places = {};
  for (const id of shown()) {
    const r = rects[id];
    if (r) places[id] = { x: (r.x - view.x) / view.scale, y: (r.y - view.y) / view.scale };
  }
}

// ---- laying out ----

const near = (a: number, b: number) => Math.abs(a - b) < 0.05;
const same = (a: Rect | undefined, b: Rect) => !!a && near(a.x, b.x) && near(a.y, b.y) && near(a.w, b.w);

function layout(move: boolean) {
  if (!container) return;
  const box = container.getBoundingClientRect();
  const f = arrange(box);
  const glide = move && laidOut && !reduced.matches;
  laidOut = true;
  // where each block is now, before anything moves
  const before: Partial<Record<DeviceId, { x: number; y: number; w: number }>> = {};
  for (const id of DEVICES) {
    const el = blocks[id];
    if (el && rects[id] && f.rects[id]) before[id] = visual(el, box);
  }
  for (const id of DEVICES) {
    const el = blocks[id];
    const r = f.rects[id];
    if (!el) continue;
    if (!r) {
      delete rects[id];
      continue;
    }
    const was = rects[id];
    if (!same(was, r)) {
      el.style.left = `${r.x}px`;
      el.style.top = `${r.y}px`;
      el.style.width = `${r.w}px`;
    }
    rects[id] = r;
    if (drag?.id === id) {
      follow();
    } else if (glide && !was) {
      // just turned on: fade in where it lands
      fades.get(id)?.stop();
      const a = animate(el, { opacity: [0, 1] }, FADE);
      fades.set(id, a);
      a.finished.then(() => {
        if (fades.get(id) === a) fades.delete(id);
      });
    } else if (glide && before[id] && !same(was, r)) {
      flip(id, el, before[id], r);
    }
  }
  // the grab spots' size (device-handles.tsx): the grid's frame, 2.4% of its width (style.css),
  // or the grid 128's at this scale when no grid is on, the same on every device
  const grab = f.rects.grid ? f.rects.grid.w * 0.024 : 760 * 0.024 * f.scale;
  container.style.setProperty("--grab", `${grab.toFixed(2)}px`);
  // one canvas unit in px: things drawn round a device scale with it (style.css)
  container.style.setProperty("--unit", `${f.scale.toFixed(4)}px`);
  // as tall as the lowest device reaches; on a wide window at least to the bottom margin, unless
  // the shortcuts follow underneath (768-1279 px), which then come straight after the devices
  const bottom = Math.max(0, ...Object.values(f.rects).map((r) => r.y + r.h));
  const below = !!helpBelow && helpBelow.offsetHeight > 0;
  const fill =
    document.documentElement.clientWidth >= WIDE && !below ? window.innerHeight - box.top - window.scrollY - BOTTOM : 0;
  container.style.height = `${Math.ceil(Math.max(bottom, fill))}px`;
  if (shown().join() !== state.shown.join()) emit();
  moved();
}

/** glide a block from where it was to where it now rests: it is drawn moved and scaled back
 * to where it was, then springs to nothing (the FLIP technique) */
function flip(id: DeviceId, el: HTMLElement, from: { x: number; y: number; w: number }, to: Rect) {
  anims.get(id)?.stop();
  const x = from.x - to.x, y = from.y - to.y, scale = from.w / to.w;
  if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5 && Math.abs(scale - 1) < 0.002) {
    el.style.transform = "";
    if (drag?.id !== id) el.style.zIndex = "";
    return;
  }
  // set the first frame now, so the browser never paints the block at its new place unmoved
  el.style.transform = `translateX(${x}px) translateY(${y}px) scale(${scale})`;
  const a = animate(el, { x: [x, 0], y: [y, 0], scale: [scale, 1] }, REFLOW);
  anims.set(id, a);
  moved();
  a.finished.then(() => {
    if (anims.get(id) !== a) return;
    anims.delete(id);
    el.style.transform = "";
    if (drag?.id !== id) el.style.zIndex = "";
  });
}

let queued = false;
let queuedMove = false;
/** lays out once, at the next frame, however many things asked; it glides if any of them
 * asked to (a device turned on or off, the order, the help) and jumps if not (the window
 * being resized, a block's own size following its new width) */
function schedule(move: boolean) {
  queuedMove ||= move;
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    const m = queuedMove;
    queuedMove = false;
    layout(m);
  });
}

/** the blocks in the page in the order shown, so Tab goes through the grab spots in that order;
 * focus stays where it was (moving an element in the page would drop it) */
function reorderPage() {
  if (!container) return;
  const focused = document.activeElement;
  const els = order.map((id) => blocks[id]).filter((el): el is HTMLElement => !!el);
  const now = Array.from(container.children).filter((el) => el.classList.contains("dev"));
  if (els.every((el, i) => now[i] === el)) return;
  container.append(...els);
  if (focused instanceof HTMLElement && document.activeElement !== focused) focused.focus({ preventScroll: true });
}

function setOrder(next: DeviceId[]) {
  if (next.join() === order.join()) return;
  order = next;
  save();
  emit();
}

// ---- moving with the keys ----

const WORDS: Record<string, string> = { "-1,0": "left", "1,0": "right", "0,-1": "up", "0,1": "down" };

/** moves a device one step (8 canvas units, or 16 with Shift) in a direction, past any device
 * in the way, and says so for screen readers */
export function moveBy(id: DeviceId, dx: number, dy: number, big = false) {
  if (drag || !rects[id]) return;
  takePlaces();
  const step = big ? 2 * SNAP : SNAP;
  const others = shown().filter((o) => o !== id).map(unitRect);
  const to = stepPast(places![id], dx * step, dy * step, size(id), others);
  if (to.x === places![id].x && to.y === places![id].y) return;
  places![id] = to;
  save();
  emit();
  layout(true);
  if (announcer) announcer.textContent = `Moved ${deviceName(id, shown().includes("norns-b"))} ${WORDS[`${dx},${dy}`] ?? ""}`;
}

/** forgets the places: everything laid out as a fresh page does, in the usual order (the bar's
 * Arrange, Home on a grab spot, a double click on one) */
export function arrangeAll() {
  if (drag) return;
  const had = !!places;
  places = null;
  setOrder([...DEVICES]);
  save();
  emit();
  reorderPage();
  layout(true);
  if (announcer && had) announcer.textContent = "Arranged";
}

// ---- dragging ----

let drag: {
  id: DeviceId;
  /** where the block was grabbed, as a fraction of its width and height */
  fx: number;
  fy: number;
  /** the pointer, in #devices' coordinates */
  px: number;
  py: number;
  /** the places before the drag, for Escape (null: it was arranged) */
  from: Record<string, Place> | null;
  handle: HTMLElement;
  pointer: number;
} | null = null;

/** the dragged block, under the pointer */
function follow() {
  if (!drag) return;
  const el = blocks[drag.id];
  const r = rects[drag.id];
  if (!el || !r) return;
  const x = drag.px - drag.fx * r.w - r.x;
  const y = drag.py - drag.fy * r.h - r.y;
  el.style.transform = `translateX(${x}px) translateY(${y}px)`;
  moved();
}

function onMove(e: PointerEvent) {
  if (!drag || e.pointerId !== drag.pointer || !container) return;
  const box = container.getBoundingClientRect();
  drag.px = e.clientX - box.left;
  drag.py = e.clientY - box.top;
  follow();
}

function onKey(e: KeyboardEvent) {
  if (drag && e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    endDrag(true);
  }
}

function onUp(e: PointerEvent) {
  if (drag && e.pointerId === drag.pointer) endDrag(false);
}

/** lands the dragged device: where it was dropped, snapped, or the nearest free spot if that's
 * on another device; or (cancel) back where it was */
function endDrag(cancel: boolean) {
  if (!drag || !container) return;
  const { handle, pointer, id, from: before } = drag;
  handle.removeEventListener("pointermove", onMove);
  handle.removeEventListener("pointerup", onUp);
  handle.removeEventListener("pointercancel", onUp);
  handle.removeEventListener("lostpointercapture", onUp);
  window.removeEventListener("keydown", onKey, true);
  if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
  document.documentElement.classList.remove("dragging-device");
  const el = blocks[id];
  delete el?.dataset.dragging;
  drag = null;
  const box = container.getBoundingClientRect();
  const from = el ? visual(el, box) : null;
  if (cancel) places = before;
  else if (from && places) {
    const want = { x: (from.x - view.x) / view.scale, y: (from.y - view.y) / view.scale };
    const others = shown().filter((o) => o !== id).map(unitRect);
    places[id] = nearestFree(want, size(id), others);
  }
  save();
  emit();
  layout(true);
  // land: glide from under the pointer to its place, still on top of the others
  const r = rects[id];
  if (el && r && from && !anims.has(id)) {
    if (reduced.matches) {
      el.style.transform = "";
      el.style.zIndex = "";
    } else flip(id, el, from, r);
  }
}

/** starts dragging a device by its grab spot (a pointerdown on it) */
export function startDrag(id: DeviceId, e: PointerEvent, handle: HTMLElement) {
  const el = blocks[id];
  const r = rects[id];
  if (drag || e.button !== 0 || !el || !r || !container) return;
  e.preventDefault();
  anims.get(id)?.stop(); // its glide only: a fade in carries on
  anims.delete(id);
  const before = places ? { ...places } : null;
  takePlaces();
  const box = container.getBoundingClientRect();
  const v = visual(el, box);
  const px = e.clientX - box.left, py = e.clientY - box.top;
  const vh = v.w * (r.h / r.w);
  drag = {
    id,
    fx: v.w ? (px - v.x) / v.w : 0.5,
    fy: vh ? (py - v.y) / vh : 0,
    px,
    py,
    from: before,
    handle,
    pointer: e.pointerId,
  };
  handle.setPointerCapture(e.pointerId);
  handle.addEventListener("pointermove", onMove);
  handle.addEventListener("pointerup", onUp);
  handle.addEventListener("pointercancel", onUp);
  handle.addEventListener("lostpointercapture", onUp);
  window.addEventListener("keydown", onKey, true);
  document.documentElement.classList.add("dragging-device");
  el.dataset.dragging = "";
  el.style.zIndex = "20";
  follow();
  emit();
}

// ---- start ----

if (container) {
  // the blocks are placed from here on (style.css keeps them in one plain column until then)
  container.dataset.placed = "";
  reorderPage();
  emit();
  layout(false);
  window.addEventListener("resize", () => schedule(false));
  // a device turned on or off, or a new size (grid.ts and arc.ts set hidden and data-w)
  const mo = new MutationObserver(() => schedule(true));
  // a block's height following its width, or norns' shape once its skin has loaded
  const ro = new ResizeObserver(() => schedule(false));
  for (const id of DEVICES) {
    const el = blocks[id];
    if (!el) continue;
    mo.observe(el, { attributes: true, attributeFilter: ["hidden", "data-w"] });
    ro.observe(el);
  }
  // the controls help growing, shrinking or hidden, at the bottom left or underneath
  const helpRo = new ResizeObserver(() => schedule(true));
  if (help) helpRo.observe(help);
  if (helpBelow) helpRo.observe(helpBelow);
  // #devices narrowing (a scrollbar) or moving down (the sound-stopped banner above it)
  ro.observe(container);
  if (banner) {
    ro.observe(banner);
    mo.observe(banner, { attributes: true, attributeFilter: ["hidden"] });
  }
}
