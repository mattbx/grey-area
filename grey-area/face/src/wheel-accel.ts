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
// Speed is a running rate of scroll in px/s: each event adds its pixels, and the total leaks away
// with a time constant of TAU_MS. That works whatever the gap between events (even 0 ms, when the
// browser hands over two at once), and after a pause it has leaked away, so each new gesture
// starts fine. The event's own pixels count towards the speed it is scaled by.
//
// SLOW, FAST and TAU_MS are first guesses, to be tuned from real deltas (?wheel=1 shows them).
// No DOM here, so wheel-accel.test.ts can check it with plain numbers.

export const SLOW = 150; // px/s: at or below this the gain is `fine`
export const FAST = 1500; // px/s: at or above this the gain is 1
export const TAU_MS = 50; // how quickly the speed forgets earlier events
export const ALT_GAIN = 0.1; // holding Alt (Option) scales a turn down this much more

/** the arc menu's choices: the gain at slow speeds */
export const FINE_PRESETS = [
  { value: "off", label: "Off", fine: 1 },
  { value: "light", label: "Light", fine: 0.5 },
  { value: "medium", label: "Medium", fine: 0.25 },
  { value: "strong", label: "Strong", fine: 0.1 },
] as const;
export type Fine = (typeof FINE_PRESETS)[number]["value"];
export const FINE_DEFAULT: Fine = "medium";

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

  /** the speed after the last event, px/s */
  get speed(): number {
    return this.rate * 1000;
  }

  /**
   * px: this event's scroll in pixels (either sign); t: its timeStamp in ms; fine: the gain when
   * slow (1 is off). Returns the scaled pixels.
   */
  step(px: number, t: number, fine: number): number {
    const dt = Math.max(0, t - this.last);
    this.last = t;
    this.rate = this.rate * Math.exp(-dt / TAU_MS) + Math.abs(px) / TAU_MS;
    return px * gain(this.speed, fine);
  }
}
