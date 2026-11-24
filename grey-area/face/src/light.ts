// light.ts - turns matron's panel frames into pixels on a web canvas.
//
// A frame is exactly what the ssd1322 driver sent the OLED (see
// matron/src/platform/face_link.c for the layout): 4-bit levels per pixel, plus
// the panel settings that decide how bright each level glows. This file is the
// only place that turns levels into light, so a better model (from photos of
// the real screen) changes nothing else.
//
// The model, and what is measured versus guessed:
// - Each level L (1-15) drives the pixel for GS_L clocks, from the gray table
//   (set_gamma writes it; before that the panel uses the datasheet's default
//   linear table). OLED light is close to linear in drive, so light ~ GS_L.
//   From the SSD1322 datasheet.
// - Contrast scales the drive current, so light ~ contrast too. Datasheet.
// - EXPOSURE maps that to the Mac's screen: at the default contrast (127) a
//   full level lands just under white. A choice, not a measurement.
// - GLOW: GS1 is 0, but the panel still pre-charges any lit pixel, so level 1
//   shows on the device. The amount is a guess until we photograph the real
//   screen (grey-area/phase0/scenarios/photo.json). It was 0.004, which left
//   level 1 all but black; awake's level-1 lines show clearly on the reference norns,
//   so it is now 0.03 (level 1 about a third of level 2's light). ?glow=N on the
//   face page overrides it, to match the device by eye side by side.
// - NOT MODELLED YET: pre-charge (screen.brightness, SYSTEM > DISPLAY
//   brightness). The frame carries it (f.precharge), but how much it dims the
//   panel needs the photos too, so for now a brightness change shows nothing
//   here while the device dims.

export const W = 128;
export const H = 64;
export const HEADER = 22;
export const FRAME_LEN = HEADER + W * H;

/** SSD1322 datasheet, command 0xB9: GS1 = 0, GS2 = 2 ... GS15 = 28 */
export const DEFAULT_LINEAR_TABLE = Array.from({ length: 15 }, (_, i) => i * 2);
/** matron's set_gamma tops out here (SSD1322_GRAYSCALE_MAX_VALUE) */
export const GS_FULL = 112;
export const EXPOSURE = 2.0;
export const GLOW = 0.03;

export const MODE = { ALL_OFF: 0, ALL_ON: 1, NORMAL: 2, INVERT: 3 };

export interface Frame {
  version: number;
  on: boolean;
  mode: number;
  contrast: number;
  precharge: number;
  linear: boolean;
  /** GS1..GS15 */
  gray: number[];
  /** 128 x 64 levels, row by row */
  pixels: Uint8Array;
}

/** null if it isn't a frame this page understands */
export function parseFrame(buf: ArrayBuffer): Frame | null {
  const b = new Uint8Array(buf);
  if (b.length !== FRAME_LEN || b[0] !== 0x46 /* 'F' */ || b[1] !== 1) {
    return null;
  }
  return {
    version: b[1],
    on: b[2] === 1,
    mode: b[3],
    contrast: b[4],
    precharge: b[5],
    linear: b[6] === 1,
    gray: Array.from(b.subarray(7, 22)),
    pixels: b.subarray(HEADER),
  };
}

/** Linear light (0-1) for each of the 16 levels under this frame's settings. */
export function levelLight(f: Frame, glow: number = GLOW): number[] {
  const table = f.linear ? DEFAULT_LINEAR_TABLE : f.gray;
  const current = f.contrast / 255;
  const out = [0];
  for (let level = 1; level <= 15; level++) {
    const drive = table[level - 1] / GS_FULL + glow;
    out.push(Math.min(1, drive * current * EXPOSURE));
  }
  return out;
}

/** linear 0-1 to sRGB 0-1 */
export function srgb(v: number): number {
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

/** "#rrggbb" to linear r, g, b */
export function hexToLinear(hex: string): number[] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
}

/**
 * Fills `rgba` (128 x 64 x 4) with what the panel shows.
 * @param tint linear r, g, b of a fully lit pixel
 * @param glow level 1's pre-charge glow (GLOW unless ?glow= says otherwise)
 */
export function render(f: Frame, tint: number[], rgba: Uint8ClampedArray, glow: number = GLOW): void {
  const light = levelLight(f, glow);
  const lut: number[][] = light.map((v) => tint.map((t) => Math.round(srgb(v * t) * 255)));
  for (let i = 0; i < W * H; i++) {
    let level = f.pixels[i];
    if (!f.on || f.mode === MODE.ALL_OFF) level = 0;
    else if (f.mode === MODE.ALL_ON) level = 15;
    else if (f.mode === MODE.INVERT) level = 15 - level;
    const c = lut[level];
    rgba[i * 4] = c[0];
    rgba[i * 4 + 1] = c[1];
    rgba[i * 4 + 2] = c[2];
    rgba[i * 4 + 3] = 255;
  }
}
