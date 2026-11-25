// main.tsx - mounts the control bar (React and shadcn/ui) in its own root after the page.
// The screen, light model, link and grid and arc drawing stay plain TypeScript outside React;
// the bar only calls them (src/face.ts, grid.ts, arc.ts) and the face server.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ControlBar } from "./control-bar";

const root = document.createElement("div");
root.id = "control-bar";
document.body.appendChild(root);
createRoot(root).render(
  <StrictMode>
    <ControlBar />
  </StrictMode>,
);
