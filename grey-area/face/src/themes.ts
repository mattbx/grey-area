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
  if (name === DEFAULT_THEME) return name;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = `themes/${name}.css`;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 3000);
    const done = (ok: boolean) => {
      clearTimeout(timer);
      if (ok) {
        root.dataset.theme = name;
      } else {
        link.remove();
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
