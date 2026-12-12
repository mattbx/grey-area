// places.ts - where each device sits on the canvas once it has been moved: the sums only, no
// page (devices.ts does the page; places.test.ts checks these with numbers worked out by hand).
//
// A place is a device's top-left corner in canvas units: one unit is one pixel of the device
// drawn at its natural size (norns 760 wide, a shield 394). The whole canvas is then scaled by
// one factor to fit the window (devices.ts), so the places never change with the window.
//
// Devices never overlap (touching is fine). A dropped device snaps to an 8-unit grid and, if it
// lands on another, moves to the nearest free spot. A device that comes on with no place yet
// goes into the first free spot beside its partner (norns B beside norns A, the grid and arc
// under a norns), so turning one on never moves the others.

export type Place = { x: number; y: number };
export type Size = { w: number; h: number };
export type Rect = Place & Size;

/** the grid a dropped device snaps to, and a keyboard move's step */
export const SNAP = 8;
/** the space a new device leaves beside its partner (the page's gap between devices) */
export const SPACE = 16;

export const snap = (v: number) => Math.round(v / SNAP) * SNAP;
const snapUp = (v: number) => Math.ceil(v / SNAP - 1e-9) * SNAP;

/** whether two rects overlap (sharing an edge doesn't count) */
export const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9 && a.y < b.y + b.h - 1e-9 && b.y < a.y + a.h - 1e-9;

/** whether a device of this size at `at` would overlap any of the others */
export function clashes(at: Place, size: Size, others: Rect[]): boolean {
  const r = { x: at.x, y: at.y, w: size.w, h: size.h };
  return others.some((o) => overlaps(r, o));
}

/** the free spot on the snap grid nearest to `want` (itself, snapped, when it is free). Looks
 * outwards ring by ring and stops once no nearer spot can be left. */
export function nearestFree(want: Place, size: Size, others: Rect[], maxRings = 400): Place {
  const cx = snap(want.x), cy = snap(want.y);
  let best: Place | null = null, bestD = Infinity;
  for (let r = 0; r <= maxRings; r++) {
    // every spot on ring r is at least r steps away along one axis
    if (best && r * SNAP > bestD) break;
    for (let i = -r; i <= r; i++) {
      for (const [dx, dy] of r === 0 ? [[0, 0]] : [[i, -r], [i, r], [-r, i], [r, i]]) {
        const p = { x: cx + dx * SNAP, y: cy + dy * SNAP };
        if (clashes(p, size, others)) continue;
        const d = Math.hypot(p.x - want.x, p.y - want.y);
        if (d < bestD) { best = p; bestD = d; }
      }
    }
  }
  return best ?? { x: cx, y: cy };
}

/** the first free spot for a new device: right of its partner, then below it, then right of and
 * below each of the others in turn, a SPACE away; failing all, the nearest free spot right of
 * everything */
export function freeSpot(size: Size, partner: Rect | null, others: Rect[]): Place {
  const next = (o: Rect) => [
    { x: snapUp(o.x + o.w + SPACE), y: o.y },
    { x: o.x, y: snapUp(o.y + o.h + SPACE) },
  ];
  const tries = [...(partner ? next(partner) : []), ...others.flatMap(next)];
  if (!partner && !others.length) return { x: 0, y: 0 };
  for (const p of tries) if (!clashes(p, size, others)) return p;
  const b = bounds(others)!;
  return nearestFree({ x: b.x + b.w + SPACE, y: b.y }, size, others);
}

/** the box round all of these, or null for none */
export function bounds(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  const x = Math.min(...rects.map((r) => r.x)), y = Math.min(...rects.map((r) => r.y));
  const r = Math.max(...rects.map((r) => r.x + r.w)), b = Math.max(...rects.map((r) => r.y + r.h));
  return { x, y, w: r - x, h: b - y };
}

/** a keyboard move: one step (SNAP units, two with Shift) in a direction, carried on past any
 * device in the way so it never stops on top of one. Stays put if there is nowhere to go
 * within 400 steps. */
export function stepPast(from: Place, dx: number, dy: number, size: Size, others: Rect[]): Place {
  for (let k = 1; k <= 400; k++) {
    const p = { x: from.x + dx * k, y: from.y + dy * k };
    if (!clashes(p, size, others)) return p;
  }
  return from;
}

/** saved places made safe: finite x and y for known ids only */
export function cleanPlaces(saved: unknown, ids: readonly string[]): Record<string, Place> | null {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return null;
  const out: Record<string, Place> = {};
  for (const id of ids) {
    const p = (saved as Record<string, unknown>)[id] as { x?: unknown; y?: unknown } | undefined;
    if (p && typeof p.x === "number" && typeof p.y === "number" && Number.isFinite(p.x) && Number.isFinite(p.y)) {
      out[id] = { x: p.x, y: p.y };
    }
  }
  return out;
}
