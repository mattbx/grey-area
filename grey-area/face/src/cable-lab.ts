// cable-lab.ts - the cable tuning page (?view=cables): a few pairs of jacks as they sit on the
// canvas, each cable drawn with cable-curve.ts, and a slider for each number in CABLE. Drag a
// jack to see how the cable follows and sways; the numbers to paste back into CABLE are shown
// under the sliders. Nothing here talks to the face server, and nothing is saved.

import { CABLE, curve, path, resting, still, sway, type End, type Point, type Sway } from "./cable-curve";

const SVGNS = "http://www.w3.org/2000/svg";
const UP = { nx: 0, ny: -1 }, LEFT = { nx: -1, ny: 0 }, RIGHT = { nx: 1, ny: 0 };
const CELL = { w: 520, h: 360 };

/** the cases worth looking at: where two jacks sit on the canvas, in canvas units */
const CASES: { name: string; a: End; b: End }[] = [
  { name: "A out to B in, side by side", a: { x: 140, y: 220, ...UP }, b: { x: 400, y: 220, ...UP } },
  { name: "Neighbouring jacks", a: { x: 230, y: 220, ...UP }, b: { x: 290, y: 220, ...UP } },
  { name: "Mac in to A in", a: { x: 60, y: 200, ...RIGHT }, b: { x: 300, y: 230, ...UP } },
  { name: "B out to Mac out, far", a: { x: 80, y: 240, ...UP }, b: { x: 470, y: 200, ...LEFT } },
  { name: "Grid below, to B's top", a: { x: 160, y: 320, ...UP }, b: { x: 360, y: 120, ...UP } },
  { name: "Facing each other", a: { x: 100, y: 200, ...RIGHT }, b: { x: 420, y: 200, ...LEFT } },
];

const SLIDERS: { key: keyof typeof CABLE; min: number; max: number; step: number; label: string }[] = [
  { key: "handle", min: 0, max: 1, step: 0.01, label: "Handle, share of distance" },
  { key: "handleMin", min: 0, max: 100, step: 1, label: "Handle min" },
  { key: "handleMax", min: 50, max: 400, step: 1, label: "Handle max" },
  { key: "sag", min: 0, max: 0.5, step: 0.01, label: "Sag, share of distance" },
  { key: "sagMax", min: 0, max: 200, step: 1, label: "Sag max" },
  { key: "stiffness", min: 50, max: 1500, step: 10, label: "Sway stiffness" },
  { key: "damping", min: 0, max: 80, step: 1, label: "Sway damping" },
  { key: "inertia", min: 0, max: 1.5, step: 0.05, label: "Sway inertia" },
];

document.title = "Cables - Grey Area";
document.body.replaceChildren();
const style = document.createElement("style");
style.textContent = `
  body { margin: 0; background: var(--page-bg); color: var(--foreground); font: 13px/1.4 system-ui, sans-serif; }
  .lab { display: grid; grid-template-columns: 1fr 280px; gap: 24px; padding: 24px; }
  .cells { display: grid; grid-template-columns: repeat(auto-fill, minmax(${CELL.w / 1.5}px, 1fr)); gap: 16px; }
  .cell { border: 1px solid var(--border); border-radius: 8px; }
  .cell p { margin: 8px 12px 0; color: var(--muted-foreground); }
  .cell svg { display: block; width: 100%; height: auto; touch-action: none; }
  .cell .edge { fill: none; stroke: var(--cable-edge); stroke-linecap: round; }
  .cell .cord { fill: none; stroke: var(--cable); stroke-linecap: round; }
  .cell .jack { fill: var(--cable-plug); cursor: grab; }
  .cell .way { stroke: var(--muted-foreground); stroke-dasharray: 3 4; }
  .side label { display: block; margin: 12px 0 2px; }
  .side input { width: 100%; }
  .side output { float: right; font-family: ui-monospace, monospace; }
  .side pre { font: 12px/1.5 ui-monospace, monospace; background: var(--muted); padding: 8px; border-radius: 6px; user-select: all; }
  .side button { margin-top: 12px; padding: 4px 10px; border: 1px solid var(--border); border-radius: 6px; background: none; color: inherit; font: inherit; cursor: pointer; }
`;
document.head.appendChild(style);

const lab = document.createElement("main");
lab.className = "lab";
const cells = document.createElement("div");
cells.className = "cells";
const side = document.createElement("aside");
side.className = "side";
lab.append(cells, side);
document.body.appendChild(lab);

type Live = { a: End; b: End; cord: SVGPathElement; edge: SVGPathElement; dots: SVGCircleElement[]; ways: SVGLineElement[]; s: Sway; mid: Point | null };
const lives: Live[] = [];

for (const c of CASES) {
  const box = document.createElement("div");
  box.className = "cell";
  const p = document.createElement("p");
  p.textContent = c.name;
  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("viewBox", `0 0 ${CELL.w} ${CELL.h}`);
  const edge = document.createElementNS(SVGNS, "path");
  edge.setAttribute("class", "edge");
  edge.setAttribute("stroke-width", "8");
  const cord = document.createElementNS(SVGNS, "path");
  cord.setAttribute("class", "cord");
  cord.setAttribute("stroke-width", "6");
  const live: Live = { a: { ...c.a }, b: { ...c.b }, cord, edge, dots: [], ways: [], s: still(), mid: null };
  for (const end of ["a", "b"] as const) {
    const way = document.createElementNS(SVGNS, "line");
    way.setAttribute("class", "way");
    const dot = document.createElementNS(SVGNS, "circle");
    dot.setAttribute("class", "jack");
    dot.setAttribute("r", "9");
    dot.addEventListener("pointerdown", (e) => {
      dot.setPointerCapture(e.pointerId);
      const m = svg.getScreenCTM()!.inverse();
      const move = (ev: PointerEvent) => {
        const q = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m);
        live[end] = { ...live[end], x: Math.max(0, Math.min(CELL.w, q.x)), y: Math.max(0, Math.min(CELL.h, q.y)) };
        schedule();
      };
      const up = () => {
        dot.removeEventListener("pointermove", move);
        dot.removeEventListener("pointerup", up);
      };
      dot.addEventListener("pointermove", move);
      dot.addEventListener("pointerup", up);
    });
    live.ways.push(way);
    live.dots.push(dot);
  }
  svg.append(...live.ways, edge, cord, ...live.dots);
  box.append(p, svg);
  cells.appendChild(box);
  lives.push(live);
}

const numbers = document.createElement("pre");
for (const s of SLIDERS) {
  const label = document.createElement("label");
  const input = document.createElement("input");
  const out = document.createElement("output");
  input.type = "range";
  input.min = String(s.min);
  input.max = String(s.max);
  input.step = String(s.step);
  input.value = String(CABLE[s.key]);
  out.textContent = String(CABLE[s.key]);
  label.append(s.label, out);
  input.addEventListener("input", () => {
    CABLE[s.key] = Number(input.value);
    out.textContent = input.value;
    schedule();
  });
  side.append(label, input);
}
const reset = document.createElement("button");
reset.textContent = "Put the jacks back";
reset.addEventListener("click", () => {
  CASES.forEach((c, i) => Object.assign(lives[i], { a: { ...c.a }, b: { ...c.b } }));
  schedule();
});
side.append(reset, numbers);

let raf = 0, last = 0;
function schedule() {
  if (!raf) raf = requestAnimationFrame(draw);
}
function draw(now: number) {
  raf = 0;
  const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
  last = now;
  let moving = false;
  for (const l of lives) {
    const plain = curve(l.a, l.b);
    const mid = { x: (plain[1].x + plain[2].x) / 2, y: (plain[1].y + plain[2].y) / 2 };
    if (l.mid) l.s = sway(l.s, { x: mid.x - l.mid.x, y: mid.y - l.mid.y }, dt);
    l.mid = mid;
    if (!resting(l.s)) moving = true;
    const d = path(curve(l.a, l.b, CABLE, { x: l.s.x, y: l.s.y }));
    l.cord.setAttribute("d", d);
    l.edge.setAttribute("d", d);
    [l.a, l.b].forEach((j, i) => {
      l.dots[i].setAttribute("cx", String(j.x));
      l.dots[i].setAttribute("cy", String(j.y));
      l.ways[i].setAttribute("x1", String(j.x));
      l.ways[i].setAttribute("y1", String(j.y));
      l.ways[i].setAttribute("x2", String(j.x - j.nx * 30));
      l.ways[i].setAttribute("y2", String(j.y - j.ny * 30));
    });
  }
  numbers.textContent = `export const CABLE = ${JSON.stringify(CABLE, null, 2).replace(/"(\w+)":/g, "$1:")};`;
  if (moving) schedule();
  else last = 0;
}
schedule();
