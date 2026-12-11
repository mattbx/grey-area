// keys.test.ts - the keyboard shortcuts' map and the held-key sources (pnpm test)
import { describe, expect, test } from "vitest";
import { ENCMAP, KEYMAP, SPACE_K1, hold, keyFor } from "./keys";

describe("keyFor", () => {
  test("1 2 3 hold K1-K3, Space holds K1 too", () => {
    expect(keyFor("Digit1")).toBe(1);
    expect(keyFor("Digit2")).toBe(2);
    expect(keyFor("Digit3")).toBe(3);
    expect(keyFor("Space")).toBe(1);
    expect(SPACE_K1).toBe("Space");
  });
  test("nothing else holds a key: not the encoder keys, not Enter, not the numpad", () => {
    for (const code of [...Object.keys(ENCMAP), "Enter", "Numpad1", "Digit4", "KeyE"]) {
      expect(keyFor(code)).toBeUndefined();
    }
  });
  test("Space stays out of KEYMAP, so the help lists 1 2 3 on one row", () => {
    expect(Object.keys(KEYMAP)).toEqual(["Digit1", "Digit2", "Digit3"]);
  });
});

describe("hold", () => {
  test("one source: flips down, then up", () => {
    const k1 = new Set<string>();
    expect(hold(k1, "Space", true)).toBe(true);
    expect(hold(k1, "Space", false)).toBe(true);
    expect(k1.size).toBe(0);
  });
  test("Space and 1 together: K1 goes down once and up only when both are up", () => {
    const k1 = new Set<string>();
    expect(hold(k1, "Space", true)).toBe(true); // down
    expect(hold(k1, "Digit1", true)).toBe(false); // already down
    expect(hold(k1, "Space", false)).toBe(false); // 1 still holds it
    expect(hold(k1, "Digit1", false)).toBe(true); // up
  });
  test("letting go of a source that wasn't holding changes nothing", () => {
    const k1 = new Set<string>(["latch"]);
    expect(hold(k1, "Space", false)).toBe(false);
    expect([...k1]).toEqual(["latch"]);
  });
});
