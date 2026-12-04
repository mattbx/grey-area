// themes.test.ts - which theme ?theme= and the remembered choice pick (pnpm test)
import { describe, expect, test } from "vitest";
import { pickTheme } from "./themes";

describe("pickTheme", () => {
  test("nothing asked, nothing remembered: black, and nothing to store", () => {
    expect(pickTheme(null, null)).toEqual({ name: "black", remember: undefined });
  });
  test("?theme=silver picks silver and remembers it", () => {
    expect(pickTheme("silver", null)).toEqual({ name: "silver", remember: "silver" });
    expect(pickTheme(" Silver ", "other")).toEqual({ name: "silver", remember: "silver" });
  });
  test("a remembered theme is used when ?theme= isn't given", () => {
    expect(pickTheme(null, "silver")).toEqual({ name: "silver", remember: undefined });
  });
  test("?theme=black, or an empty ?theme=, goes back to black and forgets", () => {
    expect(pickTheme("black", "silver")).toEqual({ name: "black", remember: null });
    expect(pickTheme("", "silver")).toEqual({ name: "black", remember: null });
  });
  test("a name that can't be a theme file is refused, never put in a URL", () => {
    expect(pickTheme("../ui", null)).toEqual({ name: "black", remember: null });
    expect(pickTheme("a/b", null)).toEqual({ name: "black", remember: null });
    expect(pickTheme(null, "../x")).toEqual({ name: "black", remember: undefined });
    expect(pickTheme("---", null)).toEqual({ name: "black", remember: null });
    expect(pickTheme("silver-2", null)).toEqual({ name: "silver-2", remember: "silver-2" });
  });
});
