// cable-curve.ts - the shape of a patch cable between two jacks: sums only, no page (cables.ts
// draws it; cable-curve.test.ts checks it with answers known beforehand).
//
// One cubic Bezier curve per cable. Its two inner points (the handles) are what give it its
// shape, so they are worked out from the jacks rather than drawn by hand:
//   - each handle points straight out of its jack, along the jack's side, so the cable leaves
//     the plug outwards and never kinks there (gravity tilts a sideways one down a little:
//     under 15 degrees up to 400 units)
//   - each handle is HANDLE times the distance between the plugs long, kept between HANDLE_MIN
//     and HANDLE_MAX: short cables stay tight, long ones bend wide and relaxed
//   - both handles then drop by the same amount (gravity), so the middle of the cable hangs SAG
//     times the distance lower than it would be, up to SAG_MAX. A cubic's middle moves 3/4 as
//     far as its handles, so the handles drop 4/3 of the sag.
//   - when two jacks face each other close up, the handles shrink to half the distance, so the
//     curve can't fold back on itself. (A jack facing right away from the other end, as when a
//     device is turned round its partner, can give a loop: a real cable does that too.)
// The numbers live in CABLE, so the test page (?view=cables) can try others.
//
// The sway: the ends move exactly with their devices, but a cable's sag lags a little behind,
// on a spring, so a dragged device's cables swing slightly and come to rest. sway() steps the
// spring one frame on.

export type Point = { x: number; y: number };
/** a jack: where the cable leaves its plug, and the way out of the jack (a unit vector) */
export type End = Point & { nx: number; ny: number };

export const CABLE = {
  /** handle length, as a share of the distance between the plugs */
  handle: 0.5,
  handleMin: 24,
  handleMax: 200,
  /** how far the middle hangs below where it would be, as a share of the distance */
  sag: 0.1,
  /** ... but never more than this, so a long cable still arches over the devices it passes */
  sagMax: 40,
  /** the sway spring: stiffness and damping (per second squared, per second) and how much of
   * an end's movement the sag takes up as a push */
  stiffness: 400,
  damping: 34,
  inertia: 0.6,
};
export type CableShape = typeof CABLE;

/** the four points of the cubic: from, handle, handle, to. offset is the sway (cables.ts). */
export function curve(a: End, b: End, shape: CableShape = CABLE, offset: Point = { x: 0, y: 0 }): [Point, Point, Point, Point] {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  let h = Math.min(shape.handleMax, Math.max(shape.handleMin, shape.handle * d));
  // facing each other close up: never longer than half the way, or the handles cross
  const facing = a.nx * (b.x - a.x) + a.ny * (b.y - a.y) > 0 && b.nx * (a.x - b.x) + b.ny * (a.y - b.y) > 0;
  if (facing) h = Math.min(h, d / 2);
  const drop = (4 / 3) * Math.min(shape.sagMax, shape.sag * d);
  return [
    { x: a.x, y: a.y },
    { x: a.x + a.nx * h + offset.x, y: a.y + a.ny * h + drop + offset.y },
    { x: b.x + b.nx * h + offset.x, y: b.y + b.ny * h + drop + offset.y },
    { x: b.x, y: b.y },
  ];
}

/** the SVG path for a cable */
export function path(p: [Point, Point, Point, Point]): string {
  const f = (q: Point) => `${q.x.toFixed(2)} ${q.y.toFixed(2)}`;
  return `M${f(p[0])}C${f(p[1])} ${f(p[2])} ${f(p[3])}`;
}

/** a point on the cubic, t from 0 to 1 */
export function at(p: [Point, Point, Point, Point], t: number): Point {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return { x: a * p[0].x + b * p[1].x + c * p[2].x + d * p[3].x, y: a * p[0].y + b * p[1].y + c * p[2].y + d * p[3].y };
}

/** a cable's sway: the offset its handles are pushed by, and how fast that changes */
export type Sway = { x: number; y: number; vx: number; vy: number };
export const still = (): Sway => ({ x: 0, y: 0, vx: 0, vy: 0 });

/** steps the sway dt seconds on. moved is how far the cable's middle moved since the last
 * frame: the sag is left a little behind it, then springs back. */
export function sway(s: Sway, moved: Point, dt: number, shape: CableShape = CABLE): Sway {
  // left behind: an end that moves drags the middle late
  let x = s.x - moved.x * shape.inertia, y = s.y - moved.y * shape.inertia;
  let vx = s.vx, vy = s.vy;
  // spring back, in small steps so a slow frame can't blow it up
  const steps = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    vx += (-shape.stiffness * x - shape.damping * vx) * h;
    vy += (-shape.stiffness * y - shape.damping * vy) * h;
    x += vx * h;
    y += vy * h;
  }
  return { x, y, vx, vy };
}

/** whether a sway has come to rest (under a twentieth of a unit, and barely moving) */
export const resting = (s: Sway) => Math.abs(s.x) < 0.05 && Math.abs(s.y) < 0.05 && Math.abs(s.vx) < 0.5 && Math.abs(s.vy) < 0.5;
