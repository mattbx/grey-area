// wheel-accel.test.ts - checks wheel-accel.ts against numbers worked out by hand (pnpm test)
import { describe, expect, test } from "vitest";
import { FAST, SLOW, TAU_MS, WheelAccel, fineGain, gain, isFine, smoothstep } from "./wheel-accel";

describe("smoothstep", () => {
  test("flat outside 0..1, 3t^2 - 2t^3 inside", () => {
    expect(smoothstep(-1)).toBe(0);
    expect(smoothstep(0)).toBe(0);
    expect(smoothstep(0.25)).toBe(0.15625); // 3/16 - 2/64
    expect(smoothstep(0.5)).toBe(0.5);
    expect(smoothstep(1)).toBe(1);
    expect(smoothstep(7)).toBe(1);
  });
});

describe("gain", () => {
  test("fine when slow, 1 when fast, halfway between at the midpoint", () => {
    expect(gain(0, 0.25)).toBe(0.25);
    expect(gain(SLOW, 0.25)).toBe(0.25);
    expect(gain((SLOW + FAST) / 2, 0.25)).toBe(0.625); // 0.25 + 0.75 * 0.5
    expect(gain(FAST, 0.25)).toBe(1);
    expect(gain(100000, 0.1)).toBe(1);
  });

  test("off (fine 1) is exactly 1 at every speed", () => {
    for (const v of [0, 1, SLOW, 500, FAST, 1e6]) expect(gain(v, 1)).toBe(1);
  });

  test("rises with speed, never past 1", () => {
    let prev = 0;
    for (let v = 0; v <= FAST * 2; v += 10) {
      const g = gain(v, 0.1);
      expect(g).toBeGreaterThanOrEqual(prev);
      expect(g).toBeLessThanOrEqual(1);
      prev = g;
    }
  });
});

describe("presets", () => {
  test("names map to their gains, anything else is off", () => {
    expect(fineGain("off")).toBe(1);
    expect(fineGain("medium")).toBe(0.25);
    expect(fineGain("strong")).toBe(0.1);
    expect(isFine("light")).toBe(true);
    expect(isFine("wild")).toBe(false);
    expect(isFine(null)).toBe(false);
  });
});

describe("WheelAccel", () => {
  test("null case: off passes every event through unchanged", () => {
    const a = new WheelAccel();
    let t = 0;
    let seed = 1;
    for (let i = 0; i < 2000; i++) {
      seed = (seed * 16807) % 2147483647;
      const px = ((seed % 4001) - 2000) / 10; // -200 .. 200, fractional like a trackpad's
      t += seed % 40; // 0 .. 39 ms apart, including two at once
      expect(a.step(px, t, 1)).toBe(px);
    }
  });

  test("a lone slow nudge is scaled by fine", () => {
    // 2 px on its own: speed 2 / 50 ms = 40 px/s, under SLOW, so 2 * 0.25
    const a = new WheelAccel();
    expect(a.step(2, 1000, 0.25)).toBe(0.5);
    expect(a.speed).toBe((2 / TAU_MS) * 1000);
  });

  test("the sign is kept", () => {
    expect(new WheelAccel().step(-2, 1000, 0.25)).toBe(-0.5);
  });

  test("a steady fast scroll passes through exactly once it is up to speed", () => {
    // 20 px every 10 ms (2000 px/s): the running rate settles at
    // (20 / 50) / (1 - e^-0.2) = 2.207 px/ms = 2207 px/s, over FAST. After n events it is the
    // geometric sum (20 / 50) * (1 - r^n) / (1 - r), r = e^-0.2: 2166 px/s after 20.
    const a = new WheelAccel();
    const out: number[] = [];
    for (let i = 0; i < 20; i++) out.push(a.step(20, i * 10, 0.25));
    expect(out[0]).toBeLessThan(20); // the first event alone is 400 px/s
    const r = Math.exp(-10 / TAU_MS);
    expect(a.speed).toBeCloseTo(((20 / TAU_MS) * (1 - r ** 20)) / (1 - r) * 1000, 6);
    for (const v of out.slice(6)) expect(v).toBe(20);
  });

  test("after a pause the speed has leaked away, so the next nudge is fine again", () => {
    const a = new WheelAccel();
    for (let i = 0; i < 20; i++) a.step(20, i * 10, 0.25);
    expect(a.step(2, 190 + 1000, 0.25)).toBeCloseTo(0.5, 6);
  });

  test("two events at the same moment don't blow up", () => {
    const a = new WheelAccel();
    a.step(3, 500, 0.25);
    const v = a.step(3, 500, 0.25);
    expect(Number.isFinite(v)).toBe(true);
    expect(a.speed).toBe((6 / TAU_MS) * 1000);
  });
});
