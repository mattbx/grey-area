import { describe, expect, it } from "vitest";
import { ANIMS, H, JACK_Y, W, cableAt, makeAnim } from "./loader-anim";

const run = (kind: (typeof ANIMS)[number], steps: number, dt = 1 / 60) => {
  const buf = new Float32Array(W * H);
  const step = makeAnim(kind);
  let max = 0;
  for (let i = 0; i < steps; i++) {
    step(buf, dt);
    for (const v of buf) max = Math.max(max, v);
  }
  return { buf, max };
};

describe("loader animations", () => {
  it("light pixels, never past level 15 or below 0", () => {
    for (const kind of ANIMS) {
      const { buf, max } = run(kind, 240);
      expect(Math.round(max), kind).toBe(15); // the screen rounds each level
      for (const v of buf) expect(v >= 0 && v <= 15).toBe(true);
    }
  });

  it("the cable runs from jack to jack and sags to the bottom row but one", () => {
    expect(cableAt(0)).toEqual([12, JACK_Y + 4]);
    expect(cableAt(1)).toEqual([116, JACK_Y + 4]);
    expect(cableAt(0.5)[1]).toBe(H - 3);
  });

  it("the signal's pulse lands on B after one second and a bit (0.55 sweeps a second)", () => {
    // at t = 1 / 0.55 s the pulse is at B: the 3x3 dot centred on the cable's end
    const { buf } = run("signal", Math.round(60 / 0.55));
    const [x, y] = cableAt(1);
    expect(buf[(y | 0) * W + (x | 0)]).toBeGreaterThan(10);
  });

  it("a wave step draws every column (no gaps in the line)", () => {
    const { buf } = run("wave", 1);
    for (let x = 0; x < W; x++) {
      let lit = false;
      for (let y = 0; y < H; y++) if (buf[y * W + x] > 0) lit = true;
      expect(lit, `column ${x}`).toBe(true);
    }
  });
});
