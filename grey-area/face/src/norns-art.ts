// norns-art.ts - draws the norns from its skin.json, in the theme's colours.
//
// Every shape on the norns is a rounded rectangle or a circle, so a skin gives their sizes
// as numbers and this draws them; the same numbers place the screen, the hit areas and the
// lights (face.ts, face-lights.ts), so the art and what you click can't drift apart. Each
// shape gets a class naming its part (body, jack, glass, well, rim, cap, bevel), and
// style.css colours each part from the theme's --norns-* tokens (theme.css). Nothing here
// holds a colour.
//
// A skin can still bring its own SVG instead (`art` in skin.json), for art that isn't
// made of these shapes; face.ts then loads that and this isn't used.

/** a rounded rectangle, in the skin's units; `edge` is its outline's width, centred on it */
export interface RectSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  /** corner radius */
  r: number;
  edge?: number;
}

/** a key or a knob, drawn round each control's centre (skin.json controls) */
export interface ControlSpec {
  /** the dark gap in the shell round the control: its outer radius */
  well: number;
  /** the line round the gap's outer edge, drawn inside it: its width */
  rim: number;
  /** the key's or knob's top: its radius */
  cap: number;
  /** the line round the top's edge, drawn inside it: its width */
  bevel: number;
}

/** what a drawn skin gives in skin.json besides the screen and the controls */
export interface NornsArtSpec {
  body: RectSpec;
  /** the jacks along the top edge: one rounded rectangle at each x */
  jacks: { x: number[]; y: number; w: number; h: number; r: number };
  /** the glass round the screen (also the screenshot's margin) */
  glass: RectSpec;
  key: ControlSpec;
  enc: ControlSpec;
}

/** a few lines of small text printed on the body (the shield's name plate): x and y are the
 * first line's baseline start, size the text's height, leading the step between lines */
export interface LabelSpec {
  x: number;
  y: number;
  size: number;
  leading: number;
  lines: string[];
}

export interface Shape {
  tag: "rect" | "circle";
  /** the part it draws, which is also its class, so style.css can colour it */
  part: "body" | "jack" | "glass" | "well" | "rim" | "cap" | "bevel";
  attrs: Record<string, number>;
}

/** a line of width w drawn just inside a circle of radius r: a stroke of half the width,
 * centred half way into the band, covers exactly r - w/2 to r. (The art this replaced was a
 * Figma export, which draws such a line as a stroke of width w centred on r and masks off the
 * outer half; the band is the same.) */
export function insideLine(r: number, w: number): { r: number; "stroke-width": number } {
  return { r: r - w / 4, "stroke-width": w / 2 };
}

function rect(part: Shape["part"], s: RectSpec): Shape {
  // always written, so no edge means no outline rather than the browser's 1-unit default
  const attrs = { x: s.x, y: s.y, width: s.w, height: s.h, rx: s.r, "stroke-width": s.edge ?? 0 };
  return { tag: "rect", part, attrs };
}

/** the shapes in drawing order, bottom first: jacks, body, glass, then each control's well,
 * rim, top and bevel. Pure, so the sums can be tested without a page (norns-art.test.ts). */
export function nornsShapes(
  art: NornsArtSpec,
  controls: Record<string, { cx: number; cy: number }>,
): Shape[] {
  const shapes: Shape[] = [];
  const j = art.jacks;
  for (const x of j.x) shapes.push(rect("jack", { x, y: j.y, w: j.w, h: j.h, r: j.r }));
  shapes.push(rect("body", art.body));
  shapes.push(rect("glass", art.glass));
  for (const [id, c] of Object.entries(controls)) {
    const p = id[0] === "k" ? art.key : art.enc;
    const at = { cx: c.cx, cy: c.cy };
    shapes.push({ tag: "circle", part: "well", attrs: { ...at, r: p.well } });
    shapes.push({ tag: "circle", part: "rim", attrs: { ...at, ...insideLine(p.well, p.rim) } });
    shapes.push({ tag: "circle", part: "cap", attrs: { ...at, r: p.cap } });
    shapes.push({ tag: "circle", part: "bevel", attrs: { ...at, ...insideLine(p.cap, p.bevel) } });
  }
  return shapes;
}

const SVGNS = "http://www.w3.org/2000/svg";

/** the norns as an SVG element filling its box, in the skin's viewBox */
export function drawNorns(
  art: NornsArtSpec,
  controls: Record<string, { cx: number; cy: number }>,
  viewBox: [number, number, number, number],
  label?: LabelSpec,
): SVGSVGElement {
  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("viewBox", viewBox.join(" "));
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "100%");
  svg.setAttribute("class", "norns-art");
  svg.setAttribute("aria-hidden", "true");
  for (const s of nornsShapes(art, controls)) {
    const e = document.createElementNS(SVGNS, s.tag);
    e.setAttribute("class", s.part);
    for (const [k, v] of Object.entries(s.attrs)) e.setAttribute(k, String(v));
    svg.appendChild(e);
  }
  if (label) {
    const t = document.createElementNS(SVGNS, "text");
    t.setAttribute("class", "label");
    t.setAttribute("font-size", String(label.size));
    label.lines.forEach((line, i) => {
      const span = document.createElementNS(SVGNS, "tspan");
      span.setAttribute("x", String(label.x));
      span.setAttribute("y", String(label.y + i * label.leading));
      span.textContent = line;
      t.appendChild(span);
    });
    svg.appendChild(t);
  }
  return svg;
}
