// norns-art.test.ts - checks norns-art.ts's sums and the black skin's numbers (pnpm test)
import { describe, expect, test } from "vitest";
import { insideLine, nornsShapes, type NornsArtSpec } from "./norns-art";
import blackJson from "../public/skins/black/skin.json?raw";

const black = JSON.parse(blackJson) as NornsArtSpec & {
  viewBox: number[];
  screen: { x: number; y: number; w: number; h: number };
  controls: Record<string, { cx: number; cy: number; r: number }>;
};

describe("insideLine", () => {
  test("covers exactly r - w/2 to r", () => {
    // a knob's rim: 2.90132 wide inside the gap's edge at 76
    const l = insideLine(76, 2.90132);
    expect(l.r - l["stroke-width"] / 2).toBeCloseTo(76 - 1.45066, 10);
    expect(l.r + l["stroke-width"] / 2).toBeCloseTo(76, 10);
    expect(l).toEqual({ r: 76 - 2.90132 / 4, "stroke-width": 2.90132 / 2 });
  });
});

describe("nornsShapes", () => {
  const shapes = nornsShapes(black, black.controls);

  test("5 jacks, the body, the glass, then 4 circles for each of the 6 controls", () => {
    expect(shapes).toHaveLength(5 + 1 + 1 + 6 * 4);
    expect(shapes.slice(0, 7).map((s) => s.part)).toEqual([
      "jack", "jack", "jack", "jack", "jack", "body", "glass",
    ]);
    expect(shapes.slice(7).map((s) => s.part)).toEqual(
      Array.from({ length: 6 }, () => ["well", "rim", "cap", "bevel"]).flat(),
    );
  });

  test("the jacks sit along the top at their own x", () => {
    expect(shapes.slice(0, 5).map((s) => s.attrs.x)).toEqual([110, 284, 458, 632, 808]);
    for (const s of shapes.slice(0, 5)) expect(s.attrs).toMatchObject({ y: 0, width: 81, height: 26, rx: 6 });
  });

  test("the body and glass outlines are their edge width", () => {
    expect(shapes[5].attrs).toEqual({ x: 1, y: 15, width: 1573, height: 1014, rx: 16, "stroke-width": 3.10855 });
    expect(shapes[6].attrs).toEqual({ x: 125, y: 586, width: 687, height: 355, rx: 6, "stroke-width": 4.14474 });
  });

  test("keys and knobs take their own sizes, round their control's centre", () => {
    const at = (id: string) => {
      const i = Object.keys(black.controls).indexOf(id);
      return shapes.slice(7 + i * 4, 11 + i * 4);
    };
    const [well, , cap] = at("k1");
    expect(well.attrs).toEqual({ cx: 176, cy: 417, r: 48 });
    expect(cap.attrs).toEqual({ cx: 176, cy: 417, r: 38.473 });
    const [ewell, erim, ecap, ebevel] = at("e2");
    expect(ewell.attrs).toEqual({ cx: 1106, cy: 686, r: 76 });
    expect(ecap.attrs).toEqual({ cx: 1106, cy: 686, r: 64.5 });
    expect(erim.attrs.r).toBeCloseTo(76 - 2.90132 / 4, 10);
    expect(ebevel.attrs.r).toBeCloseTo(64.5 - 6.2171 / 4, 10);
  });
});

describe("the black skin", () => {
  test("each key's hit area is its gap; each knob's sits just inside it", () => {
    for (const [id, c] of Object.entries(black.controls)) {
      if (id[0] === "k") expect(c.r).toBe(black.key.well);
      else expect(c.r).toBeLessThan(black.enc.well);
    }
  });

  test("the screen is inside the glass, 24 units in at the left and 18 at the top", () => {
    const { screen: s, glass: g } = black;
    expect(s.x - g.x).toBe(24);
    expect(s.y - g.y).toBe(18);
    expect(s.x + s.w).toBeLessThan(g.x + g.w);
    expect(s.y + s.h).toBeLessThan(g.y + g.h);
  });

  test("everything is inside the viewBox", () => {
    const [, , vw, vh] = black.viewBox;
    for (const s of nornsShapes(black, black.controls)) {
      const a = s.attrs;
      if (s.tag === "rect") {
        expect(a.x + a.width).toBeLessThanOrEqual(vw);
        expect(a.y + a.height).toBeLessThanOrEqual(vh);
      } else {
        expect(a.cx + a.r).toBeLessThanOrEqual(vw);
        expect(a.cy + a.r).toBeLessThanOrEqual(vh);
      }
    }
  });
});
