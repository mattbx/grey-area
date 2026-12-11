// face-lights.ts - LED-style light on the norns face's keys, knobs and screen surround.
//
// The real norns has none of this: its keys and knobs are plain. These are cues for the
// mouse and keyboard, drawn in the skin's dark gap round each control, in the same LED
// colour as the virtual grid and arc (--norns-light, which is --led, in theme.css):
// - a key's ring lights while it is held down (pressed, or latched with shift-click)
// - a knob's ring lights softly while it turns, brighter the faster, with a short bright
//   trail behind the turn mark; it starts fading a quarter of a second after the last detent
//   and is gone about a second later
// - while the page waits for matron, every ring breathes faintly (style.css, .waiting)
// - the screen's light spills faintly onto the panel round the glass, by how lit it is
// Nothing here touches the screen's pixels or the events sent to matron.

const SVGNS = "http://www.w3.org/2000/svg";

// where the rings sit, as fractions of a control's hit radius (skin.json r). In the black
// art a knob's top is 0.86 r across and a key's 0.78 r, each inside a dark gap that ends at
// about r; the ring runs along the middle of the gap
const RING_R = 0.92;
const RING_W = 0.065;
const TOP_R = { enc: 0.86, key: 0.78 };

// the knob's trail: TRAIL_SEGS arcs of TRAIL_DEG each behind the mark, fading out
const TRAIL_SEGS = 8;
const TRAIL_DEG = 6;
const TRAIL_FADE = [1, 0.8, 0.62, 0.46, 0.32, 0.2, 0.11, 0.05];

// activity, 0-1: each detent adds STEP (at least FLOOR, so one detent shows); it holds for
// HOLD_MS after the last detent, then decays with time constant TAU_MS (gone by about 1.2 s)
const STEP = 0.18;
const FLOOR = 0.5;
const HOLD_MS = 250;
const TAU_MS = 280;

const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

function el(name: string, attrs: Record<string, string | number>): SVGElement {
  const e = document.createElementNS(SVGNS, name) as SVGElement;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** an arc of radius r from a0 to a1 degrees, clockwise from the top */
function arc(r: number, a0: number, a1: number): string {
  const p = (a: number) => {
    const t = (a * Math.PI) / 180;
    return `${(r * Math.sin(t)).toFixed(2)} ${(-r * Math.cos(t)).toFixed(2)}`;
  };
  return `M ${p(a0)} A ${r} ${r} 0 0 1 ${p(a1)}`;
}

/** a darker top (under the mark) and the ring, added to a control's group before its mark */
function base(g: SVGElement, r: number, kind: "enc" | "key"): SVGElement {
  g.appendChild(el("circle", { r: r * TOP_R[kind], class: "top" }));
  const ring = el("circle", { r: r * RING_R, class: "ring", "stroke-width": r * RING_W });
  g.appendChild(ring);
  return ring;
}

/** a key's ring: style.css lights it while the group has the class "down" */
export function keyLight(g: SVGElement, r: number) {
  base(g, r, "key");
}

export interface Knob {
  g: SVGElement;
  trail: SVGElement;
  act: number;
  /** act at the last detent, which the fade starts from */
  peak: number;
  last: number;
  dir: number;
  angle: number;
}
/** every knob on the page (one norns face, or two), for the fade */
const knobs = new Set<Knob>();
let raf = 0;

/** a knob's ring and trail; call before the mark is added, so the mark stays on top. Returns
 * the knob, for knobTurned; forgetKnob when its face is taken off the page */
export function knobLight(g: SVGElement, r: number): Knob {
  base(g, r, "enc");
  const trail = el("g", { class: "trail" });
  const R = r * RING_R;
  for (let i = 0; i < TRAIL_SEGS; i++) {
    const seg = el("path", {
      d: arc(R, -(i + 1) * TRAIL_DEG, -i * TRAIL_DEG),
      "stroke-width": r * RING_W,
      "stroke-linecap": i === 0 ? "round" : "butt",
    });
    seg.style.opacity = String(TRAIL_FADE[i]);
    trail.appendChild(seg);
  }
  g.appendChild(trail);
  const k = { g, trail, act: 0, peak: 0, last: 0, dir: 1, angle: 0 };
  knobs.add(k);
  return k;
}

export function forgetKnob(k: Knob) {
  knobs.delete(k);
}

function show(k: Knob) {
  k.g.style.setProperty("--act", k.act.toFixed(3));
  // the trail sits behind the mark, on the side it came from
  k.trail.setAttribute("transform", `rotate(${k.angle}) scale(${k.dir} 1)`);
}

function tick(now: number) {
  raf = 0;
  let live = false;
  for (const k of knobs) {
    if (k.act <= 0) continue;
    const idle = now - k.last;
    if (reduced.matches) {
      // no fade: on while turning, off a moment after
      if (idle > 400) k.act = 0;
    } else if (idle > HOLD_MS) {
      k.act = k.peak * Math.exp(-(idle - HOLD_MS) / TAU_MS);
      if (k.act < 0.01) k.act = 0;
    }
    show(k);
    if (k.act > 0) live = true;
  }
  if (live) raf = requestAnimationFrame(tick);
}

/** a knob turned d detents and its mark is now at angle degrees */
export function knobTurned(k: Knob | undefined, d: number, angle: number) {
  if (!k || d === 0) return;
  k.dir = d > 0 ? 1 : -1;
  k.angle = angle;
  k.act = reduced.matches ? 1 : Math.min(1, Math.max(FLOOR, k.act + STEP * Math.abs(d)));
  k.peak = k.act;
  k.last = performance.now();
  show(k);
  if (!raf) raf = requestAnimationFrame(tick);
}

// ---- screen spill ---------------------------------------------------------

/** a blurred copy of the glass's rectangle behind the screen canvas, in the skin's units;
 * the canvas covers its middle, so only the spill round the edge shows */
export function screenSpill(
  layer: SVGSVGElement,
  s: { x: number; y: number; w: number; h: number },
  pixel: string,
): (rgba: Uint8ClampedArray) => void {
  const blur = Math.round(s.h * 0.06);
  const filter = el("filter", {
    id: "ga-spill",
    x: -0.5, y: -0.5, width: 2, height: 2,
  });
  filter.appendChild(el("feGaussianBlur", { stdDeviation: blur }));
  const defs = el("defs", {});
  defs.appendChild(filter);
  layer.appendChild(defs);
  const rect = el("rect", {
    x: s.x, y: s.y, width: s.w, height: s.h,
    filter: "url(#ga-spill)", class: "spill",
  });
  // as a style, not the fill attribute, since the colour may be a CSS variable
  rect.style.fill = pixel;
  layer.appendChild(rect);
  let shown = -1;
  return (rgba) => {
    // mean brightness of the screen as drawn (0-1), from the red channel (the pixel colour is
    // grey or near it); a typical menu is about 0.05, a full white screen 1
    let sum = 0;
    for (let i = 0; i < rgba.length; i += 4) sum += rgba[i];
    const mean = sum / ((rgba.length / 4) * 255);
    const v = Math.round(Math.min(1, mean * 3) * 100) / 100;
    if (v !== shown) {
      shown = v;
      rect.style.setProperty("--spill", String(v));
    }
  };
}
