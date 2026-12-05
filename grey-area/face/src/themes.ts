// themes.ts - picks the theme and loads its colours before anything is drawn.
//
// The default theme, black, is src/theme.css, always loaded as part of the page. Any other
// theme is a CSS file in public/themes/ (served as themes/<name>.css) that sets some of the
// same tokens on :root; loaded after the page's own CSS, it wins over them, and whatever it
// doesn't set stays black's. Vite copies public/ into dist/ as it builds, so under pnpm dev a
// new or changed theme file shows on a reload, and on the Mac after a restart or build-face.
//
// ?theme=<name> picks one and this browser remembers it; ?theme=black, or a name that can't
// be a theme, goes back to the default and forgets it. A theme that fails to load (or loads
// something that isn't CSS, as pnpm dev's fallback page is) is forgotten too, and the page
// stays black. main.ts awaits loadTheme() before the face, the grid and the arc start, since
// the face reads --screen-pixel once, as its skin loads. A file that takes over 3 s stops
// holding the page: the devices start in black and its colours land when it does, all but
// --screen-pixel, which waits for the next reload.

export const DEFAULT_THEME = "black";

/** whether a theme is light or dark: it picks the arc's light or dark set of ring and glow
 * numbers (the end of src/theme.css). Set on <html> as data-mode. A theme not in THEMES is dark. */
export type Mode = "dark" | "light";

/** The themes the control bar's Theme menu offers: black (src/theme.css), then each file in
 * public/themes/ (themes.test.ts keeps this list and the folder the same). A theme in the
 * folder that isn't listed still loads with ?theme=name. `group` splits the menu: our own
 * (black) and the flat ones made from Tonalist presets. */
export const THEMES: { name: string; label: string; group: "grey-area" | "tonalist"; mode: Mode }[] = [
  { name: "black", label: "Black", group: "grey-area", mode: "dark" },
  { name: "ash-violet", label: "Ash violet", group: "tonalist", mode: "dark" },
  { name: "warm-grey", label: "Warm grey", group: "tonalist", mode: "dark" },
  { name: "ember", label: "Ember", group: "tonalist", mode: "dark" },
  { name: "night-blue", label: "Night blue", group: "tonalist", mode: "dark" },
  { name: "prism", label: "Prism", group: "tonalist", mode: "dark" },
  { name: "amber-fm", label: "Amber FM", group: "tonalist", mode: "dark" },
  { name: "moss", label: "Moss", group: "tonalist", mode: "dark" },
  { name: "paper", label: "Paper", group: "tonalist", mode: "light" },
  { name: "chalk", label: "Chalk", group: "tonalist", mode: "light" },
];
const KEY = "ga-theme";
/** a theme's name is its file's name: lower case letters, digits and dashes, starting with
 * a letter or digit */
const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * Which theme to use, from ?theme= and the remembered choice, and what to remember now:
 * a name to store, null to forget, undefined to leave it as it is. Pure, for the tests.
 */
export function pickTheme(
  param: string | null,
  stored: string | null,
): { name: string; remember: string | null | undefined } {
  if (param !== null) {
    const p = param.trim().toLowerCase();
    if (p === "" || p === DEFAULT_THEME || !NAME.test(p)) return { name: DEFAULT_THEME, remember: null };
    return { name: p, remember: p };
  }
  if (stored && NAME.test(stored) && stored !== DEFAULT_THEME) return { name: stored, remember: undefined };
  return { name: DEFAULT_THEME, remember: undefined };
}

function store(value: string | null) {
  // storage can be off (private windows, blocked site data); the theme still applies
  try {
    if (value === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, value);
  } catch {
    /* nothing to remember with */
  }
}

function stored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** whether a loaded stylesheet holds any rules: a stylesheet request answered with
 * something that isn't CSS (pnpm dev answers an unknown path with index.html) still fires
 * load, but the browser drops it */
function hasRules(link: HTMLLinkElement): boolean {
  try {
    return (link.sheet?.cssRules.length ?? 0) > 0;
  } catch {
    return false;
  }
}

/** loads the picked theme's file, if it isn't black; resolves once it has applied or failed,
 * or after 3 s, so a slow file never holds the page (it then keeps loading, and still applies
 * or is forgotten when it's done) */
export async function loadTheme(): Promise<string> {
  const { name, remember } = pickTheme(new URLSearchParams(location.search).get("theme"), stored());
  if (remember !== undefined) store(remember);
  const root = document.documentElement;
  root.dataset.theme = DEFAULT_THEME;
  root.dataset.mode = "dark";
  if (name === DEFAULT_THEME) return name;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = `themes/${name}.css`;
  root.dataset.mode = modeOf(name); // before the file lands, so its light numbers come with its colours
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 3000);
    const done = (ok: boolean) => {
      clearTimeout(timer);
      if (ok) {
        root.dataset.theme = name;
      } else {
        link.remove();
        root.dataset.mode = "dark";
        store(null);
        console.error(`grey-area face: theme ${name} didn't load (themes/${name}.css); using ${DEFAULT_THEME}`);
      }
      resolve();
    };
    link.onload = () => done(hasRules(link));
    link.onerror = () => done(false);
    document.head.appendChild(link);
  });
  return root.dataset.theme;
}

/** a theme's mode: from THEMES, dark for any name that isn't there */
export function modeOf(name: string): Mode {
  return THEMES.find((t) => t.name === name)?.mode ?? "dark";
}

/** the theme in use now (black if none loaded) */
export function currentTheme(): string {
  return document.documentElement.dataset.theme || DEFAULT_THEME;
}

/** switches theme: reloads the page with ?theme=name, which picks it and remembers it (black
 * forgets it). A reload rather than a swap, because the screen's colour and
 * the norns drawing are read once as the page starts. The page reconnects to matron and
 * norns carries on. */
export function chooseTheme(name: string) {
  if (name === currentTheme()) return;
  const url = new URL(location.href);
  url.searchParams.set("theme", name);
  location.replace(url);
}
