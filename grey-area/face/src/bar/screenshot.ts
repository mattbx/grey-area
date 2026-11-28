// screenshot.ts - saves what the screen shows as a PNG, scaled up with square pixels, with the
// black margin of glass the screen has round it on the device (skin.json's glass), so the
// content doesn't sit hard against the edge of the picture.

import type { GlassMargin } from "@/face";

const SCALE = 4; // each screen pixel becomes 4 x 4

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function saveScreenshot(screen: HTMLCanvasElement, glass: GlassMargin = { x: 0, y: 0 }) {
  const mx = Math.round(glass.x * SCALE);
  const my = Math.round(glass.y * SCALE);
  const out = document.createElement("canvas");
  out.width = screen.width * SCALE + 2 * mx;
  out.height = screen.height * SCALE + 2 * my;
  const ctx = out.getContext("2d");
  if (!ctx) return;
  // the glass is the colour of an unlit screen pixel, the theme's --screen-off
  const off = getComputedStyle(document.documentElement).getPropertyValue("--screen-off").trim();
  ctx.fillStyle = off || "#000000";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(screen, mx, my, screen.width * SCALE, screen.height * SCALE);
  out.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `grey-area-${stamp(new Date())}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, "image/png");
}
