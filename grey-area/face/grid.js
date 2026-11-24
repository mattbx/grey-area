// @ts-check
// grid.js - a virtual monome grid under the norns face.
//
// face-server.py runs the grid as a serialosc device that matron finds the way it finds a
// real grid reached through serialosc (it answers serialosc's /serialosc/list on 12012), so
// scripts see "monome 128 virtual" in grid.devices and on a grid port like any other grid.
// This page only draws it and presses its keys:
//   GET  /api/grid/events        live LED levels (server-sent events)
//   POST /api/grid?size=N        on as a 64, 128 or 256, or off (0)
//   POST /api/grid/key?x=&y=&z=  a key down or up (0-based, as serialosc's)
// Shown only when the page is served by face-server.py. The size picked last is remembered
// in this browser and turned on again when the page opens.

const HEADERS = { "X-Grey-Area": "1" };
const STORE = "ga-grid-size";
const WIDTH = { 64: 380, 128: 760, 256: 600 }; // px at most; the window may be narrower

const bar = /** @type {HTMLElement} */ (document.getElementById("grid-bar"));
const note = /** @type {HTMLElement} */ (document.getElementById("grid-note"));
const wrap = /** @type {HTMLElement} */ (document.getElementById("grid-wrap"));
const gridEl = /** @type {HTMLElement} */ (document.getElementById("grid"));

let cols = 0, rows = 0;
/** @type {HTMLElement[]} */
let cells = [];
/** @type {number[]} */
let shown = [];
let restored = false;

function post(/** @type {string} */ path) {
  return fetch(path, { method: "POST", headers: HEADERS }).catch(() => null);
}

function setSize(/** @type {number} */ n) {
  try { localStorage.setItem(STORE, String(n)); } catch { /* private window */ }
  post(`/api/grid?size=${n}`);
}

// ---- keys: held from any source (a pointer, a latch), as face.js does for K1-K3 ----

/** @type {Map<number, Set<string>>} key index -> what holds it down */
const held = new Map();
/** @type {Map<number, number>} pointer id -> key index it pressed */
const byPointer = new Map();

function press(/** @type {number} */ i, /** @type {string} */ source, /** @type {boolean} */ down) {
  if (i < 0 || i >= cells.length) return;
  let set = held.get(i);
  if (!set) held.set(i, (set = new Set()));
  const was = set.size > 0;
  if (down) set.add(source);
  else set.delete(source);
  const now = set.size > 0;
  if (now !== was) {
    post(`/api/grid/key?x=${i % cols}&y=${Math.floor(i / cols)}&z=${now ? 1 : 0}`);
    cells[i]?.classList.toggle("down", now);
  }
}

function releaseAll() {
  for (const [i, set] of held) for (const s of [...set]) press(i, s, false);
  byPointer.clear();
}

function cellIndex(/** @type {EventTarget | null} */ t) {
  const el = /** @type {HTMLElement | null} */ (t instanceof HTMLElement ? t.closest(".cell") : null);
  return el ? Number(el.dataset.i) : -1;
}

gridEl.addEventListener("pointerdown", (e) => {
  const i = cellIndex(e.target);
  if (i < 0) return;
  e.preventDefault();
  if (e.shiftKey) {
    // shift-click latches a key down (click again to let go), so one mouse can hold several
    press(i, "latch", !held.get(i)?.has("latch"));
    return;
  }
  gridEl.setPointerCapture(e.pointerId);
  byPointer.set(e.pointerId, i);
  press(i, `p${e.pointerId}`, true);
});
function pointerUp(/** @type {PointerEvent} */ e) {
  const i = byPointer.get(e.pointerId);
  if (i === undefined) return;
  byPointer.delete(e.pointerId);
  press(i, `p${e.pointerId}`, false);
}
gridEl.addEventListener("pointerup", pointerUp);
gridEl.addEventListener("pointercancel", pointerUp);
gridEl.addEventListener("lostpointercapture", pointerUp);
gridEl.addEventListener("contextmenu", (e) => e.preventDefault());
window.addEventListener("blur", releaseAll);

// ---- drawing ----

function build(/** @type {number} */ c, /** @type {number} */ r, /** @type {number} */ size) {
  releaseAll();
  held.clear();
  cols = c;
  rows = r;
  gridEl.style.setProperty("--cols", String(c));
  wrap.style.setProperty("--grid-w", `${WIDTH[size] ?? 760}px`);
  wrap.style.setProperty("--aspect", `${c} / ${r}`);
  cells = [];
  shown = [];
  const frag = document.createDocumentFragment();
  for (let i = 0; i < c * r; i++) {
    const el = document.createElement("div");
    el.className = "cell";
    el.dataset.i = String(i);
    frag.appendChild(el);
    cells.push(el);
    shown.push(-1);
  }
  gridEl.replaceChildren(frag);
}

/** how lit a key looks, 0-1: level 1 still visible, 15 full, scaled by led/intensity */
function light(/** @type {number} */ level, /** @type {number} */ intensity) {
  if (level <= 0) return 0;
  return (0.12 + 0.88 * (level / 15)) * ((intensity + 1) / 16);
}

/** @param {{size: number, cols?: number, rows?: number, intensity?: number, claimed?: boolean, levels?: string}} s */
function draw(s) {
  for (const a of bar.querySelectorAll("a[data-size]")) {
    a.classList.toggle("on", Number(/** @type {HTMLElement} */ (a).dataset.size) === s.size);
  }
  if (!s.size || !s.cols || !s.rows || !s.levels) {
    wrap.hidden = true;
    if (cells.length) { releaseAll(); cells = []; cols = rows = 0; gridEl.replaceChildren(); }
    note.textContent = "";
    return;
  }
  wrap.hidden = false;
  if (s.cols !== cols || s.rows !== rows || cells.length !== s.cols * s.rows) build(s.cols, s.rows, s.size);
  const inten = s.intensity ?? 15;
  for (let i = 0; i < cells.length; i++) {
    const v = Math.round(light(parseInt(s.levels[i], 16) || 0, inten) * 1000);
    if (v !== shown[i]) {
      shown[i] = v;
      cells[i].style.setProperty("--l", String(v / 1000));
    }
  }
  note.textContent = s.claimed ? `monome ${s.size} virtual, ${s.cols}x${s.rows}` : "waiting for norns to find it";
}

// ---- start: only with face-server.py, which says whether it has a grid ----

async function start() {
  let info;
  try {
    const r = await fetch("/api/info", { headers: HEADERS });
    if (!r.ok) return;
    info = await r.json();
  } catch {
    return;
  }
  if (!info.grid) return;
  bar.hidden = false;
  for (const a of bar.querySelectorAll("a[data-size]")) {
    a.addEventListener("click", () => setSize(Number(/** @type {HTMLElement} */ (a).dataset.size)));
  }
  const es = new EventSource("/api/grid/events");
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
    note.textContent = "grid link lost, reconnecting";
  };
}

start();
