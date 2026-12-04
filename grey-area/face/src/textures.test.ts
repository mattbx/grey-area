// textures.test.ts - the texture tiles stay colourless and centred on mid grey (pnpm test)
import { describe, expect, test } from "vitest";
import { TEXTURES } from "./textures";

describe("texture tiles", () => {
  for (const [name, t] of Object.entries(TEXTURES)) {
    test(`${name}: mid grey stays mid grey, at any strength`, () => {
      for (const k of [0, 0.3, 1]) {
        const svg = t.svg(k);
        const funcs = [...svg.matchAll(/<feFunc([RGB]) type="linear" slope="([^"]+)" intercept="([^"]+)"\/>/g)];
        expect(funcs.map((f) => f[1])).toEqual(["R", "G", "B"]);
        for (const [, , slope, intercept] of funcs) expect(Number(slope) * 0.5 + Number(intercept)).toBeCloseTo(0.5, 12);
      }
    });
    test(`${name}: grey (red into all three channels), opaque, and seamless when tiled`, () => {
      const svg = t.svg(1);
      expect(svg).toContain('<feColorMatrix values="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 0 0 1"/>');
      expect(svg).toContain('stitchTiles="stitch"');
    });
  }
  test("strength 0 is flat: no contrast left", () => {
    expect(TEXTURES.brushed.svg(0)).toContain('slope="0" intercept="0.5"');
  });
});
