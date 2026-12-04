// screenshot.ts - saves what the screen shows as a PNG: the screen in its glass margin, or the
// whole norns (frame.ts says how each looks and how big).

import { screenCanvas } from "@/face";
import { canvasFor, download, drawScreen, layout, type FrameKind } from "./frame";

export async function saveScreenshot(kind: FrameKind) {
  const screen = screenCanvas();
  if (!screen) return;
  // the whole norns keeps its own rounded outline: transparent round it
  const l = await layout(kind, true);
  const out = canvasFor(l);
  drawScreen(out, screen, l);
  out.toBlob((blob) => blob && download(blob, "png"), "image/png");
}
