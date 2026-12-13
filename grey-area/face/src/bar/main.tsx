// main.tsx - mounts the control bar (React and shadcn/ui) in its own root after the page. It
// also draws the controls help (#controls-help and #controls-help-below in index.html, by
// portals), the frame and toasts for dropped sound files (drop-notice.tsx), and the text you
// see of the link line (#link-text, see src/live-text.ts), and the devices' move handles
// (device-handles.tsx), and the loader (loader.tsx), each in a root of its own.
// The screen, light model, link and grid and arc drawing stay plain TypeScript outside React;
// the bar only calls them (src/face.ts, grid.ts, arc.ts) and the face server.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ControlBar } from "./control-bar";
import { DeviceHandles } from "./device-handles";
import { DropNotice } from "./drop-notice";
import { LinkTip } from "./link-tip";
import { Loader } from "./loader";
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

// the file drop's frame and toasts, in a root of their own at page level, so the toasts'
// live region isn't inside the bar's landmark
const drops = document.createElement("div");
drops.id = "drop-notice";
document.body.appendChild(drops);
createRoot(drops).render(
  <StrictMode>
    <DropNotice />
  </StrictMode>,
);

// the loader over the whole page (src/loader.ts), in a root of its own
const loader = document.createElement("div");
loader.id = "loader";
document.body.appendChild(loader);
createRoot(loader).render(
  <StrictMode>
    <Loader />
  </StrictMode>,
);

// the handles for putting the devices in another order: portals into each device's block,
// from a root of their own
const handles = document.createElement("div");
handles.id = "device-handles";
document.body.appendChild(handles);
createRoot(handles).render(
  <StrictMode>
    <DeviceHandles />
  </StrictMode>,
);

// the logo's tooltip: the link to matron in words, and a link to maiden (#link-tip, over the
// logo tile in index.html)
const tip = document.getElementById("link-tip");
if (tip)
  createRoot(tip).render(
    <StrictMode>
      <LinkTip />
    </StrictMode>,
  );

// the shimmer's colours: the line's own colour, and a lighter glint
const LINES: [name: string, id: string, color: string, glint: string][] = [
  ["link", "link-text", "var(--muted-foreground)", "var(--foreground)"],
];
for (const [name, id, color, glint] of LINES) {
  const el = document.getElementById(id);
  if (!el) continue;
  const initial = { text: el.textContent ?? "", state: el.dataset.state ?? "" };
  // rendering replaces what's in it; LiveText then tells live-text.ts to leave it to React
  createRoot(el).render(
    <StrictMode>
      <LiveText name={name} initial={initial} color={color} shimmeringColor={glint} />
    </StrictMode>,
  );
}
