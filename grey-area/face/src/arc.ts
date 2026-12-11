// arc.ts - a virtual monome arc beside or under the norns face (devices.ts places it).
//
// face-server.py runs the arc as a serialosc device beside the virtual grid (grid.ts), so
// scripts see "monome arc 4 virtual" in arc.devices and on an arc port like any other arc.
// This page only draws it and turns it:
//   GET  /api/arc/events      live LED levels, 64 per ring (server-sent events)
//   POST /api/arc?size=N      on as an arc 2 or 4, or off (0)
//   POST /api/arc/enc?n=&d=   encoder n (0-based) turned by d ticks, 1024 to a full turn
//   POST /api/arc/key?n=&z=   encoder n's push key down or up
// A ring turns with the scroll wheel or trackpad over it (the same way round as the face's
// knobs), or by dragging around it, which follows the pointer's angle one to one. Scrolling
// slowly turns it less (the arc menu's "Fine control", wheel-accel.ts), and holding Alt (Option)
// finer still; ?wheel=1 shows each scroll event and what it turned (wheel-readout.ts). Clicking
// the middle of a ring pushes it; shift-click latches the push. Arcs differ in their keys, so
// "push" in the control bar's arc menu picks one: each ring (the 2011 arc, keys 1-4), one key
// (the 2025 arc, key 1 whichever middle is clicked) or none (the 2012, 2016 and 2019 arcs).
// Shown only when the page is served by face-server.py; the control bar's arc menu picks the
// size and shows the state (src/bar/). The size, push and fine control picked last are
// remembered in this browser.

import { ownerBadge } from "./owner-badge";
import { ALT_GAIN, FINE_DEFAULT, WheelAccel, fineGain, gain, isFine, type Fine } from "./wheel-accel";
import { wheelReadout } from "./wheel-readout";
import { listenForEnding } from "./run-ending";

const HEADERS = { "X-Grey-Area": "1" };
const STORE = "ga-arc-size";
const PUSH_STORE = "ga-arc-push";
const PUSH_MODES = ["each", "one", "none"];
const FINE_STORE = "ga-arc-fine";
const WIDTH: Record<number, number> = { 2: 380, 4: 760 }; // px at most, as wide as the grid 64 and 128
const TICKS = 1024; // a real arc's encoders: ticks per turn
const TICKS_PER_PX = 1; // fast scroll: about a full turn per 1000 px, close to the face's knobs
const CELL = 100; // each ring's square in the SVG
const R_LED_IN = 29; // each LED is a thin rounded bar pointing out from the middle,
const R_LED_OUT = 39; // from this radius to this one, as on a real arc
const LED_W = 1.6; // its width
const R_CAP = 22; // the middle: click here to push
const R_WELL = 44.3; // the dark ring the LEDs sit in, as on a real arc
const NS = "http://www.w3.org/2000/svg";

const wrap = document.getElementById("arc-wrap") as HTMLElement;
/** whose it is, while two norns run */
const badge = ownerBadge(wrap, "arc");
const svg = document.getElementById("arc") as unknown as SVGSVGElement;

let rings = 0;
// per LED, three copies in one draw order: the far glow, the near glow, the LED itself (see
// build()); all three take the same --l, and the glows only show above a third of full
let leds: SVGElement[] = [];
let glows: SVGElement[][] = [[], []];
let caps: SVGElement[] = [];
let shown: number[] = [];
/** the blurs' feGaussianBlur elements and their sizes, so draw() can nudge them (see repaintGlows) */
let blurs: { el: SVGElement; sd: number }[] = [];
let nudge = false;
let restored = false;
let push = "each";
let fine: Fine = FINE_DEFAULT;
try {
  const p = localStorage.getItem(PUSH_STORE);
  if (p && PUSH_MODES.includes(p)) push = p;
  const f = localStorage.getItem(FINE_STORE);
  if (isFine(f)) fine = f;
} catch { /* private window */ }

function post(path: string) {
  return fetch(path, { method: "POST", headers: HEADERS }).catch(() => null);
}

function setSize(n: number) {
  try { localStorage.setItem(STORE, String(n)); } catch { /* private window */ }
  post(`/api/arc?size=${n}`);
}

// ---- turning: ticks gathered per ring and sent once a frame ----

let pending: number[] = [];
let flushing = false;

function turn(n: number, ticks: number) {
  if (n < 0 || n >= rings || !ticks) return;
  pending[n] = (pending[n] || 0) + ticks;
  if (!flushing) {
    flushing = true;
    requestAnimationFrame(flush);
  }
}

function flush() {
  flushing = false;
  for (let n = 0; n < pending.length; n++) {
    const d = Math.trunc(pending[n] || 0);
    if (d) {
      pending[n] -= d; // keep the fraction for next time
      post(`/api/arc/enc?n=${n}&d=${d}`);
    }
  }
}

/** where a pointer is over the arc: which ring, its angle (0 at the top, clockwise) and how far out */
function locate(e: PointerEvent | WheelEvent) {
  const box = svg.getBoundingClientRect();
  if (!rings || !box.width) return null;
  const scale = (rings * CELL) / box.width;
  const x = (e.clientX - box.left) * scale;
  const y = (e.clientY - box.top) * scale;
  const n = Math.floor(x / CELL);
  if (n < 0 || n >= rings) return null;
  const dx = x - (n + 0.5) * CELL, dy = y - CELL / 2;
  return { n, angle: Math.atan2(dx, -dy), dist: Math.hypot(dx, dy) };
}

// each ring keeps its own scroll speed, so turning one doesn't speed up the next
const accels: WheelAccel[] = [];
const readout = wheelReadout();
let lastWheel = -Infinity;

svg.addEventListener(
  "wheel",
  (e) => {
    const at = locate(e);
    if (!at) return;
    e.preventDefault();
    // deltaMode 1 is lines, 2 is pages: turn both into pixels (as face.ts does)
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 16 * 20 : 1;
    const px = -e.deltaY * scale;
    const accel = (accels[at.n] ??= new WheelAccel());
    let out = accel.step(px, e.timeStamp, fineGain(fine));
    if (e.altKey) out *= ALT_GAIN;
    turn(at.n, out * TICKS_PER_PX);
    if (readout) {
      const g = gain(accel.speed, fineGain(fine)) * (e.altKey ? ALT_GAIN : 1);
      readout({ mode: e.deltaMode, deltaY: e.deltaY, dt: e.timeStamp - lastWheel, speed: accel.speed, gain: g, ticks: out * TICKS_PER_PX });
      lastWheel = e.timeStamp;
    }
  },
  { passive: false },
);

// ---- the push keys: held from any source (a pointer, a latch), as grid.ts does ----

/** ring -> what holds its key down */
const held = new Map<number, Set<string>>();

function press(n: number, source: string, down: boolean) {
  if (n < 0 || n >= rings) return;
  let set = held.get(n);
  if (!set) held.set(n, (set = new Set()));
  const was = set.size > 0;
  if (down) set.add(source);
  else set.delete(source);
  const now = set.size > 0;
  if (now !== was) {
    post(`/api/arc/key?n=${n}&z=${now ? 1 : 0}`);
    // with one key, every middle stands for it
    if (push === "one") for (const c of caps) c.classList.toggle("down", now);
    else caps[n]?.classList.toggle("down", now);
  }
}

function releaseAll() {
  for (const [n, set] of held) for (const s of [...set]) press(n, s, false);
  drags.clear();
}

/** which key a click in ring n's middle presses, or -1 for none */
function keyFor(n: number) {
  return push === "none" ? -1 : push === "one" ? 0 : n;
}

function setFine(f: Fine) {
  fine = f;
  try { localStorage.setItem(FINE_STORE, f); } catch { /* private window */ }
  tell();
}

function setPush(mode: string) {
  releaseAll();
  push = mode;
  try { localStorage.setItem(PUSH_STORE, mode); } catch { /* private window */ }
  svg.classList.toggle("nokey", mode === "none");
  tell();
}

/** pointer id -> what it is doing; n is the key's number when key */
const drags = new Map<number, { n: number; key: boolean; angle: number }>();

svg.addEventListener("pointerdown", (e) => {
  const at = locate(e);
  if (!at) return;
  e.preventDefault();
  const k = at.dist < R_CAP ? keyFor(at.n) : -1;
  const key = k >= 0;
  if (key && e.shiftKey) {
    press(k, "latch", !held.get(k)?.has("latch"));
    return;
  }
  svg.setPointerCapture(e.pointerId);
  drags.set(e.pointerId, { n: key ? k : at.n, key, angle: at.angle });
  if (key) press(k, `p${e.pointerId}`, true);
  else svg.classList.add("turning");
});
svg.addEventListener("pointermove", (e) => {
  const d = drags.get(e.pointerId);
  if (!d || d.key) return;
  const box = svg.getBoundingClientRect();
  const scale = (rings * CELL) / box.width;
  const dx = (e.clientX - box.left) * scale - (d.n + 0.5) * CELL;
  const dy = (e.clientY - box.top) * scale - CELL / 2;
  if (Math.hypot(dx, dy) < R_CAP / 2) return; // too near the middle: the angle jumps about
  const angle = Math.atan2(dx, -dy);
  let da = angle - d.angle;
  if (da > Math.PI) da -= 2 * Math.PI;
  if (da < -Math.PI) da += 2 * Math.PI;
  d.angle = angle;
  turn(d.n, (da / (2 * Math.PI)) * TICKS);
});
function pointerUp(e: PointerEvent) {
  const d = drags.get(e.pointerId);
  if (!d) return;
  drags.delete(e.pointerId);
  if (d.key) press(d.n, `p${e.pointerId}`, false);
  if (![...drags.values()].some((x) => !x.key)) svg.classList.remove("turning");
}
svg.addEventListener("pointerup", pointerUp);
svg.addEventListener("pointercancel", pointerUp);
svg.addEventListener("lostpointercapture", pointerUp);
svg.addEventListener("contextmenu", (e) => e.preventDefault());
window.addEventListener("blur", releaseAll);

// ---- drawing ----

function el(name: string, attrs: Record<string, string | number>) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** the two blurs the glows use, as SVG filters (in SVG units, a ring is 100 across). Not CSS
 * `filter: blur()`: Safari ignores that on SVG shapes and groups, which left the glows as sharp
 * blobs. The region is wider than the group's box, so a blur is never clipped. */
function cssNumber(name: string, fallback: number) {
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(v) ? v : fallback;
}
function glowFilters() {
  // the sizes are theme.css's --arc-near-blur and --arc-far-blur (a dark set and a light one)
  const blur = { near: cssNumber("--arc-near-blur", 2.2), far: cssNumber("--arc-far-blur", 4) };
  const defs = el("defs", {});
  blurs = [];
  for (const [k, sd] of Object.entries(blur)) {
    const f = el("filter", { id: `arc-glow-${k}`, x: "-25%", y: "-25%", width: "150%", height: "150%" });
    const g = el("feGaussianBlur", { stdDeviation: sd });
    f.appendChild(g);
    defs.appendChild(f);
    blurs.push({ el: g, sd });
  }
  return defs;
}

/** after the glows change, make the browser redraw the blurred groups whole. A change to a
 * copy inside a filtered group only repaints that copy's own small box, and a browser may
 * fill that box from the blur it drew before (stale), which showed as smeared rectangles
 * of old LEDs while a ring turned fast, until something redrew the whole arc. Changing the
 * filter itself (by a thousandth of an SVG unit, which can't be seen) throws the old blur
 * away. Costs one full blur per group per changed frame, as a fresh draw does anyway. */
function repaintGlows() {
  nudge = !nudge;
  for (const b of blurs) b.el.setAttribute("stdDeviation", String(nudge ? b.sd + 0.001 : b.sd));
}

function build(n: number) {
  releaseAll();
  held.clear();
  rings = n;
  pending = [];
  wrap.dataset.w = String(WIDTH[n] ?? 760); // devices.ts places and scales it
  svg.setAttribute("viewBox", `0 0 ${n * CELL} ${CELL}`);
  leds = [];
  glows = [[], []];
  caps = [];
  shown = [];
  const frag = document.createDocumentFragment();
  frag.appendChild(glowFilters());
  for (let r = 0; r < n; r++) {
    const cx = (r + 0.5) * CELL, cy = CELL / 2;
    frag.appendChild(el("circle", { class: "well", cx, cy, r: R_WELL }));
    // the glows are copies of the LEDs, blurred a ring at a time (one filter per group, not
    // per LED, which is what keeps 256 lit LEDs cheap), under the LEDs
    const groups = ["far", "near"].map((k) => {
      const g = el("g", { class: `glow ${k}`, filter: `url(#arc-glow-${k})` });
      frag.appendChild(g);
      return g;
    });
    // LED 0 at the top, counting clockwise, as on the hardware
    for (let i = 0; i < 64; i++) {
      const attrs = {
        x: cx - LED_W / 2,
        y: cy - R_LED_OUT,
        width: LED_W,
        height: R_LED_OUT - R_LED_IN,
        rx: LED_W / 2,
        transform: `rotate(${(i * 360) / 64} ${cx} ${cy})`,
      };
      groups.forEach((g, k) => {
        const copy = el("rect", attrs);
        g.appendChild(copy);
        glows[k].push(copy);
      });
      const dot = el("rect", { class: "led", ...attrs });
      frag.appendChild(dot);
      leds.push(dot);
      shown.push(-1);
    }
    const cap = el("circle", { class: "cap", cx, cy, r: R_CAP });
    frag.appendChild(cap);
    caps.push(cap);
  }
  svg.replaceChildren(frag);
}

/** how lit an LED looks, 0-1: as grid.ts, level 1 still visible, scaled by intensity */
function light(level: number, intensity: number) {
  if (level <= 0) return 0;
  return (0.12 + 0.88 * (level / 15)) * ((intensity + 1) / 16);
}

interface ArcState {
  size: number;
  rings?: number;
  intensity?: number;
  claimed?: boolean;
  levels?: string;
  /** whose it is, a or b, and whether norns b runs (owner-badge.ts) */
  owner?: string;
  b?: boolean;
}

// for the control bar (src/bar/): the latest state with the push mode and fine control, and the setters
type ArcListener = (s: ArcState, push: string, fine: Fine) => void;
const listeners = new Set<ArcListener>();
let latest: ArcState | null = null;

/** calls back with each new arc state, push mode and fine control (and the latest now); returns an unsubscribe */
export function onArc(l: ArcListener): () => void {
  listeners.add(l);
  if (latest) l(latest, push, fine);
  return () => listeners.delete(l);
}
function tell() {
  if (latest) for (const l of listeners) l(latest, push, fine);
}
export { setSize as setArcSize, setPush as setArcPush, setFine as setArcFine, PUSH_MODES };
export type { ArcState };

function draw(s: ArcState) {
  latest = s;
  badge(s.owner, s.b);
  tell();
  if (!s.size || !s.rings || !s.levels) {
    wrap.hidden = true;
    if (rings) { releaseAll(); rings = 0; leds = []; glows = [[], []]; caps = []; svg.replaceChildren(); }
    return;
  }
  wrap.hidden = false;
  if (s.rings !== rings || leds.length !== s.rings * 64) build(s.rings);
  const inten = s.intensity ?? 15;
  let changed = false;
  for (let i = 0; i < leds.length; i++) {
    const v = Math.round(light(parseInt(s.levels[i], 16) || 0, inten) * 1000);
    if (v !== shown[i]) {
      shown[i] = v;
      const l = String(v / 1000);
      leds[i].style.setProperty("--l", l);
      glows[0][i].style.setProperty("--l", l);
      glows[1][i].style.setProperty("--l", l);
      changed = true;
    }
  }
  if (changed) repaintGlows();
}

// ---- start: only with face-server.py, which says whether it has an arc ----

async function start() {
  let info;
  try {
    const r = await fetch("/api/info", { headers: HEADERS });
    if (!r.ok) return;
    info = await r.json();
  } catch {
    return;
  }
  if (!info.arc) return;
  setPush(push);
  const es = new EventSource("/api/arc/events");
  listenForEnding(es); // why Grey Area is going, when it goes (run-ending.ts)
  es.onmessage = (e) => {
    const s = JSON.parse(e.data);
    if (!restored) {
      restored = true;
      let want = 0;
      try { want = Number(localStorage.getItem(STORE)) || 0; } catch { /* private window */ }
      if (!s.size && want) setSize(want);
    }
    draw(s);
  };
  es.onerror = () => {
    // face-server stopped or restarted; EventSource reconnects by itself. A restarted
    // server starts with no arc, so turn the remembered size on again when it's back
    releaseAll();
    restored = false;
  };
}

start();
