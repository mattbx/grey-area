// screenshot.ts - saves what the screen shows as a PNG, scaled up with square pixels.

const SCALE = 4; // 128 x 64 becomes 512 x 256

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function saveScreenshot(screen: HTMLCanvasElement) {
  const out = document.createElement("canvas");
  out.width = screen.width * SCALE;
  out.height = screen.height * SCALE;
  const ctx = out.getContext("2d");
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(screen, 0, 0, out.width, out.height);
  out.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `grey-area-${stamp(new Date())}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, "image/png");
}
