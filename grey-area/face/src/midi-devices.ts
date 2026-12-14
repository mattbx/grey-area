// midi-devices.ts - two MIDI controllers on the canvas, drawn only for now: a 16-knob encoder box
// (the Twister) and a small two-octave keyboard. They play (knobs turn, keys press) but send
// nothing yet: each move goes to midi-play.ts's onMidiInput, ready for routing MIDI to a norns in
// phase 2.5 (the plan's MIDI section). No jack yet either. Each is off until the control bar's
// Devices menu turns it on (remembered in this browser); ?midi=demo turns both on.
//
// Drawn from the same tokens as the grid and arc (body, edge, keys, LEDs), so any theme reaches
// them. Each is one SVG in its block (#twister-wrap, #keys-wrap); devices.ts places the blocks.
//
// Sizes in px at natural size (data-w), at the grid's scale (760 px for its 240 mm or so), as
// drawn in the design base file's "MIDI devices" section (Figma): the Twister 370 x 460, the
// keyboard 832 x 230 (two octaves of 48 px white keys, touch strips at the left).

import { touchGlow } from "./touch-strip";
import { ALT_GAIN, FINE_DEFAULT, WheelAccel, fineGain } from "./wheel-accel";
import { CC_MAX, SCROLL_IDLE_MS, stripScroll, bendAt, blackNote, clampCC, dragSteps, knobAngle, ledLit, modAt, sendMidi, velocityAt, wheelSteps, whiteNote } from "./midi-play";

const SVGNS = "http://www.w3.org/2000/svg";

type Attrs = Record<string, string | number>;
function el(tag: string, attrs: Attrs, parent?: Element): SVGElement {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.appendChild(e);
  return e;
}

/** a demo value for each knob in the bank that shows first, so the rings show what they do */
const VALUES = [0.2, 0.55, 0.8, 0.35, 0.65, 0.1, 0.45, 0.9, 0.3, 0.7, 0.5, 0.15, 0.85, 0.4, 0.6, 0.25];

/** a soft glow for lit LEDs and buttons, as the grid's lit keys have (Figma: a 5 px drop
 * shadow in the LED colour at 55%); its colour comes from the CSS (style.css, .midi-art .glow) */
function glow(svg: SVGSVGElement) {
  const f = el("filter", { id: `${svg.classList[1]}-glow`, x: "-200%", y: "-200%", width: "500%", height: "500%" }, el("defs", {}, svg));
  el("feDropShadow", { dx: 0, dy: 0, stdDeviation: 2.5, class: "glow" }, f);
  return `url(#${f.id})`;
}

/** lights or darkens an LED or button: lit ones take the LED colour and the glow */
function light(e: Element, on: boolean, filter: string) {
  e.classList.toggle("lit", on);
  if (on) e.setAttribute("filter", filter);
  else e.removeAttribute("filter");
}

/** an LED: off is an unlit grid key, on is the LED colour with the glow */
function led(parent: Element, cx: number, cy: number, lit: boolean, filter: string) {
  const c = el("circle", { cx, cy, r: 1.9, class: "led" }, parent);
  light(c, lit, filter);
  return c;
}

/** where a pointer is in the SVG's own units */
function at(svg: SVGSVGElement, e: { clientX: number; clientY: number }) {
  const box = svg.getBoundingClientRect();
  const vb = svg.viewBox.baseVal;
  return { x: ((e.clientX - box.left) / box.width) * vb.width, y: ((e.clientY - box.top) / box.height) * vb.height };
}

/** holds a pressable part down while a pointer is on it (captured, so a drag off it still
 * lets go when the pointer comes up) */
function momentary(svg: SVGSVGElement, part: Element, set: (down: boolean) => void) {
  part.addEventListener("pointerdown", (e) => {
    const ev = e as PointerEvent;
    ev.preventDefault();
    ev.stopPropagation();
    svg.setPointerCapture(ev.pointerId);
    set(true);
    const up = (u: PointerEvent) => {
      if (u.pointerId !== ev.pointerId) return;
      svg.removeEventListener("pointerup", up);
      svg.removeEventListener("pointercancel", up);
      set(false);
    };
    svg.addEventListener("pointerup", up);
    svg.addEventListener("pointercancel", up);
  });
}

/** the Twister (design base file, "MIDI devices"): a name, four rows of four endless knobs, each
 * in a ring of eleven LEDs, and six buttons along the bottom, three each side.
 * Playing it: drag a knob up or down, or scroll over it (Alt for fine); pressing its middle
 * pushes it. The three left buttons pick a bank of 16 values, the three right ones are pushes. */
export function drawTwister(): SVGSVGElement {
  const W = 370, H = 459.63, PAD = 25;
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "midi-art twister", role: "img", "aria-label": "Twister, a MIDI knob box" }) as SVGSVGElement;
  const lit = glow(svg);
  el("rect", { x: 0.5, y: 0.5, width: W - 1, height: H - 1, rx: 23.5, class: "body" }, svg);
  el("text", { x: PAD, y: PAD + 7, class: "name" }, svg).textContent = "TWIST-0";
  // three banks of 16 values; the middle one shows first, with the demo values
  const banks = [0, 1, 2].map((b) => VALUES.map((v) => (b === 1 ? clampCC(v * CC_MAX) : 0)));
  let bank = 1;
  // knobs: 66 across, spread over the 320 between the pads, rows 82 apart from 55 down
  const R = 33, pitch = (W - 2 * PAD - 2 * R) / 3, rows = 82, x0 = PAD + R, y0 = 55 + R;
  const LEDS = 11, SWEEP = 267, RING = 26.5, CAP = 19; // degrees round the ring, open at the bottom
  const knobs = VALUES.map((_, i) => {
    const cx = x0 + (i % 4) * pitch, cy = y0 + Math.floor(i / 4) * rows;
    const g = el("g", { class: "knob" }, svg);
    el("circle", { cx, cy, r: R, class: "well" }, g);
    const leds = Array.from({ length: LEDS }, (_, k) => {
      const a = ((-SWEEP / 2 + (k * SWEEP) / (LEDS - 1)) * Math.PI) / 180;
      return led(g, cx + RING * Math.sin(a), cy - RING * Math.cos(a), false, lit);
    });
    const cap = el("circle", { cx, cy, r: CAP, class: "cap" }, g);
    const pointer = el("line", { class: "pointer" }, g);
    return { cx, cy, g, leds, cap, pointer };
  });
  const show = (i: number) => {
    const v = banks[bank][i], k = knobs[i];
    k.leds.forEach((l, j) => light(l, ledLit(v, j, LEDS), lit));
    const a = (knobAngle(v, SWEEP) * Math.PI) / 180;
    const sa = Math.sin(a), ca = Math.cos(a);
    for (const [attr, val] of [["x1", k.cx + 9 * sa], ["y1", k.cy - 9 * ca], ["x2", k.cx + 16 * sa], ["y2", k.cy - 16 * ca]] as const)
      k.pointer.setAttribute(attr, val.toFixed(2));
  };
  knobs.forEach((_, i) => show(i));
  // turning: fractions of a step are kept per knob, so slow drags and small scrolls add up
  const rest = new Array(knobs.length).fill(0);
  const turn = (i: number, steps: number) => {
    const raw = banks[bank][i] + rest[i] + steps;
    const v = clampCC(Math.trunc(raw));
    rest[i] = v === 0 || v === CC_MAX ? 0 : raw - Math.trunc(raw);
    if (v === banks[bank][i]) return;
    banks[bank][i] = v;
    show(i);
    sendMidi({ device: "twister", kind: "cc", bank, n: i, value: v });
  };
  knobs.forEach((k, i) => {
    k.g.addEventListener("pointerdown", (e) => {
      const ev = e as PointerEvent;
      ev.preventDefault();
      svg.setPointerCapture(ev.pointerId);
      const p = at(svg, ev);
      const push = Math.hypot(p.x - k.cx, p.y - k.cy) <= CAP;
      const pushedBank = bank;
      if (push) {
        k.cap.classList.add("down");
        sendMidi({ device: "twister", kind: "push", bank, n: i, down: true });
      }
      svg.classList.add("turning");
      let y = ev.clientY;
      const box = svg.getBoundingClientRect();
      const px = svg.viewBox.baseVal.width / box.width; // drag in the drawing's own pixels
      const move = (m: PointerEvent) => {
        if (m.pointerId !== ev.pointerId) return;
        turn(i, dragSteps((m.clientY - y) * px, m.altKey));
        y = m.clientY;
      };
      const up = (u: PointerEvent) => {
        if (u.pointerId !== ev.pointerId) return;
        svg.removeEventListener("pointermove", move);
        svg.removeEventListener("pointerup", up);
        svg.removeEventListener("pointercancel", up);
        svg.classList.remove("turning");
        if (push) {
          k.cap.classList.remove("down");
          sendMidi({ device: "twister", kind: "push", bank: pushedBank, n: i, down: false });
        }
      };
      svg.addEventListener("pointermove", move);
      svg.addEventListener("pointerup", up);
      svg.addEventListener("pointercancel", up);
    });
    k.g.addEventListener(
      "wheel",
      (e) => {
        const ev = e as WheelEvent;
        ev.preventDefault();
        const scale = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 320 : 1; // lines or pages to px
        turn(i, wheelSteps(ev.deltaY * scale, ev.altKey));
      },
      { passive: false },
    );
  });
  // the buttons: grid keys, three at each end of the row. Left: the banks, one lit. Right: pushes
  const bw = 37.38, bh = 35.63, gap = 7;
  const buttons = [0, 1, 2, 3, 4, 5].map((k) => {
    const x = k < 3 ? PAD + k * (bw + gap) : W - PAD - (6 - k) * (bw + gap) + gap;
    return el("rect", { x, y: 399, width: bw, height: bh, rx: 5.1, class: "button" }, svg);
  });
  const showBank = () => buttons.slice(0, 3).forEach((b, k) => light(b, k === bank, lit));
  showBank();
  buttons.forEach((b, k) => {
    if (k < 3)
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        if (bank === k) return;
        bank = k;
        rest.fill(0);
        showBank();
        knobs.forEach((_, i) => show(i));
        sendMidi({ device: "twister", kind: "bank", bank });
      });
    else
      momentary(svg, b, (down) => {
        light(b, down, lit);
        sendMidi({ device: "twister", kind: "button", n: k - 3, down });
      });
  });
  return svg;
}

/** a small keyboard: an LED and four round buttons along the top, two touch strips (pitch and mod)
 * left of two octaves C to C. Layout from the design base file's keyboard, variant 2.
 * Playing it: press keys (slide across them for a run; lower on a key is louder); touch a strip
 * (it lights where you touch and leaves a fading trail) or scroll over it: pitch snaps back to the
 * middle when let go or when the scroll stops, mod keeps its line; press the buttons. The LED blinks with each note.
 * ?modfill=1 adds a faint fill under the mod line, to compare. */
export function drawKeys(): SVGSVGElement {
  const W = 832, H = 230, PAD = 21, TOP = 66;
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "midi-art keys", role: "img", "aria-label": "Keyboard, two octaves" }) as SVGSVGElement;
  const lit = glow(svg);
  el("rect", { x: 1, y: 1, width: W - 2, height: H - 2, rx: 14, class: "body" }, svg);
  // the top row, centred 26 down: the LED at the left, the buttons at the right
  const activity = led(svg, PAD + 1.9, 26, true, lit);
  let blink = 0;
  const flash = () => {
    light(activity, false, lit);
    clearTimeout(blink);
    blink = window.setTimeout(() => light(activity, true, lit), 70);
  };
  for (let k = 0; k < 4; k++) {
    const cx = W - PAD - 12 - (3 - k) * 30;
    el("circle", { cx, cy: 26, r: 12, class: "button-well" }, svg);
    const cap = el("circle", { cx, cy: 26, r: 9, class: "button-cap" }, svg);
    momentary(svg, cap, (down) => {
      cap.classList.toggle("down", down);
      sendMidi({ device: "keys", kind: "button", n: k, down });
    });
  }
  // the touch strips: a well 29 x 152, the strip 21 x 144 inside it. Where you touch is the value
  const SW = 21, SH = 144, SY = TOP;
  const modFill = new URLSearchParams(location.search).get("modfill") === "1";
  const strip = (x: number, kind: "bend" | "mod") => {
    const well = el("rect", { x: x - 4, y: SY - 4, width: SW + 8, height: SH + 8, rx: 8, class: "strip-well" }, svg);
    const face = el("rect", { x, y: SY, width: SW, height: SH, rx: 5, class: "strip" }, svg);
    const light = touchGlow(svg, { x, y: SY, w: SW, h: SH, rx: 5, W, H });
    // pitch: a faint mark at the middle. Mod: a lit line where it was left (and maybe a fill)
    if (kind === "bend") el("rect", { x: x + 4, y: SY + SH / 2 - 0.5, width: SW - 8, height: 1, class: "strip-centre" }, svg);
    const fill = kind === "mod" && modFill ? el("rect", { x, y: SY + SH, width: SW, height: 0, rx: 0, class: "strip-fill" }, svg) : null;
    const line = kind === "mod" ? el("rect", { x: x + 1, y: SY + SH - 1.5, width: SW - 2, height: 1.5, class: "strip-line", filter: lit }, svg) : null;
    const showMod = (frac: number) => {
      const y = SY + frac * SH;
      line?.setAttribute("y", Math.min(SY + SH - 1.5, Math.max(SY, y - 0.75)).toFixed(2));
      fill?.setAttribute("y", y.toFixed(2));
      fill?.setAttribute("height", (SY + SH - y).toFixed(2));
    };
    let last = 0;
    let pos = kind === "bend" ? 0.5 : 1; // where the value sits, 0 at the top
    const set = (frac: number) => {
      frac = Math.max(0, Math.min(1, frac));
      pos = frac;
      if (kind === "mod") showMod(frac);
      const value = kind === "bend" ? bendAt(frac) : modAt(frac);
      if (value === last) return;
      last = value;
      sendMidi(kind === "bend" ? { device: "keys", kind: "bend", value } : { device: "keys", kind: "mod", value });
    };
    // scrolling over a strip moves it too, with the arc's fine control (slow scrolls move it
    // less, Alt finer still). It lights where the value is; when the scroll stops, pitch snaps
    // back to the middle as it does when a finger lets go
    let touching = false, scrolling = 0;
    const accel = new WheelAccel();
    const stop = () => {
      scrolling = 0;
      light.release();
      if (kind === "bend") set(0.5);
    };
    for (const part of [well, face])
      part.addEventListener(
        "wheel",
        (e) => {
          const ev = e as WheelEvent;
          ev.preventDefault();
          if (touching) return;
          const scale = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 16 * 20 : 1; // lines or pages to px
          let px = accel.step(-ev.deltaY * scale, ev.timeStamp, fineGain(FINE_DEFAULT));
          if (ev.altKey) px *= ALT_GAIN;
          set(stripScroll(pos, px));
          if (scrolling) light.move(pos * SH);
          else light.press(pos * SH);
          clearTimeout(scrolling);
          scrolling = window.setTimeout(stop, SCROLL_IDLE_MS);
        },
        { passive: false },
      );
    for (const part of [well, face])
      part.addEventListener("pointerdown", (e) => {
        const ev = e as PointerEvent;
        ev.preventDefault();
        svg.setPointerCapture(ev.pointerId);
        if (scrolling) {
          clearTimeout(scrolling);
          scrolling = 0;
          light.release();
        }
        touching = true;
        const y = (m: PointerEvent) => Math.max(0, Math.min(SH, at(svg, m).y - SY));
        light.press(y(ev));
        set(y(ev) / SH);
        const move = (m: PointerEvent) => {
          if (m.pointerId !== ev.pointerId) return;
          light.move(y(m));
          set(y(m) / SH);
        };
        const up = (u: PointerEvent) => {
          if (u.pointerId !== ev.pointerId) return;
          svg.removeEventListener("pointermove", move);
          svg.removeEventListener("pointerup", up);
          svg.removeEventListener("pointercancel", up);
          touching = false;
          light.release();
          if (kind === "bend") set(0.5);
        };
        svg.addEventListener("pointermove", move);
        svg.addEventListener("pointerup", up);
        svg.addEventListener("pointercancel", up);
      });
  };
  strip(PAD, "bend");
  strip(PAD + 34, "mod");
  // fifteen white keys from 93 across, 48 apart, the black ones over them; each knows its note
  const KX = 93, kw = 48, kh = 144;
  for (let k = 0; k < 15; k++)
    el("rect", { x: KX + k * kw, y: TOP, width: kw - 2, height: kh, rx: 3, class: "white", "data-note": whiteNote(k) }, svg);
  const BLACK = [0, 1, 3, 4, 5]; // after these white keys in each octave: C#, D#, F#, G#, A#
  for (let o = 0; o < 2; o++)
    for (const b of BLACK) {
      const x = KX - 1 + (o * 7 + b + 1) * kw;
      el("rect", { x: x - kw * 0.3, y: TOP, width: kw * 0.6, height: kh * 0.6, rx: 2.5, class: "black", "data-note": blackNote(o, b) }, svg);
    }
  // playing: each pointer holds one note; sliding moves it to the key under the pointer
  const holding = new Map<number, number>();
  const sounding = new Map<number, number>(); // note -> how many pointers hold it
  const keyAt = (e: PointerEvent) => {
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    return hit instanceof SVGElement && svg.contains(hit) && hit.dataset.note ? hit : null;
  };
  const noteOn = (key: SVGElement, e: PointerEvent) => {
    const note = Number(key.dataset.note);
    const box = key.getBoundingClientRect();
    holding.set(e.pointerId, note);
    const n = (sounding.get(note) ?? 0) + 1;
    sounding.set(note, n);
    key.classList.add("down");
    flash();
    if (n === 1) sendMidi({ device: "keys", kind: "note", note, velocity: velocityAt((e.clientY - box.top) / box.height), down: true });
  };
  const noteOff = (pointer: number) => {
    const note = holding.get(pointer);
    if (note === undefined) return;
    holding.delete(pointer);
    const n = (sounding.get(note) ?? 1) - 1;
    if (n > 0) return void sounding.set(note, n);
    sounding.delete(note);
    svg.querySelector(`[data-note="${note}"]`)?.classList.remove("down");
    sendMidi({ device: "keys", kind: "note", note, velocity: 0, down: false });
  };
  svg.addEventListener("pointerdown", (e) => {
    const key = keyAt(e);
    if (!key) return;
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);
    noteOn(key, e);
  });
  svg.addEventListener("pointermove", (e) => {
    if (!holding.has(e.pointerId)) return;
    const key = keyAt(e);
    if (!key || Number(key.dataset.note) === holding.get(e.pointerId)) return;
    noteOff(e.pointerId);
    noteOn(key, e);
  });
  const up = (e: PointerEvent) => noteOff(e.pointerId);
  svg.addEventListener("pointerup", up);
  svg.addEventListener("pointercancel", up);
  window.addEventListener("blur", () => [...holding.keys()].forEach(noteOff));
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
