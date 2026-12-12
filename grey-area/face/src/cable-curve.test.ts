// cable-curve.test.ts - the cable's shape against answers known beforehand.
import { describe, expect, it } from "vitest";
import { at, CABLE, curve, resting, still, sway, type End } from "./cable-curve";

const UP = { nx: 0, ny: -1 }, RIGHT = { nx: 1, ny: 0 }, LEFT = { nx: -1, ny: 0 }, DOWN = { nx: 0, ny: 1 };
const NOSAG = { ...CABLE, sag: 0 };

describe("curve", () => {
  it("starts and ends exactly on the plugs", () => {
    const a: End = { x: 10, y: 20, ...UP }, b: End = { x: 430, y: 20, ...UP };
    const p = curve(a, b);
    expect(at(p, 0)).toEqual({ x: 10, y: 20 });
    const end = at(p, 1);
    expect(end.x).toBeCloseTo(430, 9);
    expect(end.y).toBeCloseTo(20, 9);
  });

  it("makes handles half the distance, between 24 and 200", () => {
    // 100 apart: 50; 30 apart: 24 (the floor); 1000 apart: 200 (the ceiling). Facing up, no sag.
    for (const [d, h] of [[100, 50], [30, 24], [1000, 200]]) {
      const p = curve({ x: 0, y: 0, ...UP }, { x: d, y: 0, ...UP }, NOSAG);
      expect(p[1]).toEqual({ x: 0, y: -h });
    }
  });

  it("drops the middle by the sag times the distance", () => {
    // two jacks facing each other 400 apart: with no sag the middle is on the line; with sag
    // 0.1 it hangs 40 lower
    const a: End = { x: 0, y: 0, ...RIGHT }, b: End = { x: 400, y: 0, ...LEFT };
    expect(at(curve(a, b, NOSAG), 0.5).y).toBeCloseTo(0, 9);
    expect(at(curve(a, b), 0.5).y).toBeCloseTo(40, 9);
    // 1000 apart it would be 100, but the sag stops at 40
    expect(at(curve(a, { ...b, x: 1000 }), 0.5).y).toBeCloseTo(40, 9);
  });

  it("arches over two top jacks side by side", () => {
    // A's out and B's in, 380 apart along the top edge: handles 190 up, dropped 4/3 x 38 = 50.7,
    // so the middle peaks 3/4 x (190 - 50.7) = 104.5 above the jacks
    const p = curve({ x: 0, y: 0, ...UP }, { x: 380, y: 0, ...UP });
    expect(at(p, 0.5).y).toBeCloseTo(-0.75 * (190 - (4 / 3) * 38), 9);
  });

  it("leaves each plug outwards, within 15 degrees of its jack's way out up to 400 units", () => {
    const ways = [UP, RIGHT, LEFT, DOWN];
    for (const wa of ways) for (const wb of ways) for (const [dx, dy] of [[300, 0], [0, 300], [200, 280], [-150, 90], [40, 10]]) {
      const a: End = { x: 0, y: 0, ...wa }, b: End = { x: dx, y: dy, ...wb };
      if (Math.hypot(dx, dy) > 400) continue;
      const p = curve(a, b);
      for (const [e, h] of [[a, p[1]], [b, p[2]]] as const) {
        const tx = h.x - e.x, ty = h.y - e.y;
        const cos = (tx * e.nx + ty * e.ny) / Math.hypot(tx, ty);
        expect(cos).toBeGreaterThan(Math.cos((15 * Math.PI) / 180));
      }
    }
  });

  it("never folds back on itself while neither jack faces away from the other end", () => {
    // no two non-neighbouring pieces of the curve cross, over a sweep of layouts: every jack
    // pointing towards the other end's side (as the page places them; one facing straight
    // away can loop, as a real cable does)
    const ways = [UP, RIGHT, LEFT, DOWN];
    const cross = (p: { x: number; y: number }[], i: number, j: number) => {
      const [a, b, c, d] = [p[i], p[i + 1], p[j], p[j + 1]];
      const o = (p1: typeof a, p2: typeof a, p3: typeof a) => Math.sign((p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x));
      return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
    };
    let checked = 0;
    for (const wa of ways) for (const wb of ways) for (let dx = -600; dx <= 600; dx += 150) for (let dy = -600; dy <= 600; dy += 150) {
      if (!dx && !dy) continue;
      if (wa.nx * dx + wa.ny * dy < 0 || wb.nx * -dx + wb.ny * -dy < 0) continue;
      const p = curve({ x: 0, y: 0, ...wa }, { x: dx, y: dy, ...wb });
      const pts = Array.from({ length: 65 }, (_, i) => at(p, i / 64));
      for (let i = 0; i < 64; i++) for (let j = i + 2; j < 64; j++) expect(cross(pts, i, j)).toBe(false);
      checked++;
    }
    expect(checked).toBeGreaterThan(300);
  });
});

describe("sway", () => {
  it("does nothing when nothing moves", () => {
    expect(sway(still(), { x: 0, y: 0 }, 1 / 60)).toEqual(still());
  });

  it("lags behind a move, then comes to rest within a third of a second", () => {
    let s = sway(still(), { x: 10, y: 0 }, 1 / 60);
    expect(s.x).toBeLessThan(0); // left behind
    let t = 1 / 60;
    while (!resting(s) && t < 2) {
      s = sway(s, { x: 0, y: 0 }, 1 / 60);
      t += 1 / 60;
    }
    expect(resting(s)).toBe(true);
    expect(t).toBeLessThan(0.34);
  });

  it("stays put however slow the frame", () => {
    const s = sway({ x: 5, y: 5, vx: 0, vy: 0 }, { x: 0, y: 0 }, 0.5);
    expect(Math.abs(s.x)).toBeLessThan(5);
  });
});
