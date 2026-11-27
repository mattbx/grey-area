// wheel-accel.ts - fine control for scrolling an arc ring: slow scrolling turns it less.
//
// A real arc has no acceleration (1024 ticks a turn, passed to scripts as they come); its fine
// feel comes from a big smooth knob under the hand. A scroll wheel or trackpad has already been
// through macOS's own scroll curve by the time the page sees it, so small, slow movements arrive
// coarse. This scales each wheel event by a gain that depends on how fast the scroll is going:
//
//   gain = fine + (1 - fine) * smoothstep((speed - SLOW) / (FAST - SLOW))
//
// At or below SLOW the gain is `fine`, at or above FAST it is exactly 1 (the turn is what it was
// before, so the top speed doesn't change), with an S-shaped ramp between so there is no step to
// feel. fine = 1 is off: every event passes through unchanged.
//
// Speed (px/s) is the lower of two estimates, because each one reads too high in one case:
// - a running rate: each event adds its pixels and the total leaks away with a time constant of
//   TAU_MS. It copes with any gap (even 0 ms, when the browser hands over two events at once),
//   but an event on its own reads as its pixels over TAU_MS, so a mouse wheel's big notches would
//   always look fast, however slowly the wheel turns.
// - this event's pixels over the time since the last one (at least DT_MIN_MS). Right for sparse
//   notches, but jumpy when events bunch up.
// The first event after a pause reads as slow by the second estimate, so each new gesture starts
// fine. The event's own pixels count towards the speed it is scaled by.
//
// A trackpad flick's momentum tail slows through the ramp too, so a flick coasts a little less
// far than before (the fast part of it is unchanged).
//
// SLOW, FAST and TAU_MS are tuned from real deltas (?wheel=1 shows them). On a MacBook trackpad
// (2026-11-25): a slow creep read 13-81 px/s, an everyday turn peaked near 800, a fast swipe near
// 2200. FAST was briefly 1000, because at 1500 that swipe turned only 75% as far as before (495
// ticks from 658 px), but after two days' use a flick at 1000 ran away too easily, so it is back
// at 1500 (2026-11-27). A flick now coasts a little less far than it did before fine control.
// No DOM here, so wheel-accel.test.ts can check it with plain numbers.

export const SLOW = 150; // px/s: at or below this the gain is `fine`
export const FAST = 20000; // px/s: at or above this the gain is 1 (1000 made flicks run away)
export const TAU_MS = 50; // how quickly the running rate forgets earlier events
export const DT_MIN_MS = 8; // the shortest gap the per-event rate believes
export const ALT_GAIN = 0.1; // holding Alt (Option) scales a turn down this much more

/** the arc menu's choices: the gain at slow speeds */
export const FINE_PRESETS = [
  { value: "off", label: "Off", fine: 1 },
  { value: "light", label: "Light", fine: 0.5 },
  { value: "medium", label: "Medium", fine: 0.25 },
  { value: "strong", label: "Strong", fine: 0.1 },
] as const;
export type Fine = (typeof FINE_PRESETS)[number]["value"];
export const FINE_DEFAULT: Fine = "strong"; // the maintainer's pick on a trackpad, 2026-11-25

export function isFine(v: unknown): v is Fine {
  return FINE_PRESETS.some((p) => p.value === v);
}

export function fineGain(fine: Fine): number {
  return FINE_PRESETS.find((p) => p.value === fine)?.fine ?? 1;
}

/** 0 at or below 0, 1 at or above 1, an S-curve between (3t^2 - 2t^3) */
export function smoothstep(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

/** the gain for a scroll going at `speed` px/s, with `fine` the gain when slow */
export function gain(speed: number, fine: number): number {
  if (fine >= 1) return 1;
  const t = smoothstep((speed - SLOW) / (FAST - SLOW));
  if (t >= 1) return 1; // exactly 1, so fast turns are bit-for-bit what they were
  return fine + (1 - fine) * t;
}

/** One per ring: keeps the running speed between events. */
export class WheelAccel {
  private rate = 0; // px per ms
  private last = -Infinity; // ms, the last event's timeStamp
  private latest = 0; // the speed after the last event, px/ms

  /** the speed after the last event, px/s */
  get speed(): number {
    return this.latest * 1000;
  }

  /**
   * px: this event's scroll in pixels (either sign); t: its timeStamp in ms; fine: the gain when
   * slow (1 is off). Returns the scaled pixels.
   */
  step(px: number, t: number, fine: number): number {
    const dt = Math.max(0, t - this.last);
    this.last = t;
    this.rate = this.rate * Math.exp(-dt / TAU_MS) + Math.abs(px) / TAU_MS;
    this.latest = Math.min(this.rate, Math.abs(px) / Math.max(dt, DT_MIN_MS));
    return px * gain(this.speed, fine);
  }
}
