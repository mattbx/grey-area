// themes.test.ts - which theme ?theme= and the remembered choice pick, and that the Theme menu and
// the theme files agree (pnpm test)
/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { DEFAULT_THEME, THEMES, modeOf, pickTheme } from "./themes";

describe("pickTheme", () => {
  test("nothing asked, nothing remembered: black, and nothing to store", () => {
    expect(pickTheme(null, null)).toEqual({ name: "black", remember: undefined });
  });
  test("?theme=moss picks moss and remembers it", () => {
    expect(pickTheme("moss", null)).toEqual({ name: "moss", remember: "moss" });
    expect(pickTheme(" Moss ", "other")).toEqual({ name: "moss", remember: "moss" });
  });
  test("a remembered theme is used when ?theme= isn't given", () => {
    expect(pickTheme(null, "moss")).toEqual({ name: "moss", remember: undefined });
  });
  test("?theme=black, or an empty ?theme=, goes back to black and forgets", () => {
    expect(pickTheme("black", "moss")).toEqual({ name: "black", remember: null });
    expect(pickTheme("", "moss")).toEqual({ name: "black", remember: null });
  });
  test("a name that can't be a theme file is refused, never put in a URL", () => {
    expect(pickTheme("../ui", null)).toEqual({ name: "black", remember: null });
    expect(pickTheme("a/b", null)).toEqual({ name: "black", remember: null });
    expect(pickTheme(null, "../x")).toEqual({ name: "black", remember: undefined });
    expect(pickTheme("---", null)).toEqual({ name: "black", remember: null });
    expect(pickTheme("moss-2", null)).toEqual({ name: "moss-2", remember: "moss-2" });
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
      expect(css).toMatch(new RegExp(`${t}: (#[0-9a-f]{6}|hsl\\(\\d+(\\.\\d+)?,? \\d+(\\.\\d+)?%,? \\d+(\\.\\d+)?%\\));`)); // hex, or hsl() for quick tweaking
    for (const t of ["--background", "--foreground", "--primary", "--border", "--ring", "--popover"])
      expect(css).toMatch(new RegExp(`${t}: oklch\\(`));
    expect(css).not.toMatch(/--texture/);
  });
});

describe("the arc's ring tokens", () => {
  const css = readFileSync(new URL("./theme.css", import.meta.url), "utf8");
  test.each(["--arc-well", "--arc-well-drop", "--arc-well-edge", "--led-core", "--led-rim", "--led-glow-near", "--led-glow-far"])(
    "theme.css defines %s, so every theme has one",
    (t) => expect(css).toMatch(new RegExp(`${t}:`)),
  );
  test("the light themes make the lit LED white and the unlit one a step darker than the well", () => {
    for (const n of ["paper", "chalk"]) {
      expect(sheets[n]).toMatch(/--led-core: #fff;/);
      expect(sheets[n]).toMatch(/--arc-led: hsl\(from var\(--arc-well\)/);
    }
  });
});

describe("light and dark", () => {
  const css = readFileSync(new URL("./theme.css", import.meta.url), "utf8");
  /** the custom properties a block sets */
  const props = (selector: string) => {
    const block = css.split(selector)[1]?.split("}")[0] ?? "";
    return [...block.matchAll(/(--[a-z-]+):/g)].map((m) => m[1]).sort();
  };
  test("the dark and light sets of arc numbers set the same tokens", () => {
    const dark = props(":where(:root) {");
    const light = props(':where(:root[data-mode="light"]) {');
    expect(dark.length).toBeGreaterThan(10);
    expect(light).toEqual(dark);
  });
  test("a theme is light in THEMES exactly when its file says color-scheme: light", () => {
    for (const t of THEMES.filter((t) => t.name !== DEFAULT_THEME))
      expect([t.name, t.mode]).toEqual([t.name, /color-scheme: light/.test(sheets[t.name]!) ? "light" : "dark"]);
  });
  test("modeOf: black and unlisted names are dark", () => {
    expect(modeOf("black")).toBe("dark");
    expect(modeOf("paper")).toBe("light");
    expect(modeOf("my-new-theme")).toBe("dark");
  });
});
