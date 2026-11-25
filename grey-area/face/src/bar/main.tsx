// main.tsx - mounts the control bar (React and shadcn/ui) in its own root after the page. It
// also draws the controls help (#controls-help and #controls-help-below in index.html, by
// portals).
// The screen, light model, link and grid and arc drawing stay plain TypeScript outside React;
// the bar only calls them (src/face.ts, grid.ts, arc.ts) and the face server.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ControlBar } from "./control-bar";

// an aside, so the bar sits in a landmark of its own for screen readers
const root = document.createElement("aside");
root.id = "control-bar";
root.setAttribute("aria-label", "Control bar");
document.body.appendChild(root);
createRoot(root).render(
  <StrictMode>
    <ControlBar />
  </StrictMode>,
);
