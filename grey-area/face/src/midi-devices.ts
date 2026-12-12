// midi-devices.ts - two MIDI controllers on the canvas, drawn only for now: a 16-knob encoder box
// (the Twister) and a small two-octave keyboard. They don't send or show MIDI yet, and have no
// jack: routing MIDI to a norns is phase 2.5 (the plan's MIDI section). Each is off until the
// control bar's Devices menu turns it on (remembered in this browser); ?midi=demo turns both on.
//
// Drawn from the same tokens as the grid and arc (body, edge, keys, LEDs), so any theme reaches
// them. Each is one SVG in its block (#twister-wrap, #keys-wrap); devices.ts places the blocks.
//
// Sizes in px at natural size (data-w), at the grid's scale (760 px for its 240 mm or so):
// the Twister about 117 x 180 mm, the keyboard two octaves of 48 px white keys.

const SVGNS = "http://www.w3.org/2000/svg";

type Attrs = Record<string, string | number>;
function el(tag: string, attrs: Attrs, parent?: Element): SVGElement {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.appendChild(e);
  return e;
}

/** a still demo value for each knob, so the rings show what they would */
const VALUES = [0.2, 0.55, 0.8, 0.35, 0.65, 0.1, 0.45, 0.9, 0.3, 0.7, 0.5, 0.15, 0.85, 0.4, 0.6, 0.25];

/** the Twister: four rows of four endless knobs, each in a ring of LEDs, with three side buttons
 * each side */
export function drawTwister(): SVGSVGElement {
  const W = 370, H = 570;
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "midi-art twister", role: "img", "aria-label": "Twister, a MIDI knob box" }) as SVGSVGElement;
  el("rect", { x: 1, y: 1, width: W - 2, height: H - 2, rx: 16, class: "body" }, svg);
  const pitch = 82, rows = 106, x0 = (W - 3 * pitch) / 2, y0 = 136;
  const LEDS = 11, SWEEP = 270; // degrees round the ring, open at the bottom
  VALUES.forEach((v, i) => {
    const cx = x0 + (i % 4) * pitch, cy = y0 + Math.floor(i / 4) * rows;
    el("circle", { cx, cy, r: 33, class: "well" }, svg);
    for (let k = 0; k < LEDS; k++) {
      const a = ((-SWEEP / 2 + (k * SWEEP) / (LEDS - 1)) * Math.PI) / 180;
      const lit = k / (LEDS - 1) <= v;
      el("circle", { cx: cx + 28 * Math.sin(a), cy: cy - 28 * Math.cos(a), r: 2.4, class: lit ? "led lit" : "led" }, svg);
    }
    el("circle", { cx, cy, r: 19, class: "cap" }, svg);
    const a = ((-SWEEP / 2 + v * SWEEP) * Math.PI) / 180;
    el("line", { x1: cx + 9 * Math.sin(a), y1: cy - 9 * Math.cos(a), x2: cx + 16 * Math.sin(a), y2: cy - 16 * Math.cos(a), class: "pointer" }, svg);
  });
  // the side buttons, three a side
  for (const x of [10, W - 10 - 8]) for (let k = 0; k < 3; k++) el("rect", { x, y: 150 + k * 110, width: 8, height: 56, rx: 3, class: "side" }, svg);
  el("text", { x: 24, y: 44, class: "name" }, svg).textContent = "TWISTER";
  return svg;
}

/** a small keyboard: two octaves C to C, a pitch and a mod strip, four buttons */
export function drawKeys(): SVGSVGElement {
  const W = 760, H = 230, PAD = 20, TOP = 66;
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "midi-art keys", role: "img", "aria-label": "Keyboard, two octaves" }) as SVGSVGElement;
  el("rect", { x: 1, y: 1, width: W - 2, height: H - 2, rx: 14, class: "body" }, svg);
  // the strips and buttons along the top
  el("rect", { x: PAD, y: 22, width: 18, height: 30, rx: 4, class: "well" }, svg);
  el("rect", { x: PAD + 26, y: 22, width: 18, height: 30, rx: 4, class: "well" }, svg);
  for (let k = 0; k < 4; k++) el("circle", { cx: W - PAD - 12 - k * 30, cy: 37, r: 9, class: "cap" }, svg);
  el("text", { x: PAD + 60, y: 42, class: "name" }, svg).textContent = "KEYS";
  // fifteen white keys, the black ones over them
  const whites = 15, kw = (W - 2 * PAD) / whites, kh = H - TOP - PAD;
  for (let k = 0; k < whites; k++) el("rect", { x: PAD + k * kw + 1, y: TOP, width: kw - 2, height: kh, rx: 3, class: "white" }, svg);
  const BLACK = [0, 1, 3, 4, 5]; // after these white keys in each octave: C#, D#, F#, G#, A#
  for (let o = 0; o < 2; o++)
    for (const b of BLACK) {
      const x = PAD + (o * 7 + b + 1) * kw;
      el("rect", { x: x - kw * 0.3, y: TOP, width: kw * 0.6, height: kh * 0.6, rx: 2.5, class: "black" }, svg);
    }
  return svg;
}

export type MidiDevice = "twister" | "keys";
const STORE = "ga-midi-devices";
const BLOCKS: Record<MidiDevice, [id: string, draw: () => SVGSVGElement]> = {
  twister: ["twister-wrap", drawTwister],
  keys: ["keys-wrap", drawKeys],
};

function load(): Record<MidiDevice, boolean> {
  if (new URLSearchParams(location.search).get("midi") === "demo") return { twister: true, keys: true };
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || "{}");
    return { twister: s.twister === true, keys: s.keys === true };
  } catch {
    return { twister: false, keys: false }; // private window
  }
}
const shown = load();
const listeners = new Set<(s: Record<MidiDevice, boolean>) => void>();

/** shows or hides one controller on the canvas (devices.ts sees the block change and refits) */
export function showMidi(d: MidiDevice, on: boolean) {
  const block = document.getElementById(BLOCKS[d][0]);
  if (!block) return;
  if (on && !block.firstChild) block.replaceChildren(BLOCKS[d][1]());
  block.hidden = !on;
  shown[d] = on;
  try {
    localStorage.setItem(STORE, JSON.stringify(shown));
  } catch {
    /* private window */
  }
  for (const l of listeners) l({ ...shown });
}

/** calls back with which controllers show, now and after each change */
export function onMidi(l: (s: Record<MidiDevice, boolean>) => void): () => void {
  listeners.add(l);
  l({ ...shown });
  return () => listeners.delete(l);
}

for (const d of Object.keys(BLOCKS) as MidiDevice[]) if (shown[d]) showMidi(d, true);
