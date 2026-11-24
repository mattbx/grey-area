// light.test.ts - checks light.ts against numbers worked out by hand (pnpm test)
import { describe, expect, test } from "vitest";
import { FRAME_LEN, HEADER, W, H, GLOW, parseFrame, levelLight, render, srgb, MODE, type Frame } from "./light";

interface FrameOpts {
  on?: number;
  mode?: number;
  contrast?: number;
  linear?: number;
  gray?: number[];
  pixels?: Uint8Array;
}

function frame({ on = 1, mode = MODE.NORMAL, contrast = 127, linear = 0, gray, pixels }: FrameOpts = {}): ArrayBuffer {
  const b = new Uint8Array(FRAME_LEN);
  b[0] = 0x46;
  b[1] = 1;
  b[2] = on;
  b[3] = mode;
  b[4] = contrast;
  b[5] = 31;
  b[6] = linear;
  // matron's boot table: set_gamma(1.0) gives GS1..GS15 = 0, 8 ... 112
  b.set(gray || Array.from({ length: 15 }, (_, i) => i * 8), 7);
  if (pixels) b.set(pixels, HEADER);
  return b.buffer;
}

function parsed(opts: FrameOpts = {}): Frame {
  const f = parseFrame(frame(opts));
  if (!f) throw new Error("test frame refused");
  return f;
}

const close = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b), `${a} != ${b}`).toBeLessThan(eps);
// the factor default contrast and EXPOSURE give: (127 / 255) * 2
const K = (127 / 255) * 2;

describe("parseFrame", () => {
  test("refuses a wrong size, letter or version", () => {
    expect(parseFrame(new ArrayBuffer(10))).toBeNull();
    const bad = new Uint8Array(frame());
    bad[1] = 2;
    expect(parseFrame(bad.buffer)).toBeNull();
  });
  test("reads the settings", () => {
    const f = parsed();
    expect(f.contrast).toBe(127);
    expect(f.gray.slice(0, 3)).toEqual([0, 8, 16]);
  });
});

describe("levelLight", () => {
  test("boot settings: level 15 just under full, level 8 half of it, level 0 dark", () => {
    const l = levelLight(parsed());
    close(l[0], 0);
    close(l[15], Math.min(1, (112 / 112 + GLOW) * K));
    close(l[8], (56 / 112 + GLOW) * K);
    close(l[1], GLOW * K); // GS1 = 0: only the pre-charge glow
  });
  test("?glow= overrides the glow (added to every lit level; it is all of level 1)", () => {
    const l = levelLight(parsed(), 0.1);
    close(l[1], 0.1 * K);
    close(l[8], (56 / 112 + 0.1) * K);
  });
  test("contrast scales light: 64 gives about half of 127", () => {
    const l = levelLight(parsed({ contrast: 64 }));
    close(l[8], (56 / 112 + GLOW) * (64 / 255) * 2);
  });
  test("before set_gamma the datasheet linear table applies: GS15 = 28", () => {
    const l = levelLight(parsed({ linear: 1 }));
    close(l[15], (28 / 112 + GLOW) * K);
  });
});

test("srgb: the standard's own anchors", () => {
  close(srgb(0), 0);
  close(srgb(1), 1, 1e-12);
  close(srgb(0.0031308), 0.0031308 * 12.92);
});

test("render: a level-15 pixel at (5, 2) on black, through each display mode", () => {
  const px = new Uint8Array(W * H);
  px[2 * W + 5] = 15;
  const rgba = new Uint8ClampedArray(W * H * 4);
  const at = (x: number, y: number) => rgba[(y * W + x) * 4];
  render(parsed({ pixels: px }), [1, 1, 1], rgba);
  expect(at(5, 2)).toBe(255);
  expect(at(0, 0)).toBe(0);
  render(parsed({ pixels: px, mode: MODE.INVERT }), [1, 1, 1], rgba);
  expect(at(5, 2)).toBe(0);
  expect(at(0, 0)).toBe(255);
  render(parsed({ pixels: px, mode: MODE.ALL_OFF }), [1, 1, 1], rgba);
  expect(at(5, 2)).toBe(0);
  render(parsed({ pixels: px, mode: MODE.ALL_ON }), [1, 1, 1], rgba);
  expect(at(0, 0)).toBe(255);
  render(parsed({ pixels: px, on: 0 }), [1, 1, 1], rgba);
  expect(at(5, 2)).toBe(0);
});
