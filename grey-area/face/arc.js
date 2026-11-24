// @ts-check
// arc.js - a virtual monome arc under the norns face.
//
// face-server.py runs the arc as a serialosc device beside the virtual grid (grid.js), so
// scripts see "monome arc 4 virtual" in arc.devices and on an arc port like any other arc.
// This page only draws it and turns it:
//   GET  /api/arc/events      live LED levels, 64 per ring (server-sent events)
//   POST /api/arc?size=N      on as an arc 2 or 4, or off (0)
//   POST /api/arc/enc?n=&d=   encoder n (0-based) turned by d ticks, 1024 to a full turn
//   POST /api/arc/key?n=&z=   encoder n's push key down or up
// A ring turns with the scroll wheel or trackpad over it (the same way round as the face's
// knobs), or by dragging around it, which follows the pointer's angle one to one. Clicking
// the middle of a ring pushes it; shift-click latches the push. Arcs differ in their keys, so
// "push" on the bar picks one: each ring (the 2011 arc, keys 1-4), one key (the 2025 arc, key 1
// whichever middle is clicked) or none (the 2012, 2016 and 2019 arcs). Shown only when the
// page is served by face-server.py. The size and push picked last are remembered in this
// browser.

const HEADERS = { "X-Grey-Area": "1" };
const STORE = "ga-arc-size";
const PUSH_STORE = "ga-arc-push";
const PUSH_MODES = ["each", "one", "none"];
/** @type {Record<number, number>} */
const WIDTH = { 2: 380, 4: 760 }; // px at most, as wide as the grid 64 and 128
const TICKS = 1024; // a real arc's encoders: ticks per turn
const TICKS_PER_PX = 1; // scroll: about a full turn per 1000 px, close to the face's knobs
const CELL = 100; // each ring's square in the SVG
const R_LED_IN = 29; // each LED is a thin rounded bar pointing out from the middle,
const R_LED_OUT = 39; // from this radius to this one, as on a real arc
const LED_W = 1.6; // its width
const R_CAP = 22; // the middle: click here to push
const NS = "http://www.w3.org/2000/svg";

const bar = /** @type {HTMLElement} */ (document.getElementById("arc-bar"));
const note = /** @type {HTMLElement} */ (document.getElementById("arc-note"));
const wrap = /** @type {HTMLElement} */ (document.getElementById("arc-wrap"));
const svg = /** @type {SVGSVGElement} */ (/** @type {unknown} */ (document.getElementById("arc")));

let rings = 0;
/** @type {SVGElement[]} */
let leds = [];
/** @type {SVGElement[]} */
let caps = [];
/** @type {number[]} */
let shown = [];
let restored = false;
let push = "each";
try {
  const p = localStorage.getItem(PUSH_STORE);
  if (p && PUSH_MODES.includes(p)) push = p;
} catch { /* private window */ }

function post(/** @type {string} */ path) {
  return fetch(path, { method: "POST", headers: HEADERS }).catch(() => null);
}

function setSize(/** @type {number} */ n) {
  try { localStorage.setItem(STORE, String(n)); } catch { /* private window */ }
  post(`/api/arc?size=${n}`);
}

// ---- turning: ticks gathered per ring and sent once a frame ----

/** @type {number[]} */
let pending = [];
let flushing = false;

function turn(/** @type {number} */ n, /** @type {number} */ ticks) {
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
function locate(/** @type {PointerEvent | WheelEvent} */ e) {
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

svg.addEventListener(
  "wheel",
  (e) => {
    const at = locate(e);
    if (!at) return;
    e.preventDefault();
    // deltaMode 1 is lines, 2 is pages: turn both into pixels (as face.js does)
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 16 * 20 : 1;
    turn(at.n, -e.deltaY * scale * TICKS_PER_PX);
  },
  { passive: false },
);

// ---- the push keys: held from any source (a pointer, a latch), as grid.js does ----

/** @type {Map<number, Set<string>>} ring -> what holds its key down */
const held = new Map();

function press(/** @type {number} */ n, /** @type {string} */ source, /** @type {boolean} */ down) {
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
function keyFor(/** @type {number} */ n) {
  return push === "none" ? -1 : push === "one" ? 0 : n;
}

function setPush(/** @type {string} */ mode) {
  releaseAll();
  push = mode;
  try { localStorage.setItem(PUSH_STORE, mode); } catch { /* private window */ }
  svg.classList.toggle("nokey", mode === "none");
  for (const a of bar.querySelectorAll("a[data-push]")) {
    a.classList.toggle("on", /** @type {HTMLElement} */ (a).dataset.push === mode);
  }
}

/** @type {Map<number, {n: number, key: boolean, angle: number}>} pointer id -> what it is doing; n is the key's number when key */
const drags = new Map();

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
function pointerUp(/** @type {PointerEvent} */ e) {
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

function el(/** @type {string} */ name, /** @type {Record<string, string | number>} */ attrs) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

function build(/** @type {number} */ n) {
  releaseAll();
  held.clear();
  rings = n;
  pending = [];
  wrap.style.setProperty("--arc-w", `${WIDTH[n] ?? 760}px`);
  svg.setAttribute("viewBox", `0 0 ${n * CELL} ${CELL}`);
  leds = [];
  caps = [];
  shown = [];
  const frag = document.createDocumentFragment();
  for (let r = 0; r < n; r++) {
    const cx = (r + 0.5) * CELL, cy = CELL / 2;
    // LED 0 at the top, counting clockwise, as on the hardware
    for (let i = 0; i < 64; i++) {
      const dot = el("rect", {
        class: "led",
        x: cx - LED_W / 2,
        y: cy - R_LED_OUT,
        width: LED_W,
        height: R_LED_OUT - R_LED_IN,
        rx: LED_W / 2,
        transform: `rotate(${(i * 360) / 64} ${cx} ${cy})`,
      });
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

/** how lit an LED looks, 0-1: as grid.js, level 1 still visible, scaled by intensity */
function light(/** @type {number} */ level, /** @type {number} */ intensity) {
  if (level <= 0) return 0;
  return (0.12 + 0.88 * (level / 15)) * ((intensity + 1) / 16);
}

/** @param {{size: number, rings?: number, intensity?: number, claimed?: boolean, levels?: string}} s */
function draw(s) {
  for (const a of bar.querySelectorAll("a[data-size]")) {
    a.classList.toggle("on", Number(/** @type {HTMLElement} */ (a).dataset.size) === s.size);
  }
  if (!s.size || !s.rings || !s.levels) {
    wrap.hidden = true;
    if (rings) { releaseAll(); rings = 0; leds = []; caps = []; svg.replaceChildren(); }
    note.textContent = "";
    return;
  }
  wrap.hidden = false;
  if (s.rings !== rings || leds.length !== s.rings * 64) build(s.rings);
  const inten = s.intensity ?? 15;
  for (let i = 0; i < leds.length; i++) {
    const v = Math.round(light(parseInt(s.levels[i], 16) || 0, inten) * 1000);
    if (v !== shown[i]) {
      shown[i] = v;
      leds[i].style.setProperty("--l", String(v / 1000));
    }
  }
  note.textContent = s.claimed ? `monome arc ${s.size} virtual` : "waiting for norns to find it";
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
  bar.hidden = false;
  for (const a of bar.querySelectorAll("a[data-size]")) {
    a.addEventListener("click", () => setSize(Number(/** @type {HTMLElement} */ (a).dataset.size)));
  }
  for (const a of bar.querySelectorAll("a[data-push]")) {
    a.addEventListener("click", () => setPush(/** @type {HTMLElement} */ (a).dataset.push || "each"));
  }
  setPush(push);
  const es = new EventSource("/api/arc/events");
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
    // face-server stopped or restarted; EventSource reconnects by itself
    releaseAll();
    note.textContent = "arc link lost, reconnecting";
  };
}

start();
