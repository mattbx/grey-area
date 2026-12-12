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
  // where the norns, grid and arc sit, so the page is laid out before anything draws
  ["layout", () => import("./devices")],
  ["face", () => import("./face")],
  ["files", () => import("./files")],
  ["grid", () => import("./grid")],
  ["arc", () => import("./arc")],
  // the patch cables between the devices, while two norns run
  ["cables", () => import("./cables")],
  // MIDI controllers on the canvas, drawn only (shown from the Devices menu, or ?midi=demo)
  ["midi devices", () => import("./midi-devices")],
  ["status", () => import("./status")],
  // the floating control bar (React and shadcn/ui), last: it only calls the parts above
  ["bar", () => import("./bar/main")],
];

// ?view=cables: the cable tuning page instead of the face (cable-lab.ts)
const lab: typeof parts = [
  ["theme", () => import("./themes").then((t) => t.loadTheme())],
  ["cable lab", () => import("./cable-lab")],
];

(async () => {
  const view = new URLSearchParams(location.search).get("view");
  for (const [name, load] of view === "cables" ? lab : parts) {
    try {
      await load();
    } catch (err) {
      console.error(`grey-area face: ${name} didn't start:`, err);
    }
  }
})();
