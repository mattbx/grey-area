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
  /** how much the trail narrows as it ages: 0 the same width all along, 1 to a thin line */
  taper: number;
}

/** three trails to compare by eye (?trail=short or long); the maintainer picked halfway */
export const TRAILS = {
  short: { sigma: 5, tau: 80, taper: 1 },
  mid: { sigma: 5, tau: 115, taper: 0.5 },
  long: { sigma: 5, tau: 150, taper: 0 }, // the first trail
} satisfies Record<string, GlowShape>;
export type Trail = keyof typeof TRAILS;
export const GLOW: GlowShape = TRAILS.mid;

/** light from one segment at row y, 0..1, and how fresh its light is there (1 = now) */
function segment(a: Sample, b: Sample, y: number, now: number, shape: GlowShape): [number, number] {
  const dy = b.y - a.y;
  const s = dy === 0 ? 1 : Math.max(0, Math.min(1, (y - a.y) / dy));
  const d = y - (a.y + s * dy);
  const age = Math.max(0, now - (a.t + s * (b.t - a.t)));
  const fresh = Math.exp(-age / shape.tau);
  // freshness spreads twice as far as the light, so the width eases between head and tail
  return [fresh * Math.exp(-(d * d) / (2 * shape.sigma * shape.sigma)), fresh * Math.exp(-(d * d) / (8 * shape.sigma * shape.sigma))];
}

/**
 * The light down the strip, one value 0..1 per row.
 * samples: oldest first. While the finger is down (held = true) it is still at the last sample,
 * so the light under it stays full; after release it fades with the rest.
 * rows: how many rows; row r sits at y = (r + 0.5) * length / rows.
 * fresh, if given, gets each row's age as 0..1 (1 = under the finger now), for the taper.
 */
export function glowProfile(samples: readonly Sample[], now: number, length: number, rows: number, held: boolean, shape = GLOW, fresh?: Float32Array) {
  const out = new Float32Array(rows);
  if (!samples.length) return out;
  const pts = held ? [...samples, { y: samples[samples.length - 1].y, t: now }] : samples;
  for (let r = 0; r < rows; r++) {
    const y = ((r + 0.5) * length) / rows;
    let v = 0, f = 0;
    for (let i = pts.length === 1 ? 0 : 1; i < pts.length; i++) {
      const [l, age] = segment(pts[Math.max(0, i - 1)], pts[i], y, now, shape);
      v = Math.max(v, l);
      f = Math.max(f, age);
    }
    out[r] = v;
    if (fresh) fresh[r] = f;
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

/**
 * How much of a row's light reaches a point across the strip: u is -1..1 from edge to edge, f is
 * how fresh the row's light is (1 under the finger, falling with age). The light under the finger
 * is round and wide, with the edges just lit; older light narrows to a thin line down the middle,
 * so the trail tapers to a point instead of ending in a flat band.
 */
export function across(f: number, u: number) {
  const width = 0.16 + 0.44 * f; // gaussian sigma as a share of the half width
  const edge = 0.3 * f * f; // a little light reaches the edges, only near the finger
  return edge + (1 - edge) * Math.exp(-(u * u) / (2 * width * width));
}

/** across the strip with no taper (the first trail): a gaussian on a 0.4 floor */
export const acrossFlat = (u: number) => 0.4 + 0.6 * Math.exp(-(u * u) / (2 * 0.6 * 0.6));

/** across the strip for a trail shape: between the tapered and the even width, by its taper */
export const acrossFor = (shape: GlowShape, f: number, u: number) => shape.taper * across(f, u) + (1 - shape.taper) * acrossFlat(u);

/** the colour for a light level: the theme's LED colour, warming to near white in the hot core */
export function glowColour(led: readonly [number, number, number], v: number): [number, number, number, number] {
  const hot = Math.max(0, (v - 0.55) / 0.45) * 0.75;
  return [led[0] + (255 - led[0]) * hot, led[1] + (255 - led[1]) * hot, led[2] + (255 - led[2]) * hot, v];
}
