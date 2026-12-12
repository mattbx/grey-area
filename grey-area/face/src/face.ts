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
//
// Two norns: while norns b runs (grey-area/run b start; the face server's /api/info says so),
// the page shows both, as two shield faces side by side in the norns block, A on the left. B's
// face links to its own matron (ws://127.0.0.1:5658). The keyboard plays the focused face
// (click a face to focus it); the pointer plays whichever face it is on. When b has been gone
// a while, the page goes back to the one norns face, drawn exactly as before. A page opened
// with ?matron= or ?skin= shows that one face only.

import { ENCMAP, forPageUI, hold, keyFor } from "./keys";
import { W, H, MODE, parseFrame, render, hexToLinear, type Frame } from "./light";
import { statusLine } from "./live-text";
import { forgetKnob, keyLight, knobLight, knobTurned, screenSpill, type Knob } from "./face-lights";
import { listenForEnding, onEnding, type Ending } from "./run-ending";
import { drawNorns, type LabelSpec, type NornsArtSpec, type RectSpec } from "./norns-art";
import { FADE_MS, TV_OFF_MS, fadeFrame, seeded, shownLevels, tvOffFrame } from "./tv-off";
import { pairBox } from "./layout";

const params = new URLSearchParams(location.search);
const SKIN = params.get("skin") || "black";
const URL_ = params.get("matron") || "ws://127.0.0.1:5558";
/** which norns this face is, for a skin's label ({name} in its lines): A unless ?name= says */
const NAME = params.get("name") || "A";
/** norns b's face link (m0-mac.sh: every port + 100) */
const URL_B = "ws://127.0.0.1:5658";
/** the skin both faces wear while two norns run */
const PAIR_SKIN = "shield";
/** the gap between the two faces, in px at their natural size */
const PAIR_GAP = 24;
/** only the plain page follows norns b: one opened for a given matron or skin shows that alone */
const FOLLOW_B = !params.has("matron") && !params.has("skin");
/** how often the page asks whether norns b runs, and how long b must be gone before its face
 * goes (a restart of b, or of both, takes longer than one ask) */
const ASK_B_MS = 2000;
const B_GONE_MS = 20000;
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
/** the norns block devices.ts places: one face, or (two norns) a face for each */
const device = document.getElementById("device") as HTMLElement;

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

/** how far the glass reaches past the screen, in screen pixels (each side the same: the
 * average of left and right, and of top and bottom), so a screenshot can keep the black margin
 * the screen has on the device. Zero until the skin has loaded, or if it gives no glass. */
export interface GlassMargin {
  x: number;
  y: number;
}

/** the norns' art and where the screen sits on it, in the skin's units, for a screenshot or
 * recording of the whole device (null until the skin has loaded, or if it has no art) */
export interface DeviceArt {
  svg: SVGSVGElement;
  viewBox: [number, number, number, number];
  screen: { x: number; y: number; w: number; h: number };
}

/** each frame the screen draws, as the canvas's own RGBA (128 x 64 x 4), for the control bar's
 * recording. Only drawn frames: a still screen sends none, so a listener holds the last one. */
type FrameListener = (rgba: Uint8ClampedArray) => void;
const frameListeners = new Set<FrameListener>();

// ---- the faces on the page ----------------------------------------------

/** the faces shown: one, or A and B while two norns run (A first) */
let faces: FaceView[] = [];
/** the face the keyboard plays, and the control bar's screenshot and recording show */
let focused: FaceView | null = null;

/** the focused face's 128 x 64 screen canvas, once its skin has loaded (the control bar's
 * screenshot) */
export function screenCanvas(): HTMLCanvasElement | null {
  return focused?.canvas ?? null;
}
export function screenGlass(): GlassMargin {
  return focused?.glass ?? { x: 0, y: 0 };
}
export function deviceArt(): DeviceArt | null {
  return focused?.art ?? null;
}
export function onScreenFrame(fn: FrameListener): () => void {
  frameListeners.add(fn);
  return () => frameListeners.delete(fn);
}
/** what the focused screen shows now (null before the first frame); the listener's array is
 * reused */
export function screenPixels(): Uint8ClampedArray | null {
  return focused?.lastPixels ?? null;
}

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

interface FaceOptions {
  /** matron's face link */
  url: string;
  skin: string;
  /** the norns' name, for the skin's label */
  name: string;
  /** this face's link is the one on the link line at the top left (norns A) */
  primary: boolean;
}

/** One norns face in root, linked to one matron: its skin, screen, keys and knobs. */
class FaceView {
  canvas: HTMLCanvasElement | null = null;
  glass: GlassMargin = { x: 0, y: 0 };
  art: DeviceArt | null = null;
  lastPixels: Uint8ClampedArray | null = null;
  frames = 0;
  private ws: WebSocket | null = null;
  private closed = false;
  private retry = 0;
  /** true between a lost link and the next one: the line keeps saying "Reconnecting" through
   * the retries, rather than flipping to "Connecting" and back every second */
  private retrying = false;
  /** keys that were down when the link dropped */
  private stuck = new Set<number>();
  /** sources holding each key down (pointer, keyboard, latch), so a click and a keypress
   * don't fight */
  private held: Record<number, Set<string>> = { 1: new Set(), 2: new Set(), 3: new Set() };
  private keyEls: Record<number, SVGElement> = {};
  private angle: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
  private markerEls: Record<number, SVGElement> = {};
  private knobs: Record<number, Knob> = {};
  /** what this face put in root, taken out again by destroy */
  private added: Element[] = [];
  private tint: number[] = [1, 1, 1];
  private spill: ((rgba: Uint8ClampedArray) => void) | null = null;
  /** the last frame matron sent, which the switch-off starts from */
  private lastFrame: Frame | null = null;
  /** the switch-off's animation frame while it plays: matron's own frames are ignored meanwhile */
  private offRaf = 0;
  private switchingOff = false;

  constructor(
    readonly root: HTMLElement,
    readonly opts: FaceOptions,
  ) {}

  /** loads the skin, then links to matron */
  async start() {
    try {
      await this.loadSkin();
    } catch (err) {
      console.error(err);
      // the line stays short; the hover text (and the console) has the details, not matron's address
      const { skin } = this.opts;
      if (this.opts.primary) setStatus(`Can't load skin "${skin}"`, "error", `Can't load skin "${skin}": ${err}`);
      return;
    }
    if (!this.closed) this.connect();
  }

  /** takes the face off the page: the link closes without reconnecting, held keys go up */
  destroy() {
    this.releaseAll();
    this.closed = true;
    clearTimeout(this.retry);
    cancelAnimationFrame(this.offRaf);
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    for (const k of Object.values(this.knobs)) forgetKnob(k);
    for (const el of this.added) el.remove();
    this.added = [];
    this.root.classList.remove("waiting", "show-hits");
    // a face of two has a root of its own; the one face's is the norns block
    if (this.root !== device) this.root.remove();
  }

  private add(el: Element) {
    this.root.appendChild(el);
    this.added.push(el);
  }

  private send(msg: string) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(msg);
  }

  /** whether matron's link is up */
  linked() {
    return !!this.ws && this.ws.readyState === WebSocket.OPEN;
  }

  // ---- keys: held from any source (pointer, keyboard, latch) ----

  press(n: number, source: string, down: boolean) {
    const held = this.held[n];
    if (held && hold(held, source, down)) {
      const now = held.size > 0;
      this.send(`k ${n} ${now ? 1 : 0}`);
      this.keyEls[n]?.classList.toggle("down", now);
    }
  }

  holds(n: number, source: string) {
    return !!this.held[n]?.has(source);
  }

  releaseAll() {
    for (const n of [1, 2, 3]) for (const s of [...this.held[n]]) this.press(n, s, false);
  }

  // ---- encoders: one event per detent, as the device's encoders send ----
  // (batching detents into one "e n 5" would change what scripts and the menu's acceleration see)

  turn(n: number, d: number) {
    const step = d > 0 ? 1 : -1;
    for (let i = 0; i < Math.abs(d); i++) this.send(`e ${n} ${step}`);
    this.angle[n] += d * DEG_PER_DETENT;
    this.markerEls[n]?.setAttribute("transform", `rotate(${this.angle[n]})`);
    knobTurned(this.knobs[n], d, this.angle[n]);
  }

  // ---- skin ----

  private async loadSkin() {
    const { skin: name, name: nornsName } = this.opts;
    const base = `skins/${name}/`;
    const skin: Skin = await (await fetch(base + "skin.json")).json();
    if (this.closed) return;
    const root = this.root;
    const [vx, vy, vw, vh] = skin.viewBox;
    root.style.aspectRatio = `${vw} / ${vh}`;
    // the norns block's widest (devices.ts): 760 unless the skin says, as in index.html
    if (root === device) device.dataset.w = String(skin.width ?? 760);

    const artBox = document.createElement("div");
    artBox.className = "layer";
    const parts = artSpec(skin);
    if (skin.art || !parts) {
      artBox.innerHTML = skin.art ? await (await fetch(base + skin.art)).text() : "";
      if (this.closed) return;
      const svg = artBox.querySelector("svg");
      svg?.setAttribute("width", "100%");
      svg?.setAttribute("height", "100%");
      if (!skin.art) console.error(`grey-area face: skin ${name} has neither art nor all its parts`);
    } else {
      const label = skin.label && {
        ...skin.label,
        lines: skin.label.lines.map((l) => l.replaceAll("{name}", nornsName)),
      };
      artBox.appendChild(drawNorns(parts, skin.controls, skin.viewBox, label));
    }
    this.add(artBox);
    const artSvg = artBox.querySelector("svg");
    if (artSvg) this.art = { svg: artSvg, viewBox: skin.viewBox, screen: skin.screen };

    // the screen's light round the glass: a layer between the art and the screen canvas
    const s = skin.screen;
    if (skin.glass) {
      const g = skin.glass;
      const unit = s.w / W; // skin units per screen pixel
      this.glass = {
        x: (s.x - g.x + (g.x + g.w - (s.x + s.w))) / 2 / unit,
        y: (s.y - g.y + (g.y + g.h - (s.y + s.h))) / 2 / unit,
      };
    }
    const spillLayer = document.createElementNS(SVGNS, "svg") as SVGSVGElement;
    spillLayer.setAttribute("viewBox", skin.viewBox.join(" "));
    spillLayer.setAttribute("class", "layer lights");
    spillLayer.setAttribute("aria-hidden", "true");
    // a lit pixel's colour is the theme's (theme.css)
    this.spill = screenSpill(spillLayer, s, "var(--screen-pixel)");
    this.add(spillLayer);

    // the screen: a 128 x 64 canvas scaled up without smoothing
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    canvas.className = "screen";
    // a name for screen readers; attributes don't touch the pixels
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", root === device ? "norns screen" : `norns ${nornsName} screen`);
    Object.assign(canvas.style, {
      left: `${((s.x - vx) / vw) * 100}%`,
      top: `${((s.y - vy) / vh) * 100}%`,
      width: `${(s.w / vw) * 100}%`,
      height: `${(s.h / vh) * 100}%`,
    });
    this.add(canvas);
    this.canvas = canvas;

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
        this.keyEls[n] = g;
        this.wireKey(g, n);
      } else {
        this.knobs[n] = knobLight(g, c.r);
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
        this.markerEls[n] = spin;
        this.wireEncoder(g, n);
      }
      over.appendChild(g);
    }
    this.add(over);
    if (params.has("hits")) root.classList.add("show-hits");

    const pixel = getComputedStyle(document.documentElement).getPropertyValue("--screen-pixel").trim();
    this.tint = colorToLinear(pixel);
  }

  private wireKey(el: SVGElement, n: number) {
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      // shift-click latches the key down (click again to let go), so two keys
      // can be held with one mouse
      if (e.shiftKey) {
        this.press(n, "latch", !this.held[n].has("latch"));
        return;
      }
      el.setPointerCapture(e.pointerId);
      this.press(n, `p${e.pointerId}`, true);
    });
    const up = (e: PointerEvent) => this.press(n, `p${e.pointerId}`, false);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  }

  private wireEncoder(el: SVGElement, n: number) {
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
          this.turn(n, d);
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
        this.turn(n, d);
      }
    });
    const end = () => {
      drag = null;
      el.classList.remove("active");
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  // ---- link ----

  /** waiting for matron: the key and knob rings breathe faintly (face-lights.ts). The primary
   * face also says so on the link line. */
  private status(text: string, state: string) {
    if (this.opts.primary) setStatus(text, state);
    else this.root.classList.toggle("waiting", state === "wait");
  }

  /** the line while the link is down: Stopped and Restarting say what the run script is doing;
   * otherwise matron went on its own, and the page keeps trying */
  showDown() {
    if (!this.opts.primary) this.root.classList.toggle("waiting", ending !== "stop");
    else if (ending === "stop") setStatus("Stopped", "off", "Stopped - start again with grey-area/run");
    else setStatus(ending === "restart" ? "Restarting" : "Reconnecting", "wait");
  }

  private connect() {
    const canvas = this.canvas;
    if (!canvas || this.closed) return;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const img = ctx.createImageData(W, H);
    if (!this.retrying) this.status("Connecting", "wait");
    // matron's socket is a nanomsg bus, which only answers this subprotocol
    const ws = new WebSocket(this.opts.url, "bus.sp.nanomsg.org");
    this.ws = ws;
    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      this.retrying = false;
      if (this.opts.primary) {
        ending = "";
        clearTimeout(restartTimer);
      }
      // back on: matron's frames draw again, over whatever the switch-off left
      cancelAnimationFrame(this.offRaf);
      this.switchingOff = false;
      this.status("Connected", "ok");
      // a key that was down when the link dropped never got its key up
      for (const n of this.stuck) this.send(`k ${n} 0`);
      this.stuck.clear();
      this.send("h");
    };
    ws.onmessage = (ev) => {
      if (!(ev.data instanceof ArrayBuffer)) return;
      const f = parseFrame(ev.data);
      if (!f) return;
      this.lastFrame = f;
      if (this.switchingOff) return;
      render(f, this.tint, img.data, GLOW_);
      ctx.putImageData(img, 0, 0);
      this.spill?.(img.data);
      this.frames++;
      this.lastPixels = img.data;
      if (this === focused) for (const fn of frameListeners) fn(img.data);
    };
    ws.onclose = () => {
      // keys held here are gone with the link: clear our side, and send their
      // key up as soon as the link is back
      for (const n of [1, 2, 3]) {
        if (this.held[n].size > 0) this.stuck.add(n);
        this.held[n].clear();
        this.keyEls[n]?.classList.remove("down");
      }
      this.retrying = true;
      this.showDown();
      this.retry = window.setTimeout(() => this.connect(), 1000);
    };
  }

  /** the screen goes off like an old TV (tv-off.ts), or fades under reduced motion. Page only:
   * the run script is already stopping Grey Area, so this never holds it up. */
  switchOff() {
    const canvas = this.canvas;
    const last = this.lastFrame;
    if (!canvas || !last || this.switchingOff) return;
    this.switchingOff = true;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const img = ctx.createImageData(W, H);
    const from = shownLevels(last);
    // drawn with the last frame's panel settings, so the greys match what was showing
    const f: Frame = { ...last, on: true, mode: MODE.NORMAL, pixels: new Uint8Array(W * H) };
    const fade = reducedMotion.matches;
    const length = fade ? FADE_MS : TV_OFF_MS;
    const rand = seeded(Date.now());
    const start = performance.now();
    const step = () => {
      const t = performance.now() - start;
      if (fade) fadeFrame(t, from, f.pixels);
      else tvOffFrame(t, from, rand, f.pixels);
      render(f, this.tint, img.data, GLOW_);
      ctx.putImageData(img, 0, 0);
      this.spill?.(img.data);
      this.offRaf = t < length ? requestAnimationFrame(step) : 0;
    };
    this.offRaf = requestAnimationFrame(step);
  }
}

// ---- the link line ------------------------------------------------------

/** the link line at the top left (norns A's link): its text, and its dot's colour (ok, wait or
 * error). The text is announced once per change and shimmers while it waits (live-text.ts). It
 * is one word, next to the logo; the hover text adds matron's address (and is all there is on
 * narrow windows, where only the dot shows) */
function setStatus(text: string, state: string, hover = `${text} - matron at ${URL_}`) {
  linkText(text, state);
  link.title = hover;
  link.dataset.state = state;
  // the key and knob rings breathe faintly until matron answers (face-lights.ts): on the one
  // face, the block itself; with two, A's face
  (faces[0]?.root ?? device).classList.toggle("waiting", state === "wait");
}

/** why Grey Area went, when the run script said (run-ending.ts): "stop" until the next
 * start, "restart" while it comes back, "" when it didn't say (matron alone went) */
let ending: "" | Ending = "";
/** a restart that hasn't come back in this long has failed somewhere (the terminal or
 * lifecycle.log says where): the line goes back to Reconnecting rather than shimmer forever */
const RESTART_MS = 60000;
let restartTimer = 0;

onEnding((why) => {
  ending = why;
  clearTimeout(restartTimer);
  if (why === "stop") for (const f of faces) f.switchOff();
  if (why === "restart") {
    restartTimer = window.setTimeout(() => {
      ending = "";
      for (const f of faces) if (!f.linked()) f.showDown();
    }, RESTART_MS);
  }
  // the link may still be up for a moment: matron is stopped at the same time as the server
  for (const f of faces) if (!f.linked()) f.showDown();
});

/** the server says why it is going on the grid's and arc's streams; with no virtual grid or
 * arc neither is open, so listen on a stream of its own (run-ending.ts). Served by any other
 * static server /api/info doesn't answer, and the line says Reconnecting as before. */
function watchRun(info: Info | null) {
  if (info && !info.grid) listenForEnding(new EventSource("/api/run/events"));
}

// ---- one norns or two ---------------------------------------------------

type Mode = "one" | "two";
let mode: Mode | null = null;

/** the patch between the two faces: an arrow in the gap, A into B or B into A (none when
 * separate). Set with grey-area/run patch; the page only shows it. */
const PATCH_SHOWN: Record<string, { arrow: string; text: string }> = {
  "a-into-b": { arrow: "→", text: "A into B" },
  "b-into-a": { arrow: "←", text: "B into A" },
  "a-into-b-dry": { arrow: "→", text: "A into B, A heard too" },
};
let patchEl: HTMLElement | null = null;
let patch: string | null = null;

function showPatch() {
  if (!patchEl) return;
  const shown = (patch && PATCH_SHOWN[patch]) || null;
  patchEl.hidden = !shown;
  patchEl.textContent = shown?.arrow ?? "";
  const label = shown ? `Audio: ${shown.text}` : "";
  patchEl.title = label;
  patchEl.setAttribute("aria-label", label);
}

function focus(face: FaceView) {
  if (face === focused) return;
  // keys held on the face the keyboard leaves go up there
  focused?.releaseAll();
  focused = face;
  for (const f of faces) f.root.classList.toggle("focused", f === face);
  if (face.lastPixels) for (const fn of frameListeners) fn(face.lastPixels);
}

/** shows one face (the skin the page asks for) or two (A and B as shields) */
async function show(next: Mode) {
  if (next === mode) return;
  mode = next;
  for (const f of faces) f.destroy();
  faces = [];
  focused = null;
  patchEl?.remove();
  patchEl = null;
  device.classList.remove("waiting", "two");
  device.style.removeProperty("gap");
  if (next === "one") {
    faces = [new FaceView(device, { url: URL_, skin: SKIN, name: NAME, primary: true })];
    focused = faces[0];
    await faces[0].start();
    return;
  }
  // the pair is laid out as one device: its width and shape from the shield's
  const skin: Skin = await (await fetch(`skins/${PAIR_SKIN}/skin.json`)).json();
  if (mode !== next) return;
  const [, , vw, vh] = skin.viewBox;
  const pair = pairBox(skin.width ?? 760, vh / vw, PAIR_GAP);
  device.classList.add("two");
  device.style.aspectRatio = `${pair.w} / ${pair.w * pair.ratio}`;
  device.style.gap = `${pair.gapPct}%`;
  device.dataset.w = String(pair.w);
  for (const [name, url] of [
    ["A", URL_],
    ["B", URL_B],
  ]) {
    const root = document.createElement("div");
    root.className = "face";
    root.setAttribute("role", "group");
    root.setAttribute("aria-label", `norns ${name}`);
    device.appendChild(root);
    const face = new FaceView(root, { url, skin: PAIR_SKIN, name, primary: name === "A" });
    // a click anywhere on a face gives it the keyboard
    root.addEventListener("pointerdown", () => focus(face), { capture: true });
    faces.push(face);
  }
  patchEl = document.createElement("span");
  patchEl.className = "patch";
  patchEl.setAttribute("role", "img");
  device.appendChild(patchEl);
  showPatch();
  focus(faces[0]);
  await Promise.all(faces.map((f) => f.start()));
}

// ---- keyboard: plays the focused face ------------------------------------

window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (forPageUI(e)) return; // typed into a menu, the panel or a field (keys.ts)
  const k = keyFor(e.code);
  if (k) {
    // also keeps Space from scrolling the page or pressing a focused button (Enter still does)
    e.preventDefault();
    // each key is its own source, so Space and 1 both down keep K1 held until both are up
    if (!e.repeat) focused?.press(k, e.code, true);
    return;
  }
  const enc = ENCMAP[e.code];
  if (enc) {
    e.preventDefault();
    focused?.turn(enc[0], enc[1]); // holding the key keeps turning, at the key repeat rate
  }
});
window.addEventListener("keyup", (e) => {
  const k = keyFor(e.code);
  if (!k || !focused) return;
  // a button presses itself on Space's key up, so the up needs stopping too, while Space was
  // holding K1 (it wasn't if it went down in a menu or a field)
  if (focused.holds(k, e.code)) e.preventDefault();
  focused.press(k, e.code, false);
});
// a key held while the window loses focus would otherwise stay down in matron
window.addEventListener("blur", () => {
  for (const f of faces) f.releaseAll();
});

// ---- start ----------------------------------------------------------------

interface Info {
  grid?: boolean;
  b?: boolean;
  patch?: string | null;
}

/** face-server.py's /api/info, or null when another server serves the page */
async function askInfo(): Promise<Info | null> {
  try {
    const r = await fetch("/api/info", { headers: { "X-Grey-Area": "1" }, cache: "no-store" });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

/** when norns b was last seen running */
let bSeen = 0;

/** two faces while b runs; one again once b has been gone a while. A failed ask (the server
 * stopping or restarting) changes nothing. */
function follow(info: Info | null) {
  if (!info) return;
  if (patch !== (info.patch ?? null)) {
    patch = info.patch ?? null;
    showPatch();
  }
  const now = performance.now();
  if (info.b) {
    bSeen = now;
    void show("two");
  } else if (mode === "two" && now - bSeen > B_GONE_MS) {
    void show("one");
  }
}

async function start() {
  const info = await askInfo();
  watchRun(info);
  if (FOLLOW_B && info) {
    patch = info.patch ?? null;
    if (info.b) bSeen = performance.now();
    await show(info.b ? "two" : "one");
    window.setInterval(async () => follow(await askInfo()), ASK_B_MS);
  } else {
    await show("one");
  }
}
void start();

// for the screenshot loop and tests: the focused face, and (two norns) which faces there are
Object.assign(window, {
  gaFace: {
    frames: () => focused?.frames ?? 0,
    turn: (n: number, d: number) => focused?.turn(n, d),
    press: (n: number, source: string, down: boolean) => focused?.press(n, source, down),
    faces: () => faces.map((f) => f.opts.name),
    focus: (name: string) => {
      const f = faces.find((x) => x.opts.name === name);
      if (f) focus(f);
    },
  },
});
