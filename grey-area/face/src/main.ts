// main.ts - the face page's one entry: the styles, then each part in turn, then the control bar.
// Each part finds its own elements in index.html and starts itself. They load one at a time, so
// an error while one starts doesn't stop the rest: the face, the file dropping, the grid, the
// arc and the sound banner don't depend on each other.
// shadcn and Tailwind first (in CSS layers), then the theme and the page's own styles, which win over them
import "./ui.css";
// the theme's tokens: every colour the page's own parts draw with
import "./theme.css";
import "./style.css";

const parts: [string, () => Promise<unknown>][] = [
  // the theme's colours (themes.ts), before anything draws: the face reads them as it starts
  ["theme", () => import("./themes").then((t) => t.loadTheme())],
  // the theme's surface texture on the device bodies, if it has one (textures.ts)
  ["textures", () => import("./textures").then((t) => t.applyTextures())],
  // where the norns, grid and arc sit, so the page is laid out before anything draws
  ["layout", () => import("./devices")],
  ["face", () => import("./face")],
  ["files", () => import("./files")],
  ["grid", () => import("./grid")],
  ["arc", () => import("./arc")],
  ["status", () => import("./status")],
  // the floating control bar (React and shadcn/ui), last: it only calls the parts above
  ["bar", () => import("./bar/main")],
];

(async () => {
  for (const [name, load] of parts) {
    try {
      await load();
    } catch (err) {
      console.error(`grey-area face: ${name} didn't start:`, err);
    }
  }
})();
