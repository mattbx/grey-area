// gif.test.ts - checks gif.ts against numbers worked out by hand (pnpm test). The GIFs it makes
// are read back with a small GIF reader of our own (below), LZW and all, so a wrong delay,
// palette or pixel shows as a wrong number here.
import { describe, expect, test } from "vitest";
import { encodeGif, gifTiming, indexFrame, scaleInto, type IndexedFrame } from "./gif";
import { deviceLayout, screenLayout } from "./frame-size";

describe("gifTiming", () => {
  test("delays are the gaps between frames, the last runs to the end", () => {
    // frames at 0, 100 and 250 ms, stopped at 400 ms: 100, 150, 150
    expect(gifTiming([0, 100, 250], 400)).toEqual([
      { frame: 0, delay: 100 },
      { frame: 1, delay: 150 },
      { frame: 2, delay: 150 },
    ]);
  });

  test("null case: a still screen is one frame as long as the recording", () => {
    expect(gifTiming([0], 1234)).toEqual([{ frame: 0, delay: 1230 }]);
  });

  test("a frame under 20 ms after the last replaces it, at the earlier time", () => {
    // 5 ms rounds to 1/100 s, 1 after the first: frame 1 shows from 0. 30 ms is 3 after it
    expect(gifTiming([0, 5, 30], 100)).toEqual([
      { frame: 1, delay: 30 },
      { frame: 2, delay: 70 },
    ]);
  });

  test("60 frames a second for 1 s: no delay under 20 ms, and 1 s in all", () => {
    const times = Array.from({ length: 60 }, (_, i) => (i * 1000) / 60);
    const steps = gifTiming(times, 1000);
    expect(Math.min(...steps.map((s) => s.delay))).toBe(20);
    expect(steps.reduce((a, s) => a + s.delay, 0)).toBe(1000);
    // the times round to 0, 2, 3, 5, 7, 8, 10... hundredths: 3 is 1 after 2 and 8 is 1 after 7,
    // so one frame in three merges into the one before, and 40 of the 60 stay
    expect(steps.length).toBe(40);
  });

  test("stopped on a frame: it still shows for 20 ms", () => {
    expect(gifTiming([0, 500], 500)).toEqual([
      { frame: 0, delay: 500 },
      { frame: 1, delay: 20 },
    ]);
  });
});

describe("indexFrame", () => {
  test("each new colour gets the next index, alpha ignored", () => {
    const rgba = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 0, 17, 34, 51, 255]);
    const f = indexFrame(rgba);
    expect([...f.idx]).toEqual([0, 1, 0, 2]);
    expect(f.pal).toEqual([0x000000, 0xffffff, 0x112233]);
  });
});

describe("layouts", () => {
  test("screen: 4x with the glass margin, the black skin's numbers", () => {
    // black skin: glass 125..812 x 586..941 round the screen 149..789 x 604..924, 5 units a
    // pixel, so the margin is (24 + 23) / 2 / 5 = 4.7 by (18 + 17) / 2 / 5 = 3.5 screen pixels
    expect(screenLayout({ x: 4.7, y: 3.5 })).toEqual({ w: 550, h: 284, ox: 19, oy: 14 });
  });

  test("device: the black skin's norns at 4 pixels a screen pixel", () => {
    // 128 pixels over 640 units: 0.8 a unit. 1575 x 1030 -> 1260 x 824, screen at 149, 604
    const l = deviceLayout({ viewBox: [0, 0, 1575, 1030], screen: { x: 149, y: 604, w: 640, h: 320 } });
    expect(l).toEqual({ w: 1260, h: 824, ox: 119, oy: 483 });
  });
});

describe("scaleInto", () => {
  test("square pixels at the given place, nothing else touched", () => {
    // a 2 x 1 frame at 4x into a 10 x 6 picture of 9s, at 1, 1
    const out = new Uint8Array(60).fill(9);
    scaleInto(out, 10, 1, 1, new Uint8Array([1, 2]), 2, 1, 4);
    const rows = Array.from({ length: 6 }, (_, y) => [...out.subarray(y * 10, y * 10 + 10)]);
    const glass = Array(10).fill(9);
    const lit = [9, 1, 1, 1, 1, 2, 2, 2, 2, 9];
    expect(rows).toEqual([glass, lit, lit, lit, lit, glass]);
  });

  test("a map turns a frame's own indices into the shared palette's", () => {
    const out = new Uint8Array(4);
    scaleInto(out, 4, 0, 0, new Uint8Array([0, 1]), 2, 1, 2, [5, 7]);
    expect([...out.subarray(0, 4)]).toEqual([5, 5, 7, 7]);
  });
});

// ---- a small GIF reader, enough to check what encodeGif writes ----

interface ReadFrame {
  delay: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** each pixel's colour, 0xRRGGBB */
  rgb: number[];
  local: boolean;
}

function readGif(b: Uint8Array) {
  const u16 = (i: number) => b[i] | (b[i + 1] << 8);
  const table = (at: number, packed: number) => {
    const n = 1 << ((packed & 7) + 1);
    return Array.from({ length: n }, (_, i) => (b[at + i * 3] << 16) | (b[at + i * 3 + 1] << 8) | b[at + i * 3 + 2]);
  };
  const head = String.fromCharCode(...b.subarray(0, 6));
  const width = u16(6);
  const height = u16(8);
  let p = 13;
  const global = b[10] & 0x80 ? table(13, b[10]) : [];
  if (b[10] & 0x80) p += global.length * 3;
  const frames: ReadFrame[] = [];
  let loops = false;
  let delay = 0;
  while (b[p] !== 0x3b) {
    if (b[p] === 0x21) {
      const label = b[p + 1];
      if (label === 0xf9) delay = u16(p + 4) * 10;
      if (label === 0xff) loops = String.fromCharCode(...b.subarray(p + 3, p + 14)) === "NETSCAPE2.0";
      p += 2;
      while (b[p] !== 0) p += b[p] + 1;
      p++;
    } else if (b[p] === 0x2c) {
      const x = u16(p + 1);
      const y = u16(p + 3);
      const w = u16(p + 5);
      const h = u16(p + 7);
      const packed = b[p + 9];
      p += 10;
      let pal = global;
      if (packed & 0x80) {
        pal = table(p, packed);
        p += pal.length * 3;
      }
      const minCode = b[p++];
      const data: number[] = [];
      while (b[p] !== 0) {
        data.push(...b.subarray(p + 1, p + 1 + b[p]));
        p += b[p] + 1;
      }
      p++;
      const idx = lzwDecode(data, minCode, w * h);
      frames.push({ delay, x, y, w, h, rgb: idx.map((i) => pal[i]), local: Boolean(packed & 0x80) });
    } else throw new Error(`unexpected byte ${b[p]} at ${p}`);
  }
  // what the GIF shows after each frame: each frame drawn over the one before at its place
  const shown: number[][] = [];
  let canvas = new Array<number>(width * height).fill(-1);
  for (const fr of frames) {
    canvas = canvas.slice();
    for (let j = 0; j < fr.h; j++)
      for (let i = 0; i < fr.w; i++) canvas[(fr.y + j) * width + fr.x + i] = fr.rgb[j * fr.w + i];
    shown.push(canvas);
  }
  return { head, width, height, loops, frames, shown };
}

function lzwDecode(data: number[], minCode: number, n: number): number[] {
  const clear = 1 << minCode;
  const eoi = clear + 1;
  let size = minCode + 1;
  let dict: number[][] = [];
  const reset = () => {
    dict = Array.from({ length: clear + 2 }, (_, i) => [i]);
    size = minCode + 1;
  };
  reset();
  const out: number[] = [];
  let bit = 0;
  let prev: number[] | null = null;
  const read = () => {
    let v = 0;
    for (let i = 0; i < size; i++, bit++) v |= ((data[bit >> 3] >> (bit & 7)) & 1) << i;
    return v;
  };
  while (out.length < n) {
    const code = read();
    if (code === clear) {
      reset();
      prev = null;
      continue;
    }
    if (code === eoi) break;
    let entry: number[];
    if (code < dict.length) entry = dict[code];
    else if (prev) entry = [...prev, prev[0]];
    else throw new Error("bad LZW code");
    out.push(...entry);
    if (prev) dict.push([...prev, entry[0]]);
    if (dict.length === 1 << size && size < 12) size++;
    prev = entry;
  }
  return out;
}

/** a w x h frame of one colour, with pixel 0 another */
function frameOf(w: number, h: number, bg: number, dot: number): IndexedFrame {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const c = i === 0 ? dot : bg;
    rgba.set([c >> 16, (c >> 8) & 255, c & 255, 255], i * 4);
  }
  return indexFrame(rgba);
}

/** RGBA of one colour, n pixels */
const fill = (n: number, c: number) => {
  const rgba = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) rgba.set([c >> 16, (c >> 8) & 255, c & 255, 255], i * 4);
  return rgba;
};

describe("encodeGif", () => {
  test("reads back: size, loop, delays, glass and pixels, one shared palette", async () => {
    // a 4 x 2 screen at 4x, 2 px of glass: 20 x 12, screen at 2, 2
    const l = { w: 20, h: 12, ox: 2, oy: 2 };
    const frames = [frameOf(4, 2, 0x000000, 0xffffff), frameOf(4, 2, 0x000000, 0x808080)];
    const steps = [{ frame: 0, delay: 100 }, { frame: 1, delay: 250 }];
    const g = readGif(await encodeGif(frames, steps, 4, 2, 4, l, fill(240, 0x0a0b0c)));
    expect(g.head).toBe("GIF89a");
    expect([g.width, g.height]).toEqual([20, 12]);
    expect(g.loops).toBe(true);
    expect(g.frames.map((fr) => fr.delay)).toEqual([100, 250]);
    expect(g.frames.map((fr) => fr.local)).toEqual([false, false]);
    // the first frame is the whole picture, the next only the screen, at its place
    expect(g.frames.map((fr) => [fr.x, fr.y, fr.w, fr.h])).toEqual([
      [0, 0, 20, 12],
      [2, 2, 16, 8],
    ]);
    const at = (n: number, x: number, y: number) => g.shown[n][y * 20 + x];
    // the glass at the corner, screen pixel 0 at (2..5, 2..5), screen pixel 1 from x 6
    expect(at(0, 0, 0)).toBe(0x0a0b0c);
    expect(at(0, 2, 2)).toBe(0xffffff);
    expect(at(0, 5, 5)).toBe(0xffffff);
    expect(at(0, 6, 2)).toBe(0x000000);
    expect(at(1, 3, 4)).toBe(0x808080);
    expect(at(1, 19, 11)).toBe(0x0a0b0c);
  });

  test("a background of many colours is fitted into what the screen leaves", async () => {
    // 300 greys and blues round a 2 x 1 screen (scale 1) at 0, 0: 300 x 1
    const bg = new Uint8ClampedArray(300 * 4);
    for (let i = 0; i < 300; i++) bg.set([i & 255, i & 255, i >> 8 ? 255 : 0, 255], i * 4);
    const frames = [frameOf(2, 1, 0x000000, 0xffffff)];
    const g = readGif(await encodeGif(frames, [{ frame: 0, delay: 50 }], 2, 1, 1, { w: 300, h: 1, ox: 0, oy: 0 }, bg));
    // the screen's two colours stay exact; the rest come out near their own colour
    expect(g.shown[0].slice(0, 2)).toEqual([0xffffff, 0x000000]);
    const near = g.shown[0].slice(2).every((c, j) => {
      const i = j + 2;
      return Math.abs(((c >> 16) & 255) - (i & 255)) <= 16 && Math.abs((c & 255) - (i >> 8 ? 255 : 0)) <= 16;
    });
    expect(near).toBe(true);
  });

  test("over 128 colours on the screen: each frame after the first gets its own palette", async () => {
    // 20 frames of 16 colours each, none shared: 320 colours
    const frames = Array.from({ length: 20 }, (_, i) => {
      const rgba = new Uint8ClampedArray(16 * 4);
      for (let p = 0; p < 16; p++) rgba.set([i, p, 200, 255], p * 4);
      return indexFrame(rgba);
    });
    const steps = frames.map((_, i) => ({ frame: i, delay: 20 }));
    const g = readGif(await encodeGif(frames, steps, 16, 1, 4, screenLayout({ x: 0, y: 0 }, 16, 1), fill(256, 0)));
    expect(g.frames.length).toBe(20);
    expect(g.frames.slice(1).every((fr) => fr.local)).toBe(true);
    // frame 13, screen pixel 7 (x 28..31): r 13, g 7, b 200
    expect(g.shown[13][29]).toBe((13 << 16) | (7 << 8) | 200);
  });
});
