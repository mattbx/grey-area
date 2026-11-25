// main.tsx - mounts the React parts (shadcn/ui), each in its own root: the floating control
// bar after the page, and the key hints under the face (#keys in index.html).
// The screen, light model, link and grid and arc drawing stay plain TypeScript outside React;
// these only call them (src/face.ts, grid.ts, arc.ts) and the face server.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ControlBar } from "./control-bar";
import { KeyHints } from "./key-hints";

const root = document.createElement("div");
root.id = "control-bar";
document.body.appendChild(root);
createRoot(root).render(
  <StrictMode>
    <ControlBar />
  </StrictMode>,
);

const keys = document.getElementById("keys");
if (keys) {
  createRoot(keys).render(
    <StrictMode>
      <KeyHints />
    </StrictMode>,
  );
}
