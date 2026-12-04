// textures.ts - an optional surface texture on the device bodies, such as brushed aluminium.
//
// A texture has no colour of its own: it is a grey pattern centred on mid grey, laid over a
// body's colour in soft-light, so mid grey leaves the colour as it is, lighter grain lightens
// it and darker grain darkens it. So any texture fits any theme, and the theme stays the one
// thing that sets colours. It goes on the bodies only: never on keys, LEDs or the screen.
//
// A theme picks it with tokens (theme.css): --texture names one of the textures below, or
// none (the default, which draws nothing extra); --texture-strength is how strongly it shows,
// 0 to 1; --texture-scale makes its grain coarser (above 1) or finer (below). --norns-texture
// and --norns-texture-strength (and the same for grid and arc) let one device differ, and
// default to the shared ones.
//
// The textures are made here, as small SVG tiles (noise filters), so they need no files and
// stay sharp at any size; the strength is the grain's contrast in the tile. The grid's and
// arc's bodies take one as a second background, blended into their colour and sized in their
// own width so the grain scales with the device (style.css); the norns takes it as a pattern
// over its body, in its own units (norns-art.ts). Read once as the page starts, after the
// theme has loaded, as --screen-pixel is.

/** a texture: how to make its tile, and how big a tile is */
interface Texture {
  /** the tile's SVG, its grain at the given contrast (1 is the noise as it comes) */
  svg(contrast: number): string;
  /** the tile's width as a share of the device's width, at --texture-scale 1 */
  tile: number;
}

/** feTurbulence noise, turned grey (its red channel into all three, opaque) and centred on
 * mid grey with the given contrast */
function noiseTile(w: number, h: number, fx: number, fy: number, octaves: number, contrast: number, seed = 3) {
  const k = contrast;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<filter id="n" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">` +
    `<feTurbulence type="fractalNoise" baseFrequency="${fx} ${fy}" numOctaves="${octaves}" seed="${seed}" stitchTiles="stitch"/>` +
    `<feColorMatrix values="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 0 0 1"/>` +
    `<feComponentTransfer><feFuncR type="linear" slope="${k}" intercept="${0.5 - 0.5 * k}"/>` +
    `<feFuncG type="linear" slope="${k}" intercept="${0.5 - 0.5 * k}"/>` +
    `<feFuncB type="linear" slope="${k}" intercept="${0.5 - 0.5 * k}"/></feComponentTransfer>` +
    `</filter><rect width="100%" height="100%" filter="url(#n)"/></svg>`
  );
}

export const TEXTURES: Record<string, Texture> = {
  // brushed metal: fine lines along the width, long and short, from noise that changes slowly
  // along x and fast along y
  brushed: { svg: (k) => noiseTile(512, 512, 0.0025, 0.45, 3, 1.5 * k), tile: 0.45 },
  // a fine even grain, as bead-blasted or anodised metal
  grain: { svg: (k) => noiseTile(256, 256, 0.75, 0.75, 2, 1.5 * k), tile: 0.2 },
};

const dataUrl = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

/** what the norns art needs to draw a texture: the tile, and its width as a share of the
 * norns' width (square tiles) */
export interface NornsTexture {
  href: string;
  tile: number;
}

function token(style: CSSStyleDeclaration, name: string) {
  return style.getPropertyValue(name).trim();
}

let norns: NornsTexture | null = null;

/** the norns' texture, if its theme has one (read by face.ts as it draws the norns) */
export function nornsTexture(): NornsTexture | null {
  return norns;
}

/** reads the texture tokens and hands each device its tile: the grid and arc as CSS custom
 * properties on :root (--grid-texture-image, --arc-texture-image, their tile sizes), the norns
 * through nornsTexture(). Draws nothing when every texture is none. */
export function applyTextures() {
  const root = document.documentElement;
  const style = getComputedStyle(root);
  const scale = Number(token(style, "--texture-scale")) || 1;
  // the strength is the grain's contrast, built into the tile, so no layer needs an opacity
  const strength = (dev: string) =>
    Math.min(1, Math.max(0, Number(token(style, `--${dev}-texture-strength`)) || 0));
  for (const dev of ["norns", "grid", "arc"]) {
    const name = token(style, `--${dev}-texture`);
    const t = Object.hasOwn(TEXTURES, name) ? TEXTURES[name] : undefined;
    if (!t) {
      if (name && name !== "none") console.error(`grey-area face: there is no texture called ${name}`);
      continue;
    }
    if (dev === "norns") {
      norns = { href: dataUrl(t.svg(strength(dev))), tile: t.tile * scale };
    } else {
      root.style.setProperty(`--${dev}-texture-image`, `url("${dataUrl(t.svg(strength(dev)))}")`);
      // a share of the body's own width (cqw would measure the arc's parent, not the arc)
      root.style.setProperty(`--${dev}-texture-tile`, `${t.tile * scale * 100}% auto`);
    }
  }
}
