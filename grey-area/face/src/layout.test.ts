// layout.test.ts - fit() and the order helpers against numbers worked out by hand.
// The shapes are rounded so the sums are easy to follow: norns 760 x 494 (0.65), the grid 128
// 760 x 380 (0.5), the arc 4 760 x 190 (0.25). The area is a 1440 x 900 window less the
// page's margins: 16 px each side, 70 px at the top for the logo and the bar, 16 at the bottom.
import { describe, expect, it } from "vitest";
import { cleanOrder, fit, fitColumn, moveTo, pairBox, type Box } from "./layout";

const NORNS: Box = { id: "norns", w: 760, ratio: 0.65 };
const GRID: Box = { id: "grid", w: 760, ratio: 0.5 };
const ARC: Box = { id: "arc", w: 760, ratio: 0.25 };
const WIDE = { x: 16, y: 70, w: 1408, h: 814 };
const OPTS = { gap: 16, fitHeight: true, minScale: 0.4 };

describe("fit", () => {
  it("draws norns alone at its full size, centred", () => {
    const f = fit([NORNS], WIDE, OPTS);
    expect(f.mode).toBe("column");
    expect(f.scale).toBe(1);
    // (1408 - 760) / 2 = 324 in from the area's left; (814 - 494) / 2 = 160 down
    expect(f.rects.norns).toEqual({ x: 340, y: 230, w: 760, h: 494 });
  });

  it("puts norns left and grid and arc on its right when all three are on", () => {
    const f = fit([NORNS, GRID, ARC], WIDE, OPTS);
    // split: (1408 - 16) / (760 + 760) = 0.9158 beats the column's 782 / 1064 = 0.7349
    expect(f.mode).toBe("split");
    expect(f.scale).toBeCloseTo(1392 / 1520, 12);
    const { norns, grid, arc } = f.rects;
    // 760 x 0.9158 = 696 each; 696 + 16 + 696 fills the 1408 exactly, so it starts at 16
    expect(norns.x).toBeCloseTo(16, 9);
    expect(norns.w).toBeCloseTo(696, 9);
    expect(grid.x).toBeCloseTo(16 + 696 + 16, 9);
    expect(arc.x).toBeCloseTo(728, 9);
    // norns 452.4 high, centred: 70 + (814 - 452.4) / 2
    expect(norns.y).toBeCloseTo(250.8, 9);
    // grid 348 + 16 + arc 174 = 538, centred on the same middle: 70 + (814 - 538) / 2 = 208
    expect(grid.y).toBeCloseTo(208, 9);
    expect(arc.y).toBeCloseTo(208 + 348 + 16, 9);
    expect(arc.h).toBeCloseTo(174, 9);
  });

  it("keeps a column when it fits the window at full size", () => {
    // norns + arc: 494 + 16 + 190 = 700 fits in 814 at scale 1; the split would be 0.9158
    const f = fit([NORNS, ARC], WIDE, OPTS);
    expect(f.mode).toBe("column");
    expect(f.scale).toBe(1);
    expect(f.rects.norns.y).toBe(70 + (814 - 700) / 2);
    expect(f.rects.arc.y).toBe(f.rects.norns.y + 494 + 16);
  });

  it("puts whichever device is first on the left", () => {
    const f = fit([GRID, NORNS, ARC], WIDE, OPTS);
    expect(f.mode).toBe("split");
    expect(f.rects.grid.x).toBeCloseTo(16, 9);
    expect(f.rects.norns.x).toBeCloseTo(728, 9);
    expect(f.rects.norns.y).toBeLessThan(f.rects.arc.y);
  });

  it("stacks full width on a narrow window and lets the page scroll", () => {
    const narrow = { x: 16, y: 70, w: 360, h: 600 };
    const f = fit([NORNS, GRID, ARC], narrow, { ...OPTS, fitHeight: false });
    expect(f.mode).toBe("column");
    expect(f.scale).toBeCloseTo(360 / 760, 12);
    expect(f.rects.norns.x).toBeCloseTo(16, 9);
    expect(f.rects.norns.y).toBe(70); // from the top: the shortcuts follow straight after
    // (494 + 380 + 190) x 360 / 760 = 504, plus two gaps: only the width set the scale
    expect(f.h).toBeCloseTo(536, 9);
  });

  it("each device still fits the height on its own on a narrow, short window", () => {
    // a phone on its side: 700 wide, 300 high. Width alone allows 700 / 760 = 0.92, but norns
    // must fit 300 high: 300 / 494 = 0.607
    const f = fit([NORNS, GRID], { x: 0, y: 0, w: 700, h: 300 }, { ...OPTS, fitHeight: false });
    expect(f.scale).toBeCloseTo(300 / 494, 12);
  });

  it("stops shrinking a column at minScale and lets it run past the bottom", () => {
    // 300 high: (300 - 32) / 1064 = 0.25 is below 0.4, so 0.4, and 1064 x 0.4 + 32 = 457.6
    const short = { x: 16, y: 70, w: 1408, h: 300 };
    const f = fitColumn([NORNS, GRID, ARC], short, OPTS);
    expect(f.scale).toBe(0.4);
    expect(f.h).toBeCloseTo(457.6, 9);
    expect(f.rects.norns.y).toBe(70); // from the top, not centred off the top of the page
  });

  it("has nothing to place when no device is shown", () => {
    expect(fit([], WIDE, OPTS)).toEqual({ mode: "column", scale: 1, rects: {}, h: 0 });
  });
});

describe("moveTo", () => {
  it("moves a device to a place in the order", () => {
    expect(moveTo(["norns", "grid", "arc"], "arc", 0)).toEqual(["arc", "norns", "grid"]);
    expect(moveTo(["norns", "grid", "arc"], "norns", 1)).toEqual(["grid", "norns", "arc"]);
    expect(moveTo(["norns", "grid", "arc"], "norns", 9)).toEqual(["grid", "arc", "norns"]);
    expect(moveTo(["norns", "grid", "arc"], "grid", -1)).toEqual(["grid", "norns", "arc"]);
  });
});

describe("cleanOrder", () => {
  it("keeps a good saved order", () => {
    expect(cleanOrder(["arc", "norns", "norns-b", "grid"])).toEqual(["arc", "norns", "norns-b", "grid", "twister", "keys"]);
  });
  it("drops unknown and repeated ids and adds missing ones in their usual place", () => {
    expect(cleanOrder(["grid", "tape", "grid"])).toEqual(["grid", "norns", "norns-b", "arc", "twister", "keys"]);
  });
  it("puts norns B straight after norns A in an order saved before two norns", () => {
    expect(cleanOrder(["arc", "norns", "grid"])).toEqual(["arc", "norns", "norns-b", "grid", "twister", "keys"]);
  });
  it("falls back to norns, norns B, grid, arc for anything that isn't a list", () => {
    expect(cleanOrder(null)).toEqual(["norns", "norns-b", "grid", "arc", "twister", "keys"]);
    expect(cleanOrder("arc")).toEqual(["norns", "norns-b", "grid", "arc", "twister", "keys"]);
  });
});

describe("pairBox", () => {
  it("puts two shields side by side with a gap that scales with them", () => {
    // the shield skin: 394 px wide, 816.5 x 793.7 units, so 383.0 px high
    const p = pairBox(394, 793.7 / 816.5, 24);
    // 394 + 24 + 394 = 812 wide, still 383.0 high
    expect(p.w).toBe(812);
    expect(p.ratio * p.w).toBeCloseTo((394 * 793.7) / 816.5, 9);
    expect(p.ratio).toBeCloseTo(382.998 / 812, 6);
    // 24 / 812 = 2.9557 %
    expect(p.gapPct).toBeCloseTo(2.95567, 4);
  });

  it("fits the pair, the grid and the arc like any three devices", () => {
    const pair = pairBox(394, 793.7 / 816.5, 24);
    const f = fit([{ id: "norns", w: pair.w, ratio: pair.ratio }, GRID, ARC], WIDE, OPTS);
    // split: (1408 - 16) / (812 + 760) = 0.8855; column: (814 - 32) / (383 + 380 + 190) = 0.8206
    expect(f.mode).toBe("split");
    expect(f.scale).toBeCloseTo(1392 / 1572, 9);
  });
});
