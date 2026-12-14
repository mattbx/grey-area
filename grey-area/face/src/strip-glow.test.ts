import { describe, expect, it } from "vitest";
import { GLOW, TRAILS, across, acrossFlat, acrossFor, forgetAfter, glowColour, glowProfile, trimSamples, type Sample } from "./strip-glow";

const L = 144, ROWS = 144; // one row per unit: row r is at y = r + 0.5

describe("touch strip glow", () => {
  it("a held finger lights full under it and falls off evenly either side", () => {
    const p = glowProfile([{ y: 72.5, t: 0 }], 5000, L, ROWS, true);
    expect(p[72]).toBeCloseTo(1, 6); // held: no fading however long
    expect(p[72 - 5]).toBeCloseTo(p[72 + 5], 6);
    expect(p[72 - 5]).toBeCloseTo(Math.exp(-0.5), 6); // one sigma out
    expect(p[0]).toBeLessThan(1e-6);
  });

  it("a finger that stops after a move lights only where it rests, not the old path", () => {
    const p = glowProfile([{ y: 10.5, t: 0 }, { y: 100.5, t: 16 }], 2000, L, ROWS, true);
    expect(p[100]).toBeCloseTo(1, 6);
    expect(p[40] * 255).toBeLessThan(0.01); // far below one step of 8-bit colour
  });

  it("reports how fresh each row's light is, for the taper", () => {
    const fresh = new Float32Array(ROWS);
    glowProfile([{ y: 10.5, t: 0 }, { y: 130.5, t: 160 }], 160, L, ROWS, true, GLOW, fresh);
    expect(fresh[130]).toBeCloseTo(1, 6);
    expect(fresh[10]).toBeCloseTo(Math.exp(-160 / GLOW.tau), 5);
    expect(fresh[70]).toBeGreaterThan(fresh[10]);
  });

  it("after release the light falls to 1/e in tau", () => {
    const p = glowProfile([{ y: 72.5, t: 1000 }], 1000 + GLOW.tau, L, ROWS, false);
    expect(p[72]).toBeCloseTo(Math.exp(-1), 6);
  });

  it("a fast flick leaves an unbroken streak, brightest at the newest end", () => {
    // 120 units in one 16 ms frame: stamps would leave gaps; the segment doesn't
    const s: Sample[] = [{ y: 10.5, t: 0 }, { y: 130.5, t: 16 }];
    const p = glowProfile(s, 16, L, ROWS, true);
    const along = Array.from(p.slice(10, 131));
    expect(Math.min(...along)).toBeGreaterThan(Math.exp(-16 / GLOW.tau) - 1e-6);
    for (let i = 1; i < along.length; i++) expect(along[i]).toBeGreaterThanOrEqual(along[i - 1] - 1e-9);
  });

  it("slow drags don't pile up: light never passes 1", () => {
    const s: Sample[] = Array.from({ length: 200 }, (_, i) => ({ y: 60 + i * 0.05, t: i * 4 }));
    const p = glowProfile(s, 800, L, ROWS, true);
    expect(Math.max(...p)).toBeLessThanOrEqual(1);
  });

  it("forgets samples once they can't show, keeping the start of the oldest segment", () => {
    const s: Sample[] = [{ y: 0, t: 0 }, { y: 1, t: 10 }, { y: 2, t: 1000 }, { y: 3, t: 1010 }];
    const now = 10 + forgetAfter() + 1;
    trimSamples(s, now);
    expect(s.map((x) => x.t)).toEqual([10, 1000, 1010]);
    const gone = glowProfile([{ y: 72.5, t: 0 }], forgetAfter(), L, ROWS, false);
    expect(gone[72] * 255).toBeLessThanOrEqual(1 + 1e-5); // Float32 rows
  });

  it("the trail tapers: older rows are narrower, the finger's row is widest", () => {
    const halfWidth = (v: number) => { let u = 0; while (u < 1 && across(v, u) > 0.5) u += 0.001; return u; };
    expect(across(1, 0)).toBe(1);
    expect(halfWidth(1)).toBeGreaterThan(halfWidth(0.5));
    expect(halfWidth(0.5)).toBeGreaterThan(halfWidth(0.1));
    expect(across(0.1, 1)).toBeLessThan(0.01); // a fading tail doesn't reach the edges
  });

  it("the first trail (?trail=long) is the same width all along, as it was", () => {
    // the old painter: 0.4 + 0.6 * gaussian with sigma 0.3 of the strip width
    const cw = 60;
    for (const c of [0, 15, 29, 45]) {
      const dx = c + 0.5 - cw / 2, sx = cw * 0.3;
      expect(acrossFlat((2 * (c + 0.5)) / cw - 1)).toBeCloseTo(0.4 + 0.6 * Math.exp(-(dx * dx) / (2 * sx * sx)), 9);
    }
  });

  it("the halfway trail sits between the short and the long one", () => {
    expect(GLOW).toBe(TRAILS.mid);
    expect(TRAILS.mid.tau).toBe((TRAILS.short.tau + TRAILS.long.tau) / 2);
    for (const [f, u] of [[1, 0.5], [0.3, 0.4], [0.1, 0.9]]) {
      const lo = acrossFor(TRAILS.short, f, u), hi = acrossFor(TRAILS.long, f, u);
      expect(acrossFor(TRAILS.mid, f, u)).toBeCloseTo((lo + hi) / 2, 9);
    }
  });

  it("dim light is the LED colour; the core warms toward white but keeps a tint", () => {
    const led = [255, 160, 60] as const;
    expect(glowColour(led, 0.3)).toEqual([255, 160, 60, 0.3]);
    const core = glowColour(led, 1);
    expect(core[1]).toBeGreaterThan(160);
    expect(core[2]).toBeLessThan(255);
  });
});
