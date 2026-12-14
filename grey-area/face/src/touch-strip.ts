// touch-strip.ts - paints the light under a touch strip (strip-glow.ts has the maths).
//
// A small canvas sits over the strip, inside the device's block, and ignores the pointer, so the
// strip's own SVG shape still takes the touches. It draws only while a finger is down or a trail
// is fading, then clears and stops: nothing runs when the strip is still. The light is the theme's
// --led, read each time a touch starts, so a theme change reaches it.

import { TRAILS, acrossFor, glowColour, glowProfile, trimSamples, type Sample } from "./strip-glow";

const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
/** ?trail=short or long swaps the trail (strip-glow.ts TRAILS), to compare by eye; halfway otherwise */
const pick = new URLSearchParams(location.search).get("trail");
const trail = pick === "short" || pick === "long" ? TRAILS[pick] : TRAILS.mid;

/** the strip's inner rectangle in the drawing's units, and the drawing's size */
export interface StripBox {
  x: number;
  y: number;
  w: number;
  h: number;
  rx: number;
  W: number;
  H: number;
}

/** --led as rgb, whatever colour syntax the theme uses */
function ledRgb(from: Element): [number, number, number] {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const g = c.getContext("2d");
  if (!g) return [255, 255, 255];
  g.fillStyle = getComputedStyle(from).getPropertyValue("--led").trim() || "#fff";
  g.fillRect(0, 0, 1, 1);
  const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
  return [r, gr, b];
}

export function touchGlow(svg: SVGSVGElement, box: StripBox) {
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let led: [number, number, number] = [255, 255, 255];
  const samples: Sample[] = [];
  let held = false;
  let frame = 0;

  const ensure = () => {
    const host = svg.parentElement;
    if (!host) return false;
    if (!canvas || canvas.parentElement !== host) {
      canvas = document.createElement("canvas");
      canvas.className = "strip-glow";
      canvas.setAttribute("aria-hidden", "true");
      Object.assign(canvas.style, {
        left: `${(box.x / box.W) * 100}%`,
        top: `${(box.y / box.H) * 100}%`,
        width: `${(box.w / box.W) * 100}%`,
        height: `${(box.h / box.H) * 100}%`,
        borderRadius: `${(box.rx / box.w) * 100}% / ${(box.rx / box.h) * 100}%`,
      });
      host.appendChild(canvas);
      ctx = canvas.getContext("2d");
    }
    // backing store at the size the strip shows now (the canvas zooms with the page)
    const unit = svg.getBoundingClientRect().width / box.W;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const w = Math.max(1, Math.round(box.w * unit * dpr)), h = Math.max(1, Math.round(box.h * unit * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return !!ctx;
  };

  const shape = () => (reduced.matches ? { ...trail, tau: 1 } : trail);

  const paint = () => {
    frame = 0;
    if (!canvas || !ctx) return;
    const now = performance.now();
    const sh = shape();
    trimSamples(samples, now, sh);
    const { width: cw, height: ch } = canvas;
    const fresh = new Float32Array(ch);
    const rows = glowProfile(samples, now, box.h, ch, held, sh, fresh);
    let peak = 0;
    for (const v of rows) peak = Math.max(peak, v);
    if (peak * 255 < 1 && !held) {
      ctx.clearRect(0, 0, cw, ch);
      samples.length = 0;
      return; // dark again: stop
    }
    const u = Float32Array.from({ length: cw }, (_, c) => (2 * (c + 0.5)) / cw - 1); // -1..1 across
    const img = ctx.createImageData(cw, ch);
    const d = img.data;
    for (let r = 0; r < ch; r++) {
      const v = rows[r];
      if (v * 255 < 0.5) continue;
      for (let c = 0; c < cw; c++) {
        const [R, G, B, A] = glowColour(led, v * acrossFor(sh, fresh[r], u[c]));
        const i = (r * cw + c) * 4;
        d[i] = R;
        d[i + 1] = G;
        d[i + 2] = B;
        d[i + 3] = A * 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    frame = requestAnimationFrame(paint);
  };

  const kick = () => {
    if (!frame) frame = requestAnimationFrame(paint);
  };

  return {
    /** a finger down at y, in strip units from the top */
    press(y: number) {
      if (!ensure()) return;
      led = ledRgb(svg);
      held = true;
      samples.push({ y, t: performance.now() });
      kick();
    },
    move(y: number) {
      if (!held) return;
      samples.push({ y, t: performance.now() });
      kick();
    },
    release() {
      if (!held) return;
      held = false;
      const last = samples[samples.length - 1];
      if (last) samples.push({ y: last.y, t: performance.now() }); // the light under the finger fades from now
      if (reduced.matches) samples.length = 0;
      kick();
    },
  };
}
