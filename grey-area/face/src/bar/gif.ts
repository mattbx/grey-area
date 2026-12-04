// gif.ts - turns the screen's frames into an animated GIF (record.ts captures them). Plain
// functions, so the timing and the scaling can be tested against numbers worked out by hand.
//
// A GIF holds pictures of up to 256 colours, each shown for a delay in hundredths of a second.
// The norns screen has 16 levels, so a frame never needs more than 16 colours: the screen's
// colours are exact, nothing is dithered. gifenc (MIT) does the LZW compression, and fits the
// norns' art round it into the colours left.

import { applyPalette, GIFEncoder, quantize } from "gifenc";

/** Browsers show a GIF frame delay under 2/100 s as 10/100 s, so a faster frame would play
 * five times too slow. Frames closer than this are merged: at most 50 frames a second. */
export const MIN_DELAY_CS = 2;

/** one frame of the GIF: which captured frame it shows, and for how long, in ms */
export interface GifStep {
  frame: number;
  delay: number;
}

/** When each captured frame shows. `times` are the frames' times in ms from the start, rising,
 * the first at 0; `end` is when the recording stopped. Each time is rounded to the nearest
 * 1/100 s on the recording's own clock, so rounding errors never add up: the GIF lasts as long
 * as the recording, give or take 5 ms. A frame that comes less than MIN_DELAY_CS after the one
 * before replaces it (the later picture wins, at the earlier time). */
export function gifTiming(times: number[], end: number): GifStep[] {
  const kept: { frame: number; cs: number }[] = [];
  times.forEach((t, i) => {
    const cs = Math.round(t / 10);
    const last = kept[kept.length - 1];
    if (last && cs - last.cs < MIN_DELAY_CS) last.frame = i;
    else kept.push({ frame: i, cs });
  });
  const endCs = Math.round(end / 10);
  return kept.map((k, i) => {
    const next = i + 1 < kept.length ? kept[i + 1].cs : endCs;
    return { frame: k.frame, delay: Math.max(MIN_DELAY_CS, next - k.cs) * 10 };
  });
}

/** a captured frame: each pixel's index into its own palette (colours as 0xRRGGBB) */
export interface IndexedFrame {
  idx: Uint8Array;
  pal: number[];
}

/** the screen's RGBA as palette indices; alpha is ignored (the screen is opaque) */
export function indexFrame(rgba: Uint8ClampedArray): IndexedFrame {
  const n = rgba.length / 4;
  const idx = new Uint8Array(n);
  const pal: number[] = [];
  const seen = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const c = (rgba[i * 4] << 16) | (rgba[i * 4 + 1] << 8) | rgba[i * 4 + 2];
    let j = seen.get(c);
    if (j === undefined) {
      // 16 levels can't reach 256 colours; if something ever did, the extras take the last one
      j = Math.min(pal.length, 255);
      if (pal.length < 256) pal.push(c);
      seen.set(c, j);
    }
    idx[i] = j;
  }
  return { idx, pal };
}

/** writes a frame scaled up `s` times with square pixels into `out` (`outW` wide) at (ox, oy),
 * each index through `map` when given */
export function scaleInto(
  out: Uint8Array,
  outW: number,
  ox: number,
  oy: number,
  src: Uint8Array,
  w: number,
  h: number,
  s: number,
  map?: ArrayLike<number>,
) {
  for (let y = 0; y < h; y++) {
    // one scaled-up row, then copied down for the other rows of the same screen pixel
    const row = (oy + y * s) * outW + ox;
    for (let x = 0; x < w; x++) {
      const v = map ? map[src[y * w + x]] : src[y * w + x];
      out.fill(v, row + x * s, row + (x + 1) * s);
    }
    for (let r = 1; r < s; r++) out.copyWithin(row + r * outW, row, row + w * s);
  }
}

const rgb = (c: number): [number, number, number] => [(c >> 16) & 255, (c >> 8) & 255, c & 255];

/** the picture round the screen as palette indices: its exact colours when there are few
 * (the glass alone, or a flat theme), else the `room` colours that fit it best (gifenc's
 * quantizer, for the norns' art with its smoothed edges) */
function indexBackground(rgba: Uint8ClampedArray, room: number): { idx: Uint8Array; pal: number[] } {
  const exact = indexFrame(rgba);
  if (exact.pal.length <= room) return exact;
  const pal = quantize(rgba, room);
  return { idx: applyPalette(rgba, pal), pal: pal.map(([r, g, b]) => (r << 16) | (g << 8) | b) };
}

/** The GIF's bytes. The first frame is the whole picture: `background` (RGBA, the layout's size)
 * with the first screen frame in it; each frame after that is only the screen, drawn over it at
 * its place, so the margin or the norns round it is stored once. One palette for the whole GIF
 * when the screen's colours fit (always, unless the contrast moves through many settings while
 * recording), else one per frame. The screen is `w` x `h`, each pixel `s` x `s`. Loops forever. Yields to the page every few frames, so the
 * bar can show it is saving. */
export async function encodeGif(
  frames: IndexedFrame[],
  steps: GifStep[],
  w: number,
  h: number,
  s: number,
  l: { w: number; h: number; ox: number; oy: number },
  background: Uint8ClampedArray,
): Promise<Uint8Array<ArrayBuffer>> {
  const sw = w * s;
  const sh = h * s;
  const used = steps.map((st) => frames[st.frame]);
  const screenCols = new Set<number>();
  for (const fr of used) for (const c of fr.pal) screenCols.add(c);
  const shared = screenCols.size <= 128;
  const first = shared ? [...screenCols] : used[0].pal;
  const bg = indexBackground(background, 256 - first.length);
  const global = [...bg.pal];
  for (const c of first) if (!global.includes(c)) global.push(c);
  const where = new Map(global.map((c, i) => [c, i]));
  const depth = (n: number) => Math.max(2, Math.ceil(Math.log2(n)));

  const gif = GIFEncoder();
  for (let i = 0; i < steps.length; i++) {
    const fr = used[i];
    const start = gif.bytesView().length;
    let pixels: Uint8Array;
    let palette: number[] | undefined;
    if (i === 0) {
      pixels = bg.idx.slice();
      scaleInto(pixels, l.w, l.ox, l.oy, fr.idx, w, h, s, fr.pal.map((c) => where.get(c) as number));
      palette = global;
    } else {
      pixels = new Uint8Array(sw * sh);
      if (shared) scaleInto(pixels, sw, 0, 0, fr.idx, w, h, s, fr.pal.map((c) => where.get(c) as number));
      else {
        scaleInto(pixels, sw, 0, 0, fr.idx, w, h, s);
        palette = fr.pal; // the frame's own colours
      }
    }
    // gifenc takes the palette as [r, g, b] and pads the table to a power of two itself. The
    // compression starts from as few bits as the palette needs, smaller than always 8
    gif.writeFrame(pixels, i === 0 ? l.w : sw, i === 0 ? l.h : sh, {
      palette: palette?.map(rgb),
      colorDepth: depth((palette ?? global).length),
      delay: steps[i].delay,
      repeat: 0,
    });
    if (i > 0) {
      // gifenc always writes a frame at 0, 0: move it to the screen's place. Its graphic
      // control block is 8 bytes, then the image descriptor: 0x2c, x, y (little-endian)
      const b = gif.bytesView();
      if (b[start + 8] !== 0x2c) throw new Error("gif: image descriptor not where expected");
      b.set([l.ox & 255, l.ox >> 8, l.oy & 255, l.oy >> 8], start + 9);
    }
    if (i % 20 === 19) await new Promise((r) => setTimeout(r));
  }
  gif.finish();
  return gif.bytes() as Uint8Array<ArrayBuffer>;
}
