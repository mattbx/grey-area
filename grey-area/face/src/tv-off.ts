// tv-off.ts - the screen switching off like an old TV when Grey Area stops.
//
// Played only on the page, over the last frame matron sent, once the run script says it is
// stopping (run-ending.ts), so it never holds up the real shutdown. Every frame is 128 x 64
// norns levels (0-15), drawn through light.ts like matron's own frames, so it keeps the
// screen's 16 greys.
//
//   0-160 ms    static: snow takes over the picture
//   160-420 ms  the snow squashes into a bright line across the middle (rows 31 and 32)
//   420-560 ms  the line shrinks to a 2 x 2 dot in the middle
//   560-800 ms  the dot fades out, then the screen is dark
//
// Under reduced motion the last frame only fades to dark (FADE_MS), with no static or sound.

import { W, H, MODE, type Frame } from "./light";

export const STATIC_END = 160;
export const SQUASH_END = 420;
export const SHRINK_END = 560;
export const TV_OFF_MS = 800;
export const FADE_MS = 300;

/** the line's rows and the dot's columns: the middle two of each */
export const MID_ROWS = [H / 2 - 1, H / 2];
export const MID_COLS = [W / 2 - 1, W / 2];

/** a small seeded random source (mulberry32), so a test gets the same snow every run */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** the levels the panel showed for a frame: its display mode applied (as light.ts render) */
export function shownLevels(f: Frame): Uint8Array {
  const out = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const level = f.pixels[i];
    if (!f.on || f.mode === MODE.ALL_OFF) out[i] = 0;
    else if (f.mode === MODE.ALL_ON) out[i] = 15;
    else if (f.mode === MODE.INVERT) out[i] = 15 - level;
    else out[i] = level;
  }
  return out;
}

/** one speck of snow: mostly dark, a few bright */
function snow(rand: () => number): number {
  const r = rand();
  return Math.min(15, Math.floor(r * r * 16));
}

const clamp = (v: number) => Math.max(0, Math.min(15, Math.round(v)));

/**
 * Fills `out` with the screen `t` ms into the switch-off, from `last`, the levels that were
 * showing. At t = 0 it is `last` exactly; from TV_OFF_MS on it is all 0.
 */
export function tvOffFrame(t: number, last: Uint8Array, rand: () => number, out: Uint8Array): void {
  out.fill(0);
  if (t >= TV_OFF_MS) return;

  if (t < STATIC_END) {
    // each pixel turns to snow with a chance rising from 0 to 1
    const p = Math.max(0, t) / STATIC_END;
    for (let i = 0; i < W * H; i++) out[i] = rand() < p ? snow(rand) : last[i];
    return;
  }

  if (t < SQUASH_END) {
    // the picture's height falls to the two middle rows, faster at the end (ease in), and it
    // gets brighter as it narrows, as a CRT's beam does
    const q = (t - STATIC_END) / (SQUASH_END - STATIC_END);
    const half = Math.max(1, (H / 2) * (1 - q * q));
    const lift = 15 * q;
    for (let y = 0; y < H; y++) {
      const d = Math.abs(y + 0.5 - H / 2); // 0.5 for the middle two rows
      if (d > half) continue;
      for (let x = 0; x < W; x++) out[y * W + x] = clamp(snow(rand) + lift);
    }
    return;
  }

  if (t < SHRINK_END) {
    // the line, full on, shrinks from both ends to the middle two columns (ease in)
    const r = (t - SQUASH_END) / (SHRINK_END - SQUASH_END);
    const half = Math.max(1, (W / 2) * (1 - r * r));
    for (const y of MID_ROWS) {
      for (let x = 0; x < W; x++) {
        if (Math.abs(x + 0.5 - W / 2) <= half) out[y * W + x] = 15;
      }
    }
    return;
  }

  // the dot fades out, with a faint ring round it for its first half
  const u = (t - SHRINK_END) / (TV_OFF_MS - SHRINK_END);
  const level = clamp(15 * (1 - u));
  const halo = clamp(4 * (1 - 2 * u));
  for (let y = MID_ROWS[0] - 1; y <= MID_ROWS[1] + 1; y++) {
    for (let x = MID_COLS[0] - 1; x <= MID_COLS[1] + 1; x++) {
      const inDot = MID_ROWS.includes(y) && MID_COLS.includes(x);
      out[y * W + x] = inDot ? level : halo;
    }
  }
}

/** reduced motion: `last` fades straight to dark over FADE_MS */
export function fadeFrame(t: number, last: Uint8Array, out: Uint8Array): void {
  const k = Math.max(0, 1 - Math.max(0, t) / FADE_MS);
  for (let i = 0; i < W * H; i++) out[i] = clamp(last[i] * k);
}

/**
 * A short, quiet burst of static from the browser (not norns' sound), played with the full
 * effect only. Browsers let a page make sound only once it has been clicked or typed in, so
 * on a page nobody has touched it stays silent.
 */
export function staticHiss(): void {
  const nav = navigator as Navigator & { userActivation?: { hasBeenActive: boolean } };
  if (nav.userActivation && !nav.userActivation.hasBeenActive) return;
  try {
    const ac = new AudioContext();
    const len = Math.round(ac.sampleRate * 0.4);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = buf;
    // a band of hiss, no rumble and no fizz
    const band = ac.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 3500;
    band.Q.value = 0.7;
    const gain = ac.createGain();
    const now = ac.currentTime;
    // quiet: about -30 dB, in at once, out over the static and the squash
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.03, now + 0.01);
    gain.gain.setValueAtTime(0.03, now + STATIC_END / 1000);
    gain.gain.linearRampToValueAtTime(0, now + SQUASH_END / 1000);
    src.connect(band).connect(gain).connect(ac.destination);
    src.onended = () => void ac.close();
    src.start(now);
    src.stop(now + 0.4);
  } catch {
    /* no sound, the picture still goes */
  }
}
