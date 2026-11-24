// node grey-area/face/test-light.mjs - checks light.js against numbers worked out by hand
import assert from "node:assert/strict";
import { FRAME_LEN, HEADER, W, H, GLOW, parseFrame, levelLight, render, srgb, MODE } from "./light.js";

function frame({ on = 1, mode = MODE.NORMAL, contrast = 127, linear = 0, gray, pixels } = {}) {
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
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

// parse: wrong size, letter or version is refused
assert.equal(parseFrame(new ArrayBuffer(10)), null);
{
  const bad = new Uint8Array(frame());
  bad[1] = 2;
  assert.equal(parseFrame(bad.buffer), null);
}
const f = parseFrame(frame());
assert.equal(f.contrast, 127);
assert.deepEqual(f.gray.slice(0, 3), [0, 8, 16]);

// boot settings (gamma 1, contrast 127): level 15 is just under full light,
// level 8 (GS 56) is half of it, level 0 is dark
{
  const l = levelLight(f);
  const k = (127 / 255) * 2;
  close(l[0], 0);
  close(l[15], Math.min(1, (112 / 112 + GLOW) * k));
  close(l[8], (56 / 112 + GLOW) * k);
  close(l[1], GLOW * k); // GS1 = 0: only the pre-charge glow
}
// ?glow= overrides the glow (added to every lit level; it is all of level 1)
{
  const k = (127 / 255) * 2;
  const l = levelLight(f, 0.1);
  close(l[1], 0.1 * k);
  close(l[8], (56 / 112 + 0.1) * k);
}
// contrast scales light: 64 gives about half of 127
{
  const l = levelLight(parseFrame(frame({ contrast: 64 })));
  close(l[8], (56 / 112 + GLOW) * (64 / 255) * 2);
}
// before set_gamma the datasheet linear table applies: GS15 = 28
{
  const l = levelLight(parseFrame(frame({ linear: 1 })));
  close(l[15], (28 / 112 + GLOW) * (127 / 255) * 2);
}
// sRGB: the standard's own anchors
close(srgb(0), 0);
close(srgb(1), 1, 1e-12);
close(srgb(0.0031308), 0.0031308 * 12.92);

// render: a level-15 pixel at (5, 2) on black, through each display mode
{
  const px = new Uint8Array(W * H);
  px[2 * W + 5] = 15;
  const rgba = new Uint8ClampedArray(W * H * 4);
  const at = (x, y) => rgba[(y * W + x) * 4];
  render(parseFrame(frame({ pixels: px })), [1, 1, 1], rgba);
  assert.equal(at(5, 2), 255);
  assert.equal(at(0, 0), 0);
  render(parseFrame(frame({ pixels: px, mode: MODE.INVERT })), [1, 1, 1], rgba);
  assert.equal(at(5, 2), 0);
  assert.equal(at(0, 0), 255);
  render(parseFrame(frame({ pixels: px, mode: MODE.ALL_OFF })), [1, 1, 1], rgba);
  assert.equal(at(5, 2), 0);
  render(parseFrame(frame({ pixels: px, mode: MODE.ALL_ON })), [1, 1, 1], rgba);
  assert.equal(at(0, 0), 255);
  render(parseFrame(frame({ pixels: px, on: 0 })), [1, 1, 1], rgba);
  assert.equal(at(5, 2), 0);
}
console.log("light.js: all checks pass");
