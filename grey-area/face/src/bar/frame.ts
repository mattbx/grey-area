// frame.ts - what a screenshot or recording shows round the screen, and how big. Two choices:
// - screen: the screen scaled up with square pixels, inside a black margin as wide as the glass
//   round it on the device (skin.json's glass), so the content doesn't sit hard against the edge
// - device: the whole norns as the page draws it (its art, in the theme's colours), with the
//   screen in it at the same scale. Not the page's light cues (held keys, turning knobs, the
//   screen's spill on the panel): a real norns has none of those.
// Either way each screen pixel becomes SCALE x SCALE, so the screen is the same size in both.

import { deviceArt, screenGlass } from "@/face";
import { deviceLayout, screenLayout, SCALE, type FrameKind, type Size } from "./frame-size";

export { SCALE, type FrameKind } from "./frame-size";

/** a picture's layout: its size, where the screen goes in it, and what is behind the screen */
export interface Layout extends Size {
  /** the norns' art at this size (device), drawn over `bg` */
  art: HTMLCanvasElement | null;
  /** behind everything: the glass colour (screen), the page's background (device), or
   * transparent (a device screenshot, so the PNG has the norns' own outline) */
  bg: string;
}

const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** the glass is the colour of an unlit screen pixel, the theme's --screen-off */
export function glassColour(): string {
  return token("--screen-off") || "#000000";
}

/** the art as a picture: a copy of its SVG with each shape's theme colours written into it (the
 * page's stylesheet doesn't reach an SVG drawn as an image), drawn at w x h */
async function rasterArt(svg: SVGSVGElement, w: number, h: number): Promise<HTMLCanvasElement> {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const from = [svg, ...svg.querySelectorAll("*")];
  const to = [copy, ...copy.querySelectorAll("*")];
  from.forEach((el, i) => {
    const cs = getComputedStyle(el);
    const st = (to[i] as SVGElement).style;
    for (const p of ["fill", "stroke", "stroke-width", "opacity", "fill-opacity", "stroke-opacity"]) {
      st.setProperty(p, cs.getPropertyValue(p));
    }
  });
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", String(w));
  copy.setAttribute("height", String(h));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d")?.drawImage(img, 0, 0, w, h);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** the layout for a picture of this kind now. A device picture falls back to the screen one
 * while the skin hasn't loaded, or has no art to draw. */
export async function layout(kind: FrameKind, transparent = false): Promise<Layout> {
  const a = deviceArt();
  if (kind === "device" && a) {
    const l = deviceLayout(a);
    return { ...l, art: await rasterArt(a.svg, l.w, l.h), bg: transparent ? "" : token("--page-bg") || "#000000" };
  }
  return { ...screenLayout(screenGlass()), art: null, bg: glassColour() };
}

/** draws everything but the screen: the background and the art */
export function drawBackground(out: HTMLCanvasElement, l: Layout) {
  const ctx = out.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, out.width, out.height);
  if (l.bg) {
    ctx.fillStyle = l.bg;
    ctx.fillRect(0, 0, out.width, out.height);
  }
  if (l.art) ctx.drawImage(l.art, 0, 0);
}

/** draws the screen into its place, scaled up with square pixels */
export function drawScreen(out: HTMLCanvasElement, screen: HTMLCanvasElement, l: Layout) {
  const ctx = out.getContext("2d");
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(screen, l.ox, l.oy, screen.width * SCALE, screen.height * SCALE);
}

/** a canvas of the layout's size with the background drawn */
export function canvasFor(l: Layout): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = l.w;
  c.height = l.h;
  drawBackground(c, l);
  return c;
}

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** hands the browser a file to save, named grey-area-<date>-<time>.<ext> */
export function download(blob: Blob, ext: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `grey-area-${stamp(new Date())}.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
