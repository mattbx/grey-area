// cables.ts - the patch cables between the devices on the canvas, while two norns run.
//
// What is wired comes from the model (patchbay.ts), built from what the face server says: the
// audio patch (/api/info, via face.ts), and which norns owns the grid and the arc (their
// streams). Where each jack is comes from where its device is drawn now (devices.ts), glides
// and drags included, so a cable follows its device in the same frame. The shape of each cable
// is cable-curve.ts's.
//
// Drawn in one SVG layer behind the devices (#cables, the first thing in #devices): the jack
// tabs sticking out of each device's edge, the cables, and their plugs. Each shield also gets two
// marks under its tabs, in and out, filled while a cable is plugged in. The Mac's sound in and
// out are two small fixed jacks left and right of everything.
//
// With one norns nothing is drawn: there is nothing to patch.

import { build, type Cable, type ServerState } from "./patchbay";
import { CABLE, curve, path, resting, still, sway, type End, type Point, type Sway } from "./cable-curve";
import { devicesMoving, drawnDevices, onDevicesMove, setCanvasPad } from "./devices";
import { onInfo } from "./face";
import { onGrid } from "./grid";
import { onArc } from "./arc";

const SVGNS = "http://www.w3.org/2000/svg";
/** sizes in canvas units (one px of a device at its natural size) */
const TAB = { w: 40, out: 12, in: 4 }; // a jack tab: width, how far it sticks out, how far it hides under the body
const PLUG = { w: 18, l: 18 }; // a plug: width, length out of the tab
const CORD = 6; // a cable's width
const MAC_GAP = 56; // the Mac's jacks: this far beyond the devices on each side
/** the room the canvas keeps round the devices while cables show (devices.ts): above for the
 * arches over the jacks, beside for the Mac's jacks, and a little more space between devices */
const ROOM = { top: 150, right: 110, bottom: 24, left: 110, gap: 32 };
const NO_ROOM = { top: 0, right: 0, bottom: 0, left: 0, gap: 0 };
// the shield's jacks, as shares of its width, all on the top edge (the back of a real norns,
// where its sockets are): in and out where the mock has them, then the grid's and the arc's
const SHIELD_JACKS: Record<string, number> = {
  in: 302 / 816.5,
  out: 400 / 816.5,
  grid: 604 / 816.5,
  arc: 710 / 816.5,
};
// the grid's and the arc's jack: on their top edge too, this far in from the end nearer the
// norns they are plugged into
const LEAD_AT = 0.1;
// the marks under the in and out tabs, in the shield skin's own units
const SHIELD_VIEW = "0 0 816.5 793.7";
const MARK = { y: 68, size: 30 };

const container = document.getElementById("devices");
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

const state: ServerState = { b: false, patch: null, grid: null, arc: null };
const sways = new Map<string, { s: Sway; mid: Point | null }>();

// ---- the layer ----

const svg = document.createElementNS(SVGNS, "svg");
svg.id = "cables";
svg.setAttribute("aria-hidden", "true");
const tabs = document.createElementNS(SVGNS, "g");
tabs.setAttribute("class", "tabs");
const cords = document.createElementNS(SVGNS, "g");
cords.setAttribute("class", "cords");
const plugs = document.createElementNS(SVGNS, "g");
plugs.setAttribute("class", "plugs");
const macs = document.createElementNS(SVGNS, "g");
macs.setAttribute("class", "macs");
// cables under the tabs too, so one passing a device goes behind its jacks as it does its body
svg.append(cords, tabs, macs, plugs);
/** the Mac's two jacks, named */
const MAC_NAMES: Record<string, string> = { "mac-in.out": "Mac in", "mac-out.in": "Mac out" };
container?.prepend(svg);

/** keeps one element per key in a group, making new ones as needed and dropping the rest */
function pool(g: SVGGElement, tag: string, keys: string[]): Map<string, SVGElement> {
  const have = new Map<string, SVGElement>();
  for (const el of Array.from(g.children) as SVGElement[]) have.set(el.dataset.key ?? "", el);
  const out = new Map<string, SVGElement>();
  for (const k of keys) {
    let el = have.get(k);
    if (el) have.delete(k);
    else {
      el = document.createElementNS(SVGNS, tag) as SVGElement;
      el.dataset.key = k;
      g.appendChild(el);
    }
    out.set(k, el);
  }
  for (const el of have.values()) el.remove();
  return out;
}

// ---- where the jacks are ----

type Jack = End & { tab: { x: number; y: number; w: number; h: number } | null; unit: number };
const NORMAL = { top: { nx: 0, ny: -1 }, bottom: { nx: 0, ny: 1 }, left: { nx: -1, ny: 0 }, right: { nx: 1, ny: 0 } };
type Side = keyof typeof NORMAL;

/** a jack on a device's side, at a share of that side's length: its tab, and where a cable
 * leaves its plug */
function sideJack(r: { x: number; y: number; w: number; h: number }, side: Side, at: number, u: number): Jack {
  const { nx, ny } = NORMAL[side];
  const along = side === "top" || side === "bottom";
  const ex = side === "left" ? r.x : side === "right" ? r.x + r.w : r.x + r.w * at;
  const ey = side === "top" ? r.y : side === "bottom" ? r.y + r.h : r.y + r.h * at;
  const tw = TAB.w * u, th = (TAB.out + TAB.in) * u;
  const tab = along
    ? { x: ex - tw / 2, y: side === "top" ? ey - TAB.out * u : ey - TAB.in * u, w: tw, h: th }
    : { x: side === "left" ? ex - TAB.out * u : ex - TAB.in * u, y: ey - tw / 2, w: th, h: tw };
  const reach = (TAB.out + PLUG.l) * u;
  return { x: ex + nx * reach, y: ey + ny * reach, nx, ny, tab, unit: u };
}

/** every jack drawn now, by port id (patchbay.ts) */
function jacks(): Record<string, Jack> {
  const out: Record<string, Jack> = {};
  const devs = drawnDevices();
  const by = Object.fromEntries(devs.map((d) => [d.id, d]));
  const norns = { "norns-a": by.norns, "norns-b": by["norns-b"] };
  for (const [id, d] of Object.entries(norns)) {
    if (!d) continue;
    for (const [name, at] of Object.entries(SHIELD_JACKS)) out[`${id}.${name}`] = sideJack(d, "top", at, d.unit);
  }
  // the grid's and arc's jack: near the end facing the norns it is plugged into
  for (const kind of ["grid", "arc"] as const) {
    const d = by[kind];
    const owner = state[kind] && norns[`norns-${state[kind]}`];
    if (!d || !owner) continue;
    const left = owner.x + owner.w / 2 < d.x + d.w / 2;
    out[`${kind}.out`] = sideJack(d, "top", left ? LEAD_AT : 1 - LEAD_AT, d.unit);
  }
  // the Mac: left and right of everything, level with the top jacks' plugs
  if (devs.length) {
    const u = devs[0].unit;
    const left = Math.min(...devs.map((d) => d.x)), right = Math.max(...devs.map((d) => d.x + d.w));
    const a = out["norns-a.in"];
    const y = a ? a.y : Math.min(...devs.map((d) => d.y));
    out["mac-in.out"] = { x: left - MAC_GAP * u, y, nx: 1, ny: 0, tab: null, unit: u };
    out["mac-out.in"] = { x: right + MAC_GAP * u, y, nx: -1, ny: 0, tab: null, unit: u };
  }
  return out;
}

// ---- drawing ----

/** the curve between two jacks, worked out in canvas units (CABLE's numbers are units), then
 * back to page pixels; offset is the sway, in units too */
function shape(a: Jack, b: Jack, offset: Point = { x: 0, y: 0 }): [Point, Point, Point, Point] {
  const u = a.unit;
  const inU = (j: Jack): End => ({ x: j.x / u, y: j.y / u, nx: j.nx, ny: j.ny });
  return curve(inU(a), inU(b), CABLE, offset).map((p) => ({ x: p.x * u, y: p.y * u })) as [Point, Point, Point, Point];
}

const two = () => !!document.getElementById("device-b") && !document.getElementById("device-b")!.hidden;

let last = 0;
let raf = 0;

function draw(now: number) {
  raf = 0;
  const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
  last = now;
  const on = two();
  setCanvasPad(on ? ROOM : NO_ROOM);
  svg.toggleAttribute("hidden", !on);
  marks(on);
  if (!on) {
    sways.clear();
    pool(tabs, "rect", []);
    pool(cords, "path", []);
    pool(plugs, "rect", []);
    pool(macs, "g", []);
    last = 0;
    return;
  }
  const bay = build(state);
  const js = jacks();
  // cables only between jacks that are drawn
  const cables = bay.cables.filter((c) => js[c.from] && js[c.to]);
  const used = new Set(cables.flatMap((c) => [c.from, c.to]));

  // the tabs, one per jack on a device
  const tabIds = Object.keys(js).filter((id) => js[id].tab);
  const tabEls = pool(tabs, "rect", tabIds);
  for (const id of tabIds) {
    const t = js[id].tab!, el = tabEls.get(id)!;
    el.setAttribute("x", t.x.toFixed(2));
    el.setAttribute("y", t.y.toFixed(2));
    el.setAttribute("width", t.w.toFixed(2));
    el.setAttribute("height", t.h.toFixed(2));
    el.setAttribute("rx", (3 * js[id].unit).toFixed(2));
    el.classList.toggle("used", used.has(id));
  }

  // the cables, with their sway
  let swaying = false;
  const cordEls = pool(cords, "path", cables.flatMap((c) => [`${c.id}:edge`, c.id]));
  for (const c of cables) {
    const a = js[c.from], b = js[c.to];
    const plain = shape(a, b);
    const mid = { x: (plain[1].x + plain[2].x) / 2, y: (plain[1].y + plain[2].y) / 2 };
    const sw = sways.get(c.id) ?? { s: still(), mid: null };
    if (!reduced.matches && sw.mid) {
      sw.s = sway(sw.s, { x: (mid.x - sw.mid.x) / a.unit, y: (mid.y - sw.mid.y) / a.unit }, dt);
      if (!resting(sw.s)) swaying = true;
    } else sw.s = still();
    sw.mid = mid;
    sways.set(c.id, sw);
    const d = path(shape(a, b, { x: sw.s.x, y: sw.s.y }));
    const w = CORD * a.unit;
    const edge = cordEls.get(`${c.id}:edge`)!, cord = cordEls.get(c.id)!;
    edge.setAttribute("class", `edge ${c.carries}`);
    edge.setAttribute("d", d);
    edge.setAttribute("stroke-width", (w + 2 * a.unit).toFixed(2));
    cord.setAttribute("class", `cord ${c.carries}`);
    cord.setAttribute("d", d);
    cord.setAttribute("stroke-width", w.toFixed(2));
  }
  for (const id of sways.keys()) if (!cables.some((c) => c.id === id)) sways.delete(id);

  // the plugs, one at each end of each cable, along its jack's way out
  const ends = cables.flatMap((c) => [c.from, c.to]);
  const plugEls = pool(plugs, "rect", [...new Set(ends)]);
  for (const id of new Set(ends)) {
    const j = js[id], el = plugEls.get(id)!;
    const u = j.unit, len = PLUG.l * u, wid = PLUG.w * u;
    // from the tab's tip (or the Mac's jack) back along the way out to the cable's start
    const x0 = j.x - j.nx * len, y0 = j.y - j.ny * len;
    const x = Math.min(x0, j.x) - (j.nx ? 0 : wid / 2), y = Math.min(y0, j.y) - (j.ny ? 0 : wid / 2);
    el.setAttribute("x", x.toFixed(2));
    el.setAttribute("y", y.toFixed(2));
    el.setAttribute("width", (j.nx ? len : wid).toFixed(2));
    el.setAttribute("height", (j.ny ? len : wid).toFixed(2));
    el.setAttribute("rx", (3 * u).toFixed(2));
  }

  // the Mac's jacks: a socket behind the plug, and its name above
  const macIds = Object.keys(MAC_NAMES).filter((id) => js[id]);
  const macEls = pool(macs, "g", macIds);
  for (const id of macIds) {
    const j = js[id], u = j.unit, g = macEls.get(id)!;
    if (!g.firstChild) {
      const sock = document.createElementNS(SVGNS, "rect");
      const name = document.createElementNS(SVGNS, "text");
      name.textContent = MAC_NAMES[id];
      g.append(sock, name);
    }
    const [sock, name] = Array.from(g.children) as SVGElement[];
    const back = { x: j.x - j.nx * PLUG.l * u, y: j.y };
    const size = (PLUG.w + 8) * u;
    sock.setAttribute("x", (back.x - (j.nx > 0 ? size : 0)).toFixed(2));
    sock.setAttribute("y", (back.y - size / 2).toFixed(2));
    sock.setAttribute("width", size.toFixed(2));
    sock.setAttribute("height", size.toFixed(2));
    sock.setAttribute("rx", (4 * u).toFixed(2));
    name.setAttribute("x", (back.x - j.nx * size / 2).toFixed(2));
    name.setAttribute("y", (back.y - size / 2 - 8 * u).toFixed(2));
    name.setAttribute("font-size", (11 * u).toFixed(2));
  }

  marks(true, used);
  if (swaying || devicesMoving()) schedule();
  else last = 0;
}

function schedule() {
  if (!raf) raf = requestAnimationFrame(draw);
}

// ---- the in and out marks on each shield ----

const markLayers = new Map<string, SVGSVGElement>();

/** two triangles under each shield's in and out tabs: in points down (into it), out points up;
 * filled while a cable is plugged in */
function marks(on: boolean, used: Set<string> = new Set()) {
  for (const [block, port] of [
    ["device", "norns-a"],
    ["device-b", "norns-b"],
  ]) {
    const el = document.getElementById(block);
    let layer = markLayers.get(block);
    if (!on || !el) {
      layer?.remove();
      markLayers.delete(block);
      continue;
    }
    if (!layer || layer.parentElement !== el) {
      layer = document.createElementNS(SVGNS, "svg");
      layer.setAttribute("class", "layer jack-marks");
      layer.setAttribute("viewBox", SHIELD_VIEW);
      layer.setAttribute("aria-hidden", "true");
      const s = MARK.size, h = (s * Math.sqrt(3)) / 2, y = MARK.y;
      for (const [name, x, down] of [
        ["in", 302, true],
        ["out", 400, false],
      ] as const) {
        const t = document.createElementNS(SVGNS, "path");
        const tip = down ? y + h / 2 : y - h / 2, base = down ? y - h / 2 : y + h / 2;
        t.setAttribute("d", `M${x - s / 2} ${base}L${x + s / 2} ${base}L${x} ${tip}Z`);
        t.dataset.port = name;
        layer.appendChild(t);
      }
      el.appendChild(layer);
      markLayers.set(block, layer);
    }
    for (const t of Array.from(layer.children) as SVGElement[]) t.classList.toggle("used", used.has(`${port}.${t.dataset.port}`));
  }
}

// ---- following the server and the devices ----

onInfo((info) => {
  const b = !!info.b, patch = info.patch ?? null;
  if (b === state.b && patch === state.patch) return;
  state.b = b;
  state.patch = patch;
  schedule();
});
onGrid((s) => {
  const owner = s.size ? (s.owner === "b" ? "b" : "a") : null;
  if (owner !== state.grid) {
    state.grid = owner;
    schedule();
  }
});
onArc((s) => {
  const owner = s.size ? (s.owner === "b" ? "b" : "a") : null;
  if (owner !== state.arc) {
    state.arc = owner;
    schedule();
  }
});
onDevicesMove(schedule);
window.addEventListener("resize", schedule);
reduced.addEventListener("change", schedule);
schedule();

// for the screenshot loop and tests: the cables drawn now
Object.assign(window, {
  gaCables: () => build(state).cables.map((c: Cable) => c.id),
});
