// themes.ts - picks the theme and loads its colours before anything is drawn.
//
// The default theme, black, is src/theme.css, always loaded as part of the page. Any other
// theme is a CSS file in public/themes/ (served as themes/<name>.css) that sets some of the
// same tokens on :root; loaded after the page's own CSS, it wins over them, and whatever it
// doesn't set stays black's. A theme file is served as it is, so adding one needs no build.
//
// ?theme=<name> picks one and this browser remembers it; ?theme=black goes back to the
// default and forgets it. A theme that fails to load is forgotten too, and the page stays
// black. main.ts awaits loadTheme() before the face, the grid and the arc start, since the
// face reads --screen-pixel once, as its skin loads.

export const DEFAULT_THEME = "black";
const KEY = "ga-theme";
/** a theme's name is its file's name: lower case letters, digits and dashes */
const NAME = /^[a-z0-9-]{1,40}$/;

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

/** loads the picked theme's file, if it isn't black; resolves once it has applied or failed
 * (or after 3 s, so a slow file never holds the page) */
export async function loadTheme(): Promise<string> {
  const { name, remember } = pickTheme(new URLSearchParams(location.search).get("theme"), stored());
  if (remember !== undefined) store(remember);
  if (name === DEFAULT_THEME) {
    document.documentElement.dataset.theme = DEFAULT_THEME;
    return name;
  }
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = `themes/${name}.css`;
  const ok = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(true), 3000);
    link.onload = () => {
      clearTimeout(timer);
      resolve(true);
    };
    link.onerror = () => {
      clearTimeout(timer);
      resolve(false);
    };
    document.head.appendChild(link);
  });
  if (!ok) {
    link.remove();
    store(null);
    console.error(`grey-area face: theme ${name} didn't load (themes/${name}.css); using ${DEFAULT_THEME}`);
    document.documentElement.dataset.theme = DEFAULT_THEME;
    return DEFAULT_THEME;
  }
  document.documentElement.dataset.theme = name;
  return name;
}
