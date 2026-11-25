// main.ts - the face page's one entry: the styles, then each part in the order the old page
// loaded them as separate <script type="module"> tags (face, files, grid, arc, status).
// Each part finds its own elements in index.html and starts itself. They load one at a time,
// in that order, each on its own, so an error while one starts doesn't stop the rest (as with
// the old separate tags): the face, the files bar, the grid, the arc and the sound banner don't
// depend on each other.
import "./style.css";

const parts: [string, () => Promise<unknown>][] = [
  ["face", () => import("./face")],
  ["files", () => import("./files")],
  ["grid", () => import("./grid")],
  ["arc", () => import("./arc")],
  ["status", () => import("./status")],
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
