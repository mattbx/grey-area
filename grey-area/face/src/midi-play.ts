// midi-play.ts - what the MIDI controllers on the canvas do when played (midi-devices.ts draws
// them and wires the pointer). Nothing reaches a norns yet: each move is handed to onMidiInput's
// listeners, ready for MIDI routing (phase 2.5). No DOM here, so midi-play.test.ts checks it.
//
// Twister: 16 knobs, values 0-127 (a MIDI CC), four banks of them as on the real box (here the
// three left buttons pick one of three); each knob also pushes. Keyboard: notes 48-72 (C3 to C5)
// with a velocity from how far down the key is pressed, a pitch strip that springs back to the
// middle (-8192 to 8191, as MIDI pitch bend), a mod strip that stays (0-127), four buttons.

export type MidiInput =
  | { device: "twister"; kind: "cc"; bank: number; n: number; value: number }
  | { device: "twister"; kind: "push"; bank: number; n: number; down: boolean }
  | { device: "twister"; kind: "bank"; bank: number }
  | { device: "twister"; kind: "button"; n: number; down: boolean }
  | { device: "keys"; kind: "note"; note: number; velocity: number; down: boolean }
  | { device: "keys"; kind: "bend"; value: number }
  | { device: "keys"; kind: "mod"; value: number }
  | { device: "keys"; kind: "button"; n: number; down: boolean };

const listeners = new Set<(m: MidiInput) => void>();
/** calls back with every move on the canvas controllers */
export function onMidiInput(l: (m: MidiInput) => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}
export function sendMidi(m: MidiInput) {
  for (const l of listeners) l(m);
}

export const CC_MAX = 127;
export const clampCC = (v: number) => Math.max(0, Math.min(CC_MAX, Math.round(v)));

/** a knob's ring: LED k of `leds` is lit when it is at or below the value (the first is lit at
 * 0, as on the drawing, so a ring never looks dead) */
export const ledLit = (value: number, k: number, leds: number) => k / (leds - 1) <= value / CC_MAX + 1e-9;

/** the pointer's angle in degrees from 12 o'clock, over a sweep open at the bottom */
export const knobAngle = (value: number, sweep: number) => -sweep / 2 + (value / CC_MAX) * sweep;

/** dragging a knob: up turns it up; PX_PER_STEP pixels a step (about 250 px end to end), ten
 * times finer with Alt (Option), as the arc */
export const PX_PER_STEP = 2;
export const dragSteps = (dyPx: number, fine: boolean) => (-dyPx / PX_PER_STEP) * (fine ? 0.1 : 1);

/** scrolling a knob: a wheel notch or a trackpad's pixels, about 4 px a step */
export const wheelSteps = (deltaY: number, fine: boolean) => (-deltaY / 4) * (fine ? 0.1 : 1);

/** a key's velocity from where on it the press lands: 0 at the top, 1 at the bottom (a press
 * near the front of a key is a harder one); never 0, which MIDI reads as note off */
export const velocityAt = (frac: number) => Math.max(1, Math.min(127, Math.round(32 + 95 * Math.max(0, Math.min(1, frac)))));

/** the pitch strip: 0 at the top to 1 at the bottom gives up to down, the middle is no bend */
export const bendAt = (frac: number) => Math.max(-8192, Math.min(8191, Math.round((0.5 - Math.max(0, Math.min(1, frac))) * 2 * 8192)));

/** the mod strip: the bottom is 0, the top 127 */
export const modAt = (frac: number) => clampCC((1 - Math.max(0, Math.min(1, frac))) * CC_MAX);

/** the notes of two octaves from C3, white keys first then the black ones, as drawn */
/** scrolling a touch strip: this many px of (fast) scroll run it from end to end. Scrolling up
 * moves the value up (towards 0, the top), like the arc and the knobs */
export const STRIP_SCROLL_PX = 750;
export const stripScroll = (frac: number, px: number) => Math.max(0, Math.min(1, frac - px / STRIP_SCROLL_PX));
/** a scroll over a strip counts as let go after this long with no more scroll events */
export const SCROLL_IDLE_MS = 200;

export const FIRST_NOTE = 48;
const WHITE_STEPS = [0, 2, 4, 5, 7, 9, 11];
export const whiteNote = (k: number) => FIRST_NOTE + 12 * Math.floor(k / 7) + WHITE_STEPS[k % 7];
/** the black key after white key b of octave o (b in 0, 1, 3, 4, 5) */
export const blackNote = (o: number, b: number) => FIRST_NOTE + 12 * o + WHITE_STEPS[b] + 1;
