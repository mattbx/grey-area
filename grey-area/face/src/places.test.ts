// places.test.ts - the canvas sums against numbers worked out by hand. Sizes are round so the
// sums are easy to follow: a shield 400 x 400, the grid 760 x 380, the arc 760 x 200.
import { describe, expect, it } from "vitest";
import { bounds, cleanPlaces, clashes, freeSpot, nearestFree, overlaps, snap, stepPast } from "./places";

const SHIELD = { w: 400, h: 400 };
const A = { x: 0, y: 0, ...SHIELD };

describe("snap", () => {
  it("rounds to the nearest 8", () => {
    expect([snap(3), snap(4.1), snap(-4.1), snap(400)]).toEqual([0, 8, -8, 400]);
  });
});

describe("overlaps", () => {
  it("counts sharing an edge as free", () => {
    expect(overlaps(A, { x: 400, y: 0, w: 10, h: 10 })).toBe(false);
    expect(overlaps(A, { x: 399, y: 0, w: 10, h: 10 })).toBe(true);
    expect(overlaps(A, { x: 0, y: 400, w: 10, h: 10 })).toBe(false);
  });
});

describe("nearestFree", () => {
  it("keeps a free drop where it is, snapped", () => {
    expect(nearestFree({ x: 503, y: 13 }, SHIELD, [A])).toEqual({ x: 504, y: 16 });
  });

  it("moves a drop on another device to the nearest free spot", () => {
    // dropped at (380, 0), 20 into A's right edge: free at x 400, 20 away; anything up, down or
    // left is 400 away or more
    expect(nearestFree({ x: 380, y: 0 }, SHIELD, [A])).toEqual({ x: 400, y: 0 });
    // dropped at (0, 350): 50 up would still overlap, so straight down to y 400
    expect(nearestFree({ x: 0, y: 350 }, SHIELD, [A])).toEqual({ x: 0, y: 400 });
  });

  it("never lands on any of the others", () => {
    const others = [A, { x: 400, y: 0, ...SHIELD }, { x: 0, y: 400, w: 760, h: 380 }];
    for (const want of [{ x: 200, y: 200 }, { x: 600, y: 100 }, { x: 300, y: 500 }]) {
      expect(clashes(nearestFree(want, SHIELD, others), SHIELD, others)).toBe(false);
    }
  });
});

describe("freeSpot", () => {
  it("puts norns B right of A, 16 apart", () => {
    expect(freeSpot(SHIELD, A, [A])).toEqual({ x: 416, y: 0 });
  });

  it("puts a device under its partner when the right is taken", () => {
    const B = { x: 416, y: 0, ...SHIELD };
    // right of A clashes with B, so under A: 400 + 16
    expect(freeSpot({ w: 760, h: 380 }, A, [A, B])).toEqual({ x: 0, y: 416 });
  });

  it("starts at the origin on an empty canvas", () => {
    expect(freeSpot(SHIELD, null, [])).toEqual({ x: 0, y: 0 });
  });

  it("rounds the spot up onto the grid", () => {
    // right of a 394-wide shield: 394 + 16 = 410, up to 416
    expect(freeSpot(SHIELD, { x: 0, y: 0, w: 394, h: 383 }, [{ x: 0, y: 0, w: 394, h: 383 }])).toEqual({ x: 416, y: 0 });
  });
});

describe("bounds", () => {
  it("wraps every rect", () => {
    expect(bounds([A, { x: 416, y: -40, ...SHIELD }])).toEqual({ x: 0, y: -40, w: 816, h: 440 });
    expect(bounds([])).toBeNull();
  });
});

describe("stepPast", () => {
  it("steps one when the way is clear", () => {
    expect(stepPast({ x: 500, y: 0 }, 8, 0, SHIELD, [A])).toEqual({ x: 508, y: 0 });
  });

  it("jumps past a device in the way", () => {
    // touching A at x 400, going left: 392 down to -392 all overlap A (0 to 400), so it jumps
    // to -400, touching A's other side
    expect(stepPast({ x: 400, y: 0 }, -8, 0, SHIELD, [A])).toEqual({ x: -400, y: 0 });
  });
});

describe("cleanPlaces", () => {
  it("keeps known ids with finite numbers only", () => {
    expect(cleanPlaces({ norns: { x: 1, y: 2 }, grid: { x: "1", y: 2 }, arc: { x: NaN, y: 0 }, tape: { x: 0, y: 0 } }, ["norns", "grid", "arc"]))
      .toEqual({ norns: { x: 1, y: 2 } });
    expect(cleanPlaces(null, ["norns"])).toBeNull();
    expect(cleanPlaces([], ["norns"])).toBeNull();
  });
});
