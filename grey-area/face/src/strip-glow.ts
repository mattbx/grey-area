// strip-glow.ts - the light under a touch strip, as numbers: where the finger is, it glows; where
// it has just been, the glow fades. Pure, so it can be tested; touch-strip.ts paints it.
//
// The trail is the path itself, not a row of stamps: each pair of samples is a segment, and a row
// of the strip takes its light from the nearest point on any segment, faded by that point's age.
// So a fast flick leaves one even streak with no gaps, at any frame rate. Light is the brightest
// contribution (max), never a sum, so slow drags don't pile up into a hot smear.

/** a point the finger passed: y in strip units (0 top), t in ms */
export interface Sample {
  y: number;
  t: number;
}

export interface GlowShape {
  /** how wide the light is round the finger, strip units (a gaussian's sigma) */
  sigma: number;
  /** how fast the trail fades: light falls to 1/e after this many ms */
  tau: number;
}

export const GLOW: GlowShape = { sigma: 5, tau: 150 };

/** light from one segment at row y: 0..1 */
function segment(a: Sample, b: Sample, y: number, now: number, shape: GlowShape) {
  const dy = b.y - a.y;
  const s = dy === 0 ? 1 : Math.max(0, Math.min(1, (y - a.y) / dy));
  const d = y - (a.y + s * dy);
  const age = Math.max(0, now - (a.t + s * (b.t - a.t)));
  return Math.exp(-age / shape.tau) * Math.exp(-(d * d) / (2 * shape.sigma * shape.sigma));
}

/**
 * The light down the strip, one value 0..1 per row.
 * samples: oldest first. While the finger is down (held = true) it is still at the last sample,
 * so the light under it stays full; after release it fades with the rest.
 * rows: how many rows; row r sits at y = (r + 0.5) * length / rows.
 */
export function glowProfile(samples: readonly Sample[], now: number, length: number, rows: number, held: boolean, shape = GLOW) {
  const out = new Float32Array(rows);
  if (!samples.length) return out;
  const pts = held ? [...samples, { y: samples[samples.length - 1].y, t: now }] : samples;
  for (let r = 0; r < rows; r++) {
    const y = ((r + 0.5) * length) / rows;
    let v = 0;
    if (pts.length === 1) v = segment(pts[0], pts[0], y, now, shape);
    for (let i = 1; i < pts.length; i++) v = Math.max(v, segment(pts[i - 1], pts[i], y, now, shape));
    out[r] = v;
  }
  return out;
}

/** samples older than this add nothing visible (under 1/255) and can be dropped */
export const forgetAfter = (shape = GLOW) => shape.tau * Math.log(255);

/** drop samples too old to show, keeping one before the cut so the oldest segment still has its start */
export function trimSamples(samples: Sample[], now: number, shape = GLOW) {
  const cut = now - forgetAfter(shape);
  let i = 0;
  while (i < samples.length - 1 && samples[i + 1].t < cut) i++;
  if (i) samples.splice(0, i);
  return samples;
}

/** the colour for a light level: the theme's LED colour, warming to near white in the hot core */
export function glowColour(led: readonly [number, number, number], v: number): [number, number, number, number] {
  const hot = Math.max(0, (v - 0.55) / 0.45) * 0.75;
  return [led[0] + (255 - led[0]) * hot, led[1] + (255 - led[1]) * hot, led[2] + (255 - led[2]) * hot, v];
}
