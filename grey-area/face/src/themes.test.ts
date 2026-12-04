// themes.test.ts - which theme ?theme= and the remembered choice pick, and that the Theme menu and
// the theme files agree (pnpm test)
/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { DEFAULT_THEME, THEMES, pickTheme } from "./themes";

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

// every theme file as text, by name (Node's fs, since the page's own tsconfig has no Node types)
const DIR = new URL("../public/themes/", import.meta.url);
const files = readdirSync(DIR)
  .filter((f: string) => f.endsWith(".css"))
  .map((f: string) => f.slice(0, -4))
  .sort();
const sheets = Object.fromEntries(files.map((n: string) => [n, readFileSync(new URL(`${n}.css`, DIR), "utf8")]));

describe("the Theme menu's list", () => {
  test("is black plus every file in public/themes/, once each, with valid names", () => {
    const names = THEMES.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((n) => n !== DEFAULT_THEME).sort()).toEqual(files);
    expect(names[0]).toBe(DEFAULT_THEME);
    for (const n of names) expect(pickTheme(n, null).name).toBe(n);
  });
});

describe("the flat Tonalist themes", () => {
  const flat = THEMES.filter((t) => t.group === "tonalist").map((t) => t.name);
  test.each(flat)("%s sets the six base colours, the page and the control bar's, and no texture", (name) => {
    const css = sheets[name]!;
    for (const t of ["--shade-1", "--shade-2", "--shade-3", "--shade-4", "--shade-5", "--led", "--page-bg", "--page-fg"])
      expect(css).toMatch(new RegExp(`${t}: #[0-9a-f]{6};`));
    for (const t of ["--background", "--foreground", "--primary", "--border", "--ring", "--popover"])
      expect(css).toMatch(new RegExp(`${t}: oklch\\(`));
    expect(css).not.toMatch(/--texture/);
  });
});
