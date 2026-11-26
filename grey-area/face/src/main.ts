// main.ts - the face page's one entry: the styles, then each part in the order the old page
// loaded them as separate <script type="module"> tags (face, files, grid, arc, status), then
// the control bar.
// Each part finds its own elements in index.html and starts itself. They load one at a time,
// in that order, each on its own, so an error while one starts doesn't stop the rest (as with
// the old separate tags): the face, the file dropping, the grid, the arc and the sound banner don't
// depend on each other.
// shadcn and Tailwind first (in CSS layers), then the page's own styles, which win over them
import "./ui.css";
import "./style.css";

const parts: [string, () => Promise<unknown>][] = [
  // where the norns, grid and arc sit, first, so the page is laid out before anything draws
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
