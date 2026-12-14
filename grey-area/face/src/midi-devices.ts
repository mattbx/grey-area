// midi-devices.ts - two MIDI controllers on the canvas, drawn only for now: a 16-knob encoder box
// (the Twister) and a small two-octave keyboard. They don't send or show MIDI yet, and have no
// jack: routing MIDI to a norns is phase 2.5 (the plan's MIDI section). Each is off until the
// control bar's Devices menu turns it on (remembered in this browser); ?midi=demo turns both on.
//
// Drawn from the same tokens as the grid and arc (body, edge, keys, LEDs), so any theme reaches
// them. Each is one SVG in its block (#twister-wrap, #keys-wrap); devices.ts places the blocks.
//
// Sizes in px at natural size (data-w), at the grid's scale (760 px for its 240 mm or so), as
// drawn in the design base file's "MIDI devices" section (Figma): the Twister 370 x 460, the
// keyboard two octaves of 48 px white keys.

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

/** a soft glow for lit LEDs and buttons, as the grid's lit keys have (Figma: a 5 px drop
 * shadow in the LED colour at 55%); its colour comes from the CSS (style.css, .midi-art .glow) */
function glow(svg: SVGSVGElement) {
  const f = el("filter", { id: `${svg.classList[1]}-glow`, x: "-200%", y: "-200%", width: "500%", height: "500%" }, el("defs", {}, svg));
  el("feDropShadow", { dx: 0, dy: 0, stdDeviation: 2.5, class: "glow" }, f);
  return `url(#${f.id})`;
}

/** an LED: off is an unlit grid key, on is the LED colour with the glow */
function led(parent: Element, cx: number, cy: number, lit: boolean, filter: string) {
  el("circle", { cx, cy, r: 1.9, class: lit ? "led lit" : "led", ...(lit ? { filter } : {}) }, parent);
}

/** the Twister (design base file, "MIDI devices"): a name, four rows of four endless knobs, each
 * in a ring of eleven LEDs, and six buttons along the bottom, three each side */
export function drawTwister(): SVGSVGElement {
  const W = 370, H = 459.63, PAD = 25;
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "midi-art twister", role: "img", "aria-label": "Twister, a MIDI knob box" }) as SVGSVGElement;
  const lit = glow(svg);
  el("rect", { x: 0.5, y: 0.5, width: W - 1, height: H - 1, rx: 23.5, class: "body" }, svg);
  el("text", { x: PAD, y: PAD + 7, class: "name" }, svg).textContent = "TWIST-0";
  // knobs: 66 across, spread over the 320 between the pads, rows 82 apart from 55 down
  const R = 33, pitch = (W - 2 * PAD - 2 * R) / 3, rows = 82, x0 = PAD + R, y0 = 55 + R;
  const LEDS = 11, SWEEP = 267, RING = 26.5; // degrees round the ring, open at the bottom
  VALUES.forEach((v, i) => {
    const cx = x0 + (i % 4) * pitch, cy = y0 + Math.floor(i / 4) * rows;
    el("circle", { cx, cy, r: R, class: "well" }, svg);
    for (let k = 0; k < LEDS; k++) {
      const a = ((-SWEEP / 2 + (k * SWEEP) / (LEDS - 1)) * Math.PI) / 180;
      led(svg, cx + RING * Math.sin(a), cy - RING * Math.cos(a), k / (LEDS - 1) <= v, lit);
    }
    el("circle", { cx, cy, r: 19, class: "cap" }, svg);
    const a = ((-SWEEP / 2 + v * SWEEP) * Math.PI) / 180;
    el("line", { x1: cx + 9 * Math.sin(a), y1: cy - 9 * Math.cos(a), x2: cx + 16 * Math.sin(a), y2: cy - 16 * Math.cos(a), class: "pointer" }, svg);
  });
  // the buttons: grid keys, three at each end of the row (the second one lit, as a demo)
  const bw = 37.38, bh = 35.63, gap = 7;
  [0, 1, 2, 3, 4, 5].forEach((k) => {
    const x = k < 3 ? PAD + k * (bw + gap) : W - PAD - (6 - k) * (bw + gap) + gap;
    const on = k === 1;
    el("rect", { x, y: 399, width: bw, height: bh, rx: 5.1, class: on ? "button lit" : "button", ...(on ? { filter: lit } : {}) }, svg);
  });
  return svg;
}

/** a small keyboard: an LED and its name on end, a pitch and a mod strip, four round buttons,
 * then two octaves C to C */
export function drawKeys(): SVGSVGElement {
  const W = 760, H = 230, PAD = 21, TOP = 66;
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "midi-art keys", role: "img", "aria-label": "Keyboard, two octaves" }) as SVGSVGElement;
  const lit = glow(svg);
  el("rect", { x: 1, y: 1, width: W - 2, height: H - 2, rx: 14, class: "body" }, svg);
  // the top row, 35 tall from 14 down: an LED over the name (reading upwards), the two strips,
  // and the buttons at the right
  led(svg, PAD + 7, 15.9, true, lit);
  el("text", { x: 0, y: 0, transform: `translate(${PAD + 7} 48.8) rotate(-90)`, class: "name side" }, svg).textContent = "KEYS";
  for (const x of [PAD + 22, PAD + 39]) el("rect", { x, y: 14, width: 13, height: 35, rx: 4, class: "strip" }, svg);
  for (let k = 0; k < 4; k++) {
    const cx = W - PAD - 12 - (3 - k) * 30;
    el("circle", { cx, cy: 31.5, r: 12, class: "button-well" }, svg);
    el("circle", { cx, cy: 31.5, r: 9, class: "button-cap" }, svg);
  }
  // fifteen white keys, the black ones over them
  const whites = 15, kw = (W - 2 * PAD + 2) / whites, kh = 144;
  for (let k = 0; k < whites; k++) el("rect", { x: PAD + k * kw, y: TOP, width: kw - 2, height: kh, rx: 3, class: "white" }, svg);
  const BLACK = [0, 1, 3, 4, 5]; // after these white keys in each octave: C#, D#, F#, G#, A#
  for (let o = 0; o < 2; o++)
    for (const b of BLACK) {
      const x = PAD - 1 + (o * 7 + b + 1) * kw;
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
