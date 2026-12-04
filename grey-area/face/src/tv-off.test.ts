// The switch-off's frames against numbers worked out from tv-off.ts's timings by hand.
import { describe, expect, it } from "vitest";
import { W, H, MODE, type Frame } from "./light";
import {
  FADE_MS,
  SHRINK_END,
  SQUASH_END,
  STATIC_END,
  TV_OFF_MS,
  fadeFrame,
  seeded,
  shownLevels,
  tvOffFrame,
} from "./tv-off";

/** a busy picture: every level 0-15 in turn along each row */
const picture = Uint8Array.from({ length: W * H }, (_, i) => i % 16);

function at(t: number, seed = 1): Uint8Array {
  const out = new Uint8Array(W * H);
  tvOffFrame(t, picture, seeded(seed), out);
  return out;
}

/** [x, y] of every lit pixel */
function lit(levels: Uint8Array): [number, number][] {
  const out: [number, number][] = [];
  levels.forEach((v, i) => v > 0 && out.push([i % W, Math.floor(i / W)]));
  return out;
}

describe("tvOffFrame", () => {
  it("starts on the last picture exactly (no snow at t = 0)", () => {
    expect(at(0)).toEqual(picture);
  });

  it("is all snow by the end of the static: about 0 of 8192 pixels still the picture's", () => {
    // at t = 159 each pixel stays the picture's with chance 1/160 (and snow can match it by luck)
    const f = at(STATIC_END - 1);
    let same = 0;
    f.forEach((v, i) => (same += v === picture[i] ? 1 : 0));
    // the picture holds each level equally, so snow lands on the right one 1 time in 16: about
    // 512, plus the 51 left alone; never near 8192
    expect(same).toBeLessThan(1500);
  });

  it("squashes to the middle: halfway through, only rows within about 24 of the middle", () => {
    // q = 0.5: half height = 32 * (1 - 0.25) = 24, so rows 8-55 may be lit, 0-7 and 56-63 not
    const t = STATIC_END + (SQUASH_END - STATIC_END) / 2;
    const rows = new Set(lit(at(t)).map(([, y]) => y));
    expect(Math.min(...rows)).toBe(8);
    expect(Math.max(...rows)).toBe(55);
  });

  it("brightens as it squashes: halfway, no pixel in the band below 8 (snow + 7.5)", () => {
    const t = STATIC_END + (SQUASH_END - STATIC_END) / 2;
    const f = at(t);
    const band = Array.from(f.subarray(8 * W, 56 * W));
    expect(Math.min(...band)).toBe(8);
  });

  it("is a full-width line on rows 31 and 32 at the start of the shrink", () => {
    const f = at(SQUASH_END);
    const px = lit(f);
    expect(px.length).toBe(2 * W);
    expect(new Set(px.map(([, y]) => y))).toEqual(new Set([31, 32]));
    expect(px.every(([x, y]) => f[y * W + x] === 15)).toBe(true);
  });

  it("shrinks the line to the middle: halfway, about 96 columns lit", () => {
    // r = 0.5: half width = 64 * (1 - 0.25) = 48, columns 16-111 = 96 on each of 2 rows
    const t = SQUASH_END + (SHRINK_END - SQUASH_END) / 2;
    const cols = lit(at(t)).map(([x]) => x);
    expect(Math.min(...cols)).toBe(16);
    expect(Math.max(...cols)).toBe(111);
    expect(cols.length).toBe(2 * 96);
  });

  it("ends the shrink on a 2 x 2 dot at full, with a faint ring round it", () => {
    const f = at(SHRINK_END);
    const px = lit(f);
    // 4 x 4 block: 4 dot pixels at 15, 12 ring pixels at 4
    expect(px.length).toBe(16);
    expect(px.every(([x, y]) => x >= 62 && x <= 65 && y >= 30 && y <= 33)).toBe(true);
    expect([f[31 * W + 63], f[31 * W + 64], f[32 * W + 63], f[32 * W + 64]]).toEqual([15, 15, 15, 15]);
    expect(f[30 * W + 62]).toBe(4);
  });

  it("fades the dot: halfway it is 8 (15 x 0.5 rounded), ring gone", () => {
    const f = at(SHRINK_END + (TV_OFF_MS - SHRINK_END) / 2);
    expect(f[31 * W + 63]).toBe(8);
    expect(lit(f).length).toBe(4);
  });

  it("never brightens while the dot fades", () => {
    let prev = 16;
    for (let t = SHRINK_END; t <= TV_OFF_MS; t += 10) {
      const v = at(t)[31 * W + 63];
      expect(v).toBeLessThanOrEqual(prev);
      prev = v;
    }
    expect(prev).toBe(0);
  });

  it("is dark from TV_OFF_MS on", () => {
    expect(lit(at(TV_OFF_MS)).length).toBe(0);
    expect(lit(at(TV_OFF_MS + 5000)).length).toBe(0);
  });

  it("gives the same snow for the same seed, and different snow for another", () => {
    const t = STATIC_END / 2;
    expect(at(t, 7)).toEqual(at(t, 7));
    expect(at(t, 7)).not.toEqual(at(t, 8));
  });
});

describe("fadeFrame (reduced motion)", () => {
  const fade = (t: number) => {
    const out = new Uint8Array(W * H);
    fadeFrame(t, picture, out);
    return out;
  };

  it("starts on the last picture and ends dark", () => {
    expect(fade(0)).toEqual(picture);
    expect(lit(fade(FADE_MS)).length).toBe(0);
  });

  it("halfway, 15 is 8 and 1 is 1 (x 0.5, rounded half up)", () => {
    const f = fade(FADE_MS / 2);
    expect(f[15]).toBe(8);
    expect(f[1]).toBe(1);
    expect(f[2]).toBe(1);
  });
});

describe("shownLevels", () => {
  const frame = (mode: number, on = true): Frame => ({
    version: 1, on, mode, contrast: 127, precharge: 0, linear: false,
    gray: Array(15).fill(0), pixels: picture,
  });

  it("follows the panel's mode, as render does", () => {
    expect(shownLevels(frame(MODE.NORMAL))).toEqual(picture);
    expect(shownLevels(frame(MODE.INVERT))[0]).toBe(15);
    expect(shownLevels(frame(MODE.ALL_ON))[0]).toBe(15);
    expect(lit(shownLevels(frame(MODE.ALL_OFF))).length).toBe(0);
    expect(lit(shownLevels(frame(MODE.NORMAL, false))).length).toBe(0);
  });
});
