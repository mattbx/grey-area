import { describe, expect, it } from "vitest";
import { STRIP_SCROLL_PX, bendAt, blackNote, stripScroll, clampCC, dragSteps, knobAngle, ledLit, modAt, velocityAt, whiteNote } from "./midi-play";

describe("Twister knobs", () => {
  it("light LEDs up to the value: 1 at 0, 6 at the middle, all 11 at 127", () => {
    const count = (v: number) => Array.from({ length: 11 }, (_, k) => ledLit(v, k, 11)).filter(Boolean).length;
    expect(count(0)).toBe(1);
    expect(count(63.5)).toBe(6);
    expect(count(127)).toBe(11);
  });
  it("point from -133.5 to 133.5 degrees over the 267 degree sweep, 0 at the middle", () => {
    expect(knobAngle(0, 267)).toBe(-133.5);
    expect(knobAngle(127, 267)).toBe(133.5);
    expect(knobAngle(63.5, 267)).toBe(0);
  });
  it("turn up when dragged up, 2 px a step, ten times finer with Alt", () => {
    expect(dragSteps(-20, false)).toBe(10);
    expect(dragSteps(20, true)).toBeCloseTo(-1);
    expect(clampCC(130)).toBe(127);
    expect(clampCC(-3)).toBe(0);
  });
});

describe("keyboard", () => {
  it("has C3 to C5: white keys C D E F G A B, black keys between", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 14].map(whiteNote)).toEqual([48, 50, 52, 53, 55, 57, 59, 60, 72]);
    expect([0, 1, 3, 4, 5].map((b) => blackNote(0, b))).toEqual([49, 51, 54, 56, 58]);
    expect(blackNote(1, 5)).toBe(70);
  });
  it("gives a velocity from 32 at the top of a key to 127 at the bottom, never 0", () => {
    expect(velocityAt(0)).toBe(32);
    expect(velocityAt(1)).toBe(127);
    expect(velocityAt(-5)).toBe(32);
  });
  it("bends from 8191 at the top of the strip to -8192 at the bottom, none in the middle", () => {
    expect(bendAt(0)).toBe(8191);
    expect(bendAt(0.5)).toBe(0);
    expect(bendAt(1)).toBe(-8192);
    expect(modAt(0)).toBe(127);
    expect(modAt(1)).toBe(0);
  });
});

describe("touch strips by scroll", () => {
  it("scrolling up moves the value up; STRIP_SCROLL_PX runs end to end; it stops at the ends", () => {
    expect(stripScroll(0.5, 40)).toBeCloseTo(0.5 - 40 / STRIP_SCROLL_PX, 12);
    expect(stripScroll(1, STRIP_SCROLL_PX)).toBe(0);
    expect(stripScroll(0.1, 1000)).toBe(0);
    expect(stripScroll(0.9, -1000)).toBe(1);
    expect(modAt(stripScroll(1, STRIP_SCROLL_PX))).toBe(127); // mod from 0 to full
    expect(bendAt(stripScroll(0.5, -STRIP_SCROLL_PX / 2))).toBe(-8192); // pitch down to the bottom
  });
});
