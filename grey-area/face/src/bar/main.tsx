// main.tsx - mounts the control bar (React and shadcn/ui) in its own root after the page. It
// also draws the controls help (#controls-help and #controls-help-below in index.html, by
// portals), and the text you see of the page's status lines (#link-text and #files-text, see
// src/live-text.ts), each in a root of its own.
// The screen, light model, link and grid and arc drawing stay plain TypeScript outside React;
// the bar only calls them (src/face.ts, grid.ts, arc.ts) and the face server.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ControlBar } from "./control-bar";
import { LiveText } from "./live-text";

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

// the shimmer's colours: the line's own colour, and a lighter glint
const LINES: [name: string, id: string, color: string, glint: string][] = [
  ["link", "link-text", "var(--muted-foreground)", "var(--foreground)"],
  ["files", "files-text", "var(--wait)", "color-mix(in oklab, var(--wait), white 50%)"],
];
for (const [name, id, color, glint] of LINES) {
  const el = document.getElementById(id);
  if (!el) continue;
  const initial = { text: el.textContent ?? "", state: el.dataset.state ?? "" };
  // from here on live-text.ts leaves this element to React (rendering replaces what's in it)
  el.dataset.live = "react";
  createRoot(el).render(
    <StrictMode>
      <LiveText name={name} initial={initial} color={color} shimmeringColor={glint} />
    </StrictMode>,
  );
}
