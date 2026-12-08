// face.ts - the norns face in a browser window, linked to matron.
//
// matron (portable build) listens on ws://127.0.0.1:5558 (face_link.c). It
// sends a binary frame whenever the panel changes; this page sends back
//   "k <n> <z>"  key n (1-3) down (1) or up (0)
//   "e <n> <d>"  encoder n (1-3) turned d detents
//   "h"          hello: send the current frame
// matron posts those as the same key and encoder events the device's own
// controls make.
//
// The norns is a skin: skin.json gives the size of every part (the body, the
// jacks, the glass, the keys and knobs) and where the screen and the six
// controls are, and norns-art.ts draws it from those numbers in the theme's
// colours. A skin can bring its own SVG instead (`art`). Swap skins with
// ?skin=name (a folder in skins/).

import { ENCMAP, forPageUI, hold, keyFor } from "./keys";
import { W, H, MODE, parseFrame, render, hexToLinear, type Frame } from "./light";
import { statusLine } from "./live-text";
import { keyLight, knobLight, knobTurned, screenSpill } from "./face-lights";
import { listenForEnding, onEnding, type Ending } from "./run-ending";
import { drawNorns, type LabelSpec, type NornsArtSpec, type RectSpec } from "./norns-art";
import { FADE_MS, TV_OFF_MS, fadeFrame, seeded, shownLevels, tvOffFrame } from "./tv-off";

const params = new URLSearchParams(location.search);
const SKIN = params.get("skin") || "black";
const URL_ = params.get("matron") || "ws://127.0.0.1:5558";
/** which norns this face is, for a skin's label ({name} in its lines): A unless ?name= says */
const NAME = params.get("name") || "A";
// level 1's glow, to match the device by eye (light.ts GLOW until photos calibrate it)
const glowParam = parseFloat(params.get("glow") ?? "");
const GLOW_ = Number.isFinite(glowParam) ? glowParam : undefined;
const PX_PER_DETENT_WHEEL = 40; // wheel or trackpad scroll per encoder step
const PX_PER_DETENT_DRAG = 12; // pointer drag per encoder step
const DEG_PER_DETENT = 15; // only for the marker on the knob
// the turn mark, in the skin's own units (the black art is 1 unit per Figma px):
// a rounded line, 5 wide by 15 tall, in the LED colour (--norns-light)
const MARKER_W = 5;
const MARKER_H = 15;

const link = document.getElementById("link") as HTMLElement;
const linkText = statusLine(
  "link",
  document.getElementById("status") as HTMLElement,
  document.getElementById("link-text") as HTMLElement,
);
const device = document.getElementById("device") as HTMLElement;

let ws: WebSocket | null = null;
/** keys that were down when the link dropped */
const stuck = new Set<number>();
let frames = 0;

function send(msg: string) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(msg);
}

// ---- keys: held from any source (pointer, keyboard, latch) ----------------

/** sources holding each key down, so a click and a keypress don't fight */
const held: Record<number, Set<string>> = { 1: new Set(), 2: new Set(), 3: new Set() };
const keyEls: Record<number, SVGElement> = {};

function press(n: number, source: string, down: boolean) {
  if (hold(held[n], source, down)) {
    const now = held[n].size > 0;
    send(`k ${n} ${now ? 1 : 0}`);
    keyEls[n]?.classList.toggle("down", now);
  }
}

function releaseAll() {
  for (const n of [1, 2, 3]) for (const s of [...held[n]]) press(n, s, false);
}

// ---- encoders: one event per detent, as the device's encoders send ------
// (batching detents into one "e n 5" would change what scripts and the
// menu's acceleration see)

const angle: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
const markerEls: Record<number, SVGElement> = {};

function turn(n: number, d: number) {
  const step = d > 0 ? 1 : -1;
  for (let i = 0; i < Math.abs(d); i++) send(`e ${n} ${step}`);
  angle[n] += d * DEG_PER_DETENT;
  markerEls[n]?.setAttribute("transform", `rotate(${angle[n]})`);
  knobTurned(n, d, angle[n]);
}

// ---- skin ---------------------------------------------------------------

const SVGNS = "http://www.w3.org/2000/svg";

/** skin.json: the norns' parts, the screen and the controls, all in the skin's own units
 * (the viewBox). The parts (NornsArtSpec) are drawn by norns-art.ts, unless `art` names an
 * SVG to show instead, drawn in the same units. */
interface Skin extends Partial<Omit<NornsArtSpec, "glass">> {
  /** an SVG in the skin's folder to show instead of drawing the parts (optional) */
  art?: string;
  viewBox: [number, number, number, number];
  screen: { x: number; y: number; w: number; h: number };
  /** the glass round the screen, also the screenshot's margin (a drawn skin needs it; an `art`
   * skin without it gets no margin) */
  glass?: RectSpec;
  /** a description of the skin, for whoever reads skin.json (not shown on the page) */
  note?: string;
  controls: Record<string, { cx: number; cy: number; r: number }>;
  /** the widest the face is drawn, in page px (the black norns is 760); the shield is narrower,
   * so both are drawn at one scale beside the grid and arc */
  width?: number;
  /** small text printed on the body, {name} standing for the norns' name (optional) */
  label?: LabelSpec;
}

/** the parts to draw, or null when the skin doesn't give them all */
function artSpec(skin: Skin): NornsArtSpec | null {
  const { body, jacks, glass, key, enc } = skin;
  return body && jacks && glass && key && enc ? { body, jacks, glass, key, enc } : null;
}

/** linear r, g, b of a CSS colour (the theme's --screen-pixel), whatever its notation: the
 * browser draws it and reads the pixel back. White if it isn't a colour. */
function colorToLinear(css: string): number[] {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx || !css) return hexToLinear("#ffffff");
  ctx.fillStyle = "#ffffff";
  ctx.fillStyle = css;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return hexToLinear("#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1));
}

interface Face {
  canvas: HTMLCanvasElement;
  tint: number[];
  /** the screen's light on the panel round the glass, from each drawn frame (face-lights.ts) */
  spill: (rgba: Uint8ClampedArray) => void;
}

let screen: HTMLCanvasElement | null = null;
/** the 128 x 64 screen canvas, once the skin has loaded (the control bar's screenshot) */
export function screenCanvas(): HTMLCanvasElement | null {
  return screen;
}

/** how far the glass reaches past the screen, in screen pixels (each side the same: the
 * average of left and right, and of top and bottom), so a screenshot can keep the black margin
 * the screen has on the device. Zero until the skin has loaded, or if it gives no glass. */
export interface GlassMargin {
  x: number;
  y: number;
}
let glass: GlassMargin = { x: 0, y: 0 };
export function screenGlass(): GlassMargin {
  return glass;
}

/** the norns' art and where the screen sits on it, in the skin's units, for a screenshot or
 * recording of the whole device (null until the skin has loaded, or if it has no art) */
export interface DeviceArt {
  svg: SVGSVGElement;
  viewBox: [number, number, number, number];
  screen: { x: number; y: number; w: number; h: number };
}
let art: DeviceArt | null = null;
export function deviceArt(): DeviceArt | null {
  return art;
}

/** each frame the screen draws, as the canvas's own RGBA (128 x 64 x 4), for the control bar's
 * recording. Only drawn frames: a still screen sends none, so a listener holds the last one. */
type FrameListener = (rgba: Uint8ClampedArray) => void;
const frameListeners = new Set<FrameListener>();
let lastPixels: Uint8ClampedArray | null = null;
export function onScreenFrame(fn: FrameListener): () => void {
  frameListeners.add(fn);
  return () => frameListeners.delete(fn);
}
/** what the screen shows now (null before the first frame); the listener's array is reused */
export function screenPixels(): Uint8ClampedArray | null {
  return lastPixels;
}

async function loadSkin(): Promise<Face> {
  const base = `skins/${SKIN}/`;
  const skin: Skin = await (await fetch(base + "skin.json")).json();
  const [vx, vy, vw, vh] = skin.viewBox;
  device.style.aspectRatio = `${vw} / ${vh}`;
  if (skin.width) device.dataset.w = String(skin.width);

  const artBox = document.createElement("div");
  artBox.className = "layer";
  const parts = artSpec(skin);
  if (skin.art || !parts) {
    artBox.innerHTML = skin.art ? await (await fetch(base + skin.art)).text() : "";
    const svg = artBox.querySelector("svg");
    svg?.setAttribute("width", "100%");
    svg?.setAttribute("height", "100%");
    if (!skin.art) console.error(`grey-area face: skin ${SKIN} has neither art nor all its parts`);
  } else {
    const label = skin.label && { ...skin.label, lines: skin.label.lines.map((l) => l.replaceAll("{name}", NAME)) };
    artBox.appendChild(drawNorns(parts, skin.controls, skin.viewBox, label));
  }
  device.appendChild(artBox);
  const artSvg = artBox.querySelector("svg");
  if (artSvg) art = { svg: artSvg, viewBox: skin.viewBox, screen: skin.screen };

  // the screen's light round the glass: a layer between the art and the screen canvas
  const s = skin.screen;
  if (skin.glass) {
    const g = skin.glass;
    const unit = s.w / W; // skin units per screen pixel
    glass = {
      x: (s.x - g.x + (g.x + g.w - (s.x + s.w))) / 2 / unit,
      y: (s.y - g.y + (g.y + g.h - (s.y + s.h))) / 2 / unit,
    };
  }
  const spillLayer = document.createElementNS(SVGNS, "svg") as SVGSVGElement;
  spillLayer.setAttribute("viewBox", skin.viewBox.join(" "));
  spillLayer.setAttribute("class", "layer lights");
  spillLayer.setAttribute("aria-hidden", "true");
  // a lit pixel's colour is the theme's (theme.css)
  const spill = screenSpill(spillLayer, s, "var(--screen-pixel)");
  device.appendChild(spillLayer);

  // the screen: a 128 x 64 canvas scaled up without smoothing
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  canvas.className = "screen";
  // a name for screen readers; attributes don't touch the pixels
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "norns screen");
  Object.assign(canvas.style, {
    left: `${((s.x - vx) / vw) * 100}%`,
    top: `${((s.y - vy) / vh) * 100}%`,
    width: `${(s.w / vw) * 100}%`,
    height: `${(s.h / vh) * 100}%`,
  });
  device.appendChild(canvas);
  screen = canvas;

  // the controls: a transparent overlay in the art's own coordinates
  const over = document.createElementNS(SVGNS, "svg");
  over.setAttribute("viewBox", skin.viewBox.join(" "));
  over.setAttribute("class", "layer controls");
  for (const [id, c] of Object.entries(skin.controls)) {
    const n = Number(id.slice(1));
    const g = document.createElementNS(SVGNS, "g");
    g.setAttribute("transform", `translate(${c.cx} ${c.cy})`);
    g.setAttribute("class", `control ${id[0] === "k" ? "key" : "enc"}`);
    const hit = document.createElementNS(SVGNS, "circle");
    hit.setAttribute("r", String(c.r));
    hit.setAttribute("class", "hit");
    g.appendChild(hit);
    const title = document.createElementNS(SVGNS, "title");
    title.textContent = id.toUpperCase();
    g.appendChild(title);
    if (id[0] === "k") {
      keyLight(g, c.r);
      keyEls[n] = g;
      wireKey(g, n);
    } else {
      knobLight(g, c.r, n);
      // the real knobs have no marker; this only shows a turn
      const marker = document.createElementNS(SVGNS, "rect");
      marker.setAttribute("x", String(-MARKER_W / 2));
      marker.setAttribute("y", String(-c.r * 0.64 - MARKER_H / 2));
      marker.setAttribute("width", String(MARKER_W));
      marker.setAttribute("height", String(MARKER_H));
      marker.setAttribute("rx", String(MARKER_W / 2));
      marker.setAttribute("class", "marker");
      const spin = document.createElementNS(SVGNS, "g");
      spin.appendChild(marker);
      g.appendChild(spin);
      markerEls[n] = spin;
      wireEncoder(g, n);
    }
    over.appendChild(g);
  }
  device.appendChild(over);
  if (params.has("hits")) device.classList.add("show-hits");

  const pixel = getComputedStyle(document.documentElement).getPropertyValue("--screen-pixel").trim();
  return { canvas, tint: colorToLinear(pixel), spill };
}

function wireKey(el: SVGElement, n: number) {
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    // shift-click latches the key down (click again to let go), so two keys
    // can be held with one mouse
    if (e.shiftKey) {
      press(n, "latch", !held[n].has("latch"));
      return;
    }
    el.setPointerCapture(e.pointerId);
    press(n, `p${e.pointerId}`, true);
  });
  const up = (e: PointerEvent) => press(n, `p${e.pointerId}`, false);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
}

function wireEncoder(el: SVGElement, n: number) {
  let wheel = 0;
  el.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      // scrolling up (or two fingers up on a trackpad) turns clockwise
      // deltaMode 1 is lines, 2 is pages: turn both into pixels
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 16 * 20 : 1;
      wheel -= e.deltaY * scale;
      const d = Math.trunc(wheel / PX_PER_DETENT_WHEEL);
      if (d !== 0) {
        wheel -= d * PX_PER_DETENT_WHEEL;
        turn(n, d);
      }
    },
    { passive: false },
  );
  // drag up or right to turn clockwise
  let drag: { id: number; acc: number; x: number; y: number } | null = null;
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, acc: 0, x: e.clientX, y: e.clientY };
    el.classList.add("active");
  });
  el.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.acc += e.clientX - drag.x - (e.clientY - drag.y);
    drag.x = e.clientX;
    drag.y = e.clientY;
    const d = Math.trunc(drag.acc / PX_PER_DETENT_DRAG);
    if (d !== 0) {
      drag.acc -= d * PX_PER_DETENT_DRAG;
      turn(n, d);
    }
  });
  const end = () => {
    drag = null;
    el.classList.remove("active");
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
}

// ---- keyboard ---------------------------------------------------------

window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (forPageUI(e)) return; // typed into a menu, the panel or a field (keys.ts)
  const k = keyFor(e.code);
  if (k) {
    // also keeps Space from scrolling the page or pressing a focused button (Enter still does)
    e.preventDefault();
    // each key is its own source, so Space and 1 both down keep K1 held until both are up
    if (!e.repeat) press(k, e.code, true);
    return;
  }
  const enc = ENCMAP[e.code];
  if (enc) {
    e.preventDefault();
    turn(enc[0], enc[1]); // holding the key keeps turning, at the key repeat rate
  }
});
window.addEventListener("keyup", (e) => {
  const k = keyFor(e.code);
  if (!k) return;
  // a button presses itself on Space's key up, so the up needs stopping too, while Space was
  // holding K1 (it wasn't if it went down in a menu or a field)
  if (held[k].has(e.code)) e.preventDefault();
  press(k, e.code, false);
});
// a key held while the window loses focus would otherwise stay down in matron
window.addEventListener("blur", releaseAll);

// ---- link -----------------------------------------------------------

/** the link line at the top left: its text, and its dot's colour (ok, wait or error). The text
 * is announced once per change and shimmers while it waits (live-text.ts). It is one word, next
 * to the logo; the hover text adds matron's address (and is all there is on narrow windows,
 * where only the dot shows) */
function setStatus(text: string, state: string, hover = `${text} - matron at ${URL_}`) {
  linkText(text, state);
  link.title = hover;
  link.dataset.state = state;
  // the key and knob rings breathe faintly until matron answers (face-lights.ts)
  device.classList.toggle("waiting", state === "wait");
}

/** true between a lost link and the next one: the line keeps saying "Reconnecting" through
 * the retries, rather than flipping to "Connecting" and back every second */
let retrying = false;

/** why Grey Area went, when the run script said (run-ending.ts): "stop" until the next
 * start, "restart" while it comes back, "" when it didn't say (matron alone went) */
let ending: "" | Ending = "";
/** a restart that hasn't come back in this long has failed somewhere (the terminal or
 * lifecycle.log says where): the line goes back to Reconnecting rather than shimmer forever */
const RESTART_MS = 60000;
let restartTimer = 0;

/** the line while the link is down: Stopped and Restarting say what the run script is doing;
 * otherwise matron went on its own, and the page keeps trying */
function showDown() {
  if (ending === "stop") setStatus("Stopped", "off", "Stopped - start again with grey-area/run");
  else setStatus(ending === "restart" ? "Restarting" : "Reconnecting", "wait");
}

onEnding((why) => {
  ending = why;
  clearTimeout(restartTimer);
  if (why === "stop") switchOff();
  if (why === "restart") {
    restartTimer = window.setTimeout(() => {
      ending = "";
      if (!(ws && ws.readyState === WebSocket.OPEN)) showDown();
    }, RESTART_MS);
  }
  // the link may still be up for a moment: matron is stopped at the same time as the server
  if (!(ws && ws.readyState === WebSocket.OPEN)) showDown();
});

/** the server says why it is going on the grid's and arc's streams; with no virtual grid or
 * arc neither is open, so listen on a stream of its own (run-ending.ts). Served by any other
 * static server /api/info doesn't answer, and the line says Reconnecting as before. */
async function watchRun() {
  try {
    const r = await fetch("/api/info", { headers: { "X-Grey-Area": "1" }, cache: "no-store" });
    if (!r.ok || (await r.json()).grid) return;
  } catch {
    return;
  }
  listenForEnding(new EventSource("/api/run/events"));
}

// ---- switching off ----------------------------------------------------

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let onScreen: Face | null = null;
/** the last frame matron sent, which the switch-off starts from */
let lastFrame: Frame | null = null;
/** the switch-off's animation frame while it plays: matron's own frames are ignored meanwhile */
let offRaf = 0;
let switchingOff = false;

/** the screen goes off like an old TV (tv-off.ts), or fades under reduced motion. Page only:
 * the run script is already stopping Grey Area, so this never holds it up. */
function switchOff() {
  const face = onScreen;
  if (!face || !lastFrame || switchingOff) return;
  switchingOff = true;
  const ctx = face.canvas.getContext("2d") as CanvasRenderingContext2D;
  const img = ctx.createImageData(W, H);
  const from = shownLevels(lastFrame);
  // drawn with the last frame's panel settings, so the greys match what was showing
  const f: Frame = { ...lastFrame, on: true, mode: MODE.NORMAL, pixels: new Uint8Array(W * H) };
  const fade = reducedMotion.matches;
  const length = fade ? FADE_MS : TV_OFF_MS;
  const rand = seeded(Date.now());
  const start = performance.now();
  const step = () => {
    const t = performance.now() - start;
    if (fade) fadeFrame(t, from, f.pixels);
    else tvOffFrame(t, from, rand, f.pixels);
    render(f, face.tint, img.data, GLOW_);
    ctx.putImageData(img, 0, 0);
    face.spill(img.data);
    offRaf = t < length ? requestAnimationFrame(step) : 0;
  };
  offRaf = requestAnimationFrame(step);
}

function connect(face: Face) {
  onScreen = face;
  const ctx = face.canvas.getContext("2d") as CanvasRenderingContext2D;
  const img = ctx.createImageData(W, H);
  if (!retrying) setStatus("Connecting", "wait");
  // matron's socket is a nanomsg bus, which only answers this subprotocol
  ws = new WebSocket(URL_, "bus.sp.nanomsg.org");
  ws.binaryType = "arraybuffer";
  ws.onopen = () => {
    retrying = false;
    ending = "";
    // back on: matron's frames draw again, over whatever the switch-off left
    cancelAnimationFrame(offRaf);
    switchingOff = false;
    clearTimeout(restartTimer);
    setStatus("Connected", "ok");
    // a key that was down when the link dropped never got its key up
    for (const n of stuck) send(`k ${n} 0`);
    stuck.clear();
    send("h");
  };
  ws.onmessage = (ev) => {
    if (!(ev.data instanceof ArrayBuffer)) return;
    const f = parseFrame(ev.data);
    if (!f) return;
    lastFrame = f;
    if (switchingOff) return;
    render(f, face.tint, img.data, GLOW_);
    ctx.putImageData(img, 0, 0);
    face.spill(img.data);
    frames++;
    lastPixels = img.data;
    for (const fn of frameListeners) fn(img.data);
  };
  ws.onclose = () => {
    // keys held here are gone with the link: clear our side, and send their
    // key up as soon as the link is back
    for (const n of [1, 2, 3]) {
      if (held[n].size > 0) stuck.add(n);
      held[n].clear();
      keyEls[n]?.classList.remove("down");
    }
    retrying = true;
    showDown();
    setTimeout(() => connect(face), 1000);
  };
}

watchRun();
loadSkin()
  .then((face) => connect(face))
  .catch((err) => {
    console.error(err);
    // the line stays short; the hover text (and the console) has the details, not matron's address
    setStatus(`Can't load skin "${SKIN}"`, "error", `Can't load skin "${SKIN}": ${err}`);
  });

// for the screenshot loop and tests
Object.assign(window, { gaFace: { frames: () => frames, turn, press } });
