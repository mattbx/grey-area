// frame-size.ts - the sizes in frame.ts, worked out without a page, so the tests can check them.

import type { DeviceArt } from "@/face";
import { W, H } from "@/light";

/** each screen pixel becomes SCALE x SCALE, in a screenshot or recording of either kind */
export const SCALE = 4;

export type FrameKind = "screen" | "device";

/** a picture's size, and where the screen's top left corner goes in it, in pixels */
export interface Size {
  w: number;
  h: number;
  ox: number;
  oy: number;
}

/** the screen layout's size and margin (pure, for the tests): the glass margin is given in
 * screen pixels, as screenGlass() has it */
export function screenLayout(glass = { x: 0, y: 0 }, w = W, h = H): Size {
  const ox = Math.round(glass.x * SCALE);
  const oy = Math.round(glass.y * SCALE);
  return { w: w * SCALE + 2 * ox, h: h * SCALE + 2 * oy, ox, oy };
}

/** the device layout's size and the screen's place in it (pure, for the tests). The art is
 * scaled so its screen comes out SCALE pixels per screen pixel; the screen's corner is rounded
 * to a whole pixel, so the screen stays sharp (the art moves by under half a pixel) */
export function deviceLayout(a: Pick<DeviceArt, "viewBox" | "screen">): Size {
  const [vx, vy, vw, vh] = a.viewBox;
  const px = (SCALE * W) / a.screen.w; // pixels per skin unit
  return {
    w: Math.round(vw * px),
    h: Math.round(vh * px),
    ox: Math.round((a.screen.x - vx) * px),
    oy: Math.round((a.screen.y - vy) * px),
  };
}

