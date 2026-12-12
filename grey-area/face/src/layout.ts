// layout.ts - where the norns, the grid and the arc sit on the page: the sums only, no page.
// devices.ts measures the page, calls fit() and moves the blocks; these are kept apart so the
// sums can be tested with numbers worked out by hand (layout.test.ts).
//
// Every device has a natural width (the largest it is drawn: norns and the grid 128 are 760 px)
// and a fixed shape (height / width). All of them are scaled by one factor, so they keep their
// sizes relative to each other, and two arrangements are tried:
//   column - one above the other, each centred (the page as it always was)
//   split  - the first device on the left, the rest stacked in a column on its right
// On wide windows the one that shows the devices bigger wins, sized so it all fits the window's
// height; on narrow ones it is always the column, and the page scrolls.
//
// The order is a list of device ids, saved in this browser (devices.ts) beside the places
// devices have been moved to (places.ts). This is the Arrange layout: the one a fresh page
// starts with, and the one the page goes back to when the places are forgotten.

export type Box = { id: string; w: number; ratio: number };
export type Area = { x: number; y: number; w: number; h: number };
export type Rect = { x: number; y: number; w: number; h: number };
export type Fit = { mode: "column" | "split"; scale: number; rects: Record<string, Rect>; h: number };
export type FitOptions = { gap: number; fitHeight: boolean; minScale: number };

/** "norns" is norns A's block (the one norns); "norns-b" is B's, there while two norns run;
 * "twister" and "keys" are MIDI controllers, drawn only for now (midi-devices.ts) */
export const DEVICES = ["norns", "norns-b", "grid", "arc", "twister", "keys"] as const;
export type DeviceId = (typeof DEVICES)[number];
/** how the page names each device in running text (the handles, what a screen reader hears);
 * norns A is "norns A" while B is on (deviceName) */
export const DEVICE_NAMES: Record<DeviceId, string> = {
  norns: "norns",
  "norns-b": "norns B",
  grid: "grid",
  arc: "arc",
  twister: "Twister",
  keys: "keyboard",
};
export const deviceName = (id: DeviceId, two: boolean) => (id === "norns" && two ? "norns A" : DEVICE_NAMES[id]);

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** one above the other, each centred across, all scaled by one factor: as big as the width allows,
 * and (fitHeight) small enough that the whole column fits the height, or (not fitHeight) that
 * each device fits it on its own, the page scrolling between them. Never below minScale unless
 * the width needs it. */
export function fitColumn(boxes: Box[], area: Area, { gap, fitHeight, minScale }: FitOptions): Fit {
  const heights = boxes.map((b) => b.w * b.ratio);
  const byWidth = area.w / Math.max(...boxes.map((b) => b.w));
  const byHeight = fitHeight
    ? (area.h - gap * (boxes.length - 1)) / sum(heights)
    : area.h / Math.max(...heights);
  const scale = Math.min(1, byWidth, Math.max(minScale, byHeight));
  const total = sum(heights) * scale + gap * (boxes.length - 1);
  // centred in the height it fits, else from the top (and on a narrow window, always from the
  // top: what follows on the page comes straight after)
  let y = area.y + (fitHeight ? Math.max(0, (area.h - total) / 2) : 0);
  const rects: Record<string, Rect> = {};
  for (const b of boxes) {
    const w = b.w * scale, h = w * b.ratio;
    rects[b.id] = { x: area.x + (area.w - w) / 2, y, w, h };
    y += h + gap;
  }
  return { mode: "column", scale, rects, h: total };
}

/** the first device on the left, the others stacked on its right, each centred in its
 * column, the two columns centred on the same middle line. Scaled as big as fits both the
 * width and the height. */
export function fitSplit(boxes: Box[], area: Area, { gap }: FitOptions): Fit {
  const [left, ...right] = boxes;
  const rightW = Math.max(...right.map((b) => b.w));
  const rightH = sum(right.map((b) => b.w * b.ratio));
  const scale = Math.min(
    1,
    (area.w - gap) / (left.w + rightW),
    area.h / (left.w * left.ratio),
    (area.h - gap * (right.length - 1)) / rightH,
  );
  const lw = left.w * scale, lh = lw * left.ratio, cw = rightW * scale;
  const x0 = area.x + (area.w - (lw + gap + cw)) / 2;
  const rects: Record<string, Rect> = {};
  rects[left.id] = { x: x0, y: area.y + (area.h - lh) / 2, w: lw, h: lh };
  const stack = rightH * scale + gap * (right.length - 1);
  let y = area.y + (area.h - stack) / 2;
  for (const b of right) {
    const w = b.w * scale, h = w * b.ratio;
    rects[b.id] = { x: x0 + lw + gap + (cw - w) / 2, y, w, h };
    y += h + gap;
  }
  return { mode: "split", scale, rects, h: Math.max(lh, stack) };
}

/** the arrangement for these devices, in this order: the split only when the height is fitted
 * and it draws them bigger than the column does */
export function fit(boxes: Box[], area: Area, opts: FitOptions): Fit {
  if (!boxes.length) return { mode: "column", scale: 1, rects: {}, h: 0 };
  const column = fitColumn(boxes, area, opts);
  if (!opts.fitHeight || boxes.length < 2) return column;
  const split = fitSplit(boxes, area, opts);
  return split.scale > column.scale + 1e-9 ? split : column;
}

/** `order` with `id` moved to index `to` (clamped to the list) */
export function moveTo<T>(order: readonly T[], id: T, to: number): T[] {
  const rest = order.filter((x) => x !== id);
  const at = Math.max(0, Math.min(rest.length, to));
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

/** a saved order made safe: known ids only, each once, any missing ones added at the end in
 * their usual place (norns, grid, arc), except norns B, which goes straight after norns A (an
 * order saved before two norns has none) */
export function cleanOrder(saved: unknown): DeviceId[] {
  const ids = Array.isArray(saved) ? saved : [];
  const out: DeviceId[] = [];
  for (const id of ids) if ((DEVICES as readonly unknown[]).includes(id) && !out.includes(id)) out.push(id);
  for (const id of DEVICES) {
    if (out.includes(id)) continue;
    if (id === "norns-b" && out.includes("norns")) out.splice(out.indexOf("norns") + 1, 0, id);
    else out.push(id);
  }
  return out;
}

/** Two norns faces side by side in the norns block (face.ts, when norns b is on): each face's
 * natural width w and shape (height / width), with gap px between them at natural size. The
 * block is laid out like any device, from its own width and shape; gapPct is the gap as a
 * percentage of the block's width, so it scales with the block. */
export type Pair = { w: number; ratio: number; gapPct: number };
export function pairBox(w: number, ratio: number, gap: number): Pair {
  const total = 2 * w + gap;
  return { w: total, ratio: (w * ratio) / total, gapPct: (gap / total) * 100 };
}
