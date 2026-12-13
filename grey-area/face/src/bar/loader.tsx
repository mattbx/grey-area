// loader.tsx - draws the loader (src/loader.ts): the page dimmed and blurred, a small card in
// the middle with the animation's screen (loader-anim.ts, 128 x 40 at 2x in the LED colour),
// then an optional footer: the label, shimmering, and an optional Cancel. While it shows,
// clicks stop at the dimmed layer, and keys stop before the face (face.ts) gets them.
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ShimmeringText } from "@animate-ui/react/primitives/texts/shimmering";
import { Button } from "@/components/ui/button";
import { H, W, makeAnim } from "@/loader-anim";
import { cancelLoader, onLoader, type Loader as LoaderState } from "@/loader";

const slow = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function Screen({ anim }: { anim: LoaderState["anim"] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    const g = cv?.getContext("2d");
    if (!cv || !g) return;
    const led = getComputedStyle(cv).getPropertyValue("--led").trim() || "#fff";
    const buf = new Float32Array(W * H);
    const step = makeAnim(anim ?? "signal");
    const reduce = slow();
    let last = performance.now();
    let acc = 0;
    let raf = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      acc += dt;
      // reduced motion: four steps a second, not sixty
      if (!reduce || acc > 0.25) {
        step(buf, reduce ? acc : dt);
        acc = 0;
        g.clearRect(0, 0, W, H);
        g.fillStyle = led;
        for (let i = 0; i < buf.length; i++) {
          const l = Math.round(buf[i]);
          if (!l) continue;
          g.globalAlpha = l / 15;
          g.fillRect(i % W, (i / W) | 0, 1, 1);
        }
        g.globalAlpha = 1;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [anim]);
  return (
    <canvas
      ref={ref}
      width={W}
      height={H}
      aria-hidden
      className="block h-20 w-64 rounded-sm bg-(--screen-off) [image-rendering:pixelated]"
    />
  );
}

export function Loader() {
  const [l, setL] = useState<LoaderState | null>(null);
  useEffect(() => onLoader(setL), []);

  // keys: none reach the page while it shows; Escape cancels when it can
  useEffect(() => {
    if (!l) return;
    const stop = (e: KeyboardEvent) => {
      if (e.type === "keydown" && e.key === "Escape") cancelLoader();
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("[data-slot=loader]") && e.key !== "Escape") return; // Tab and Enter on Cancel
      e.stopImmediatePropagation();
      e.preventDefault();
    };
    window.addEventListener("keydown", stop, true);
    window.addEventListener("keyup", stop, true);
    (document.activeElement as HTMLElement | null)?.blur?.();
    return () => {
      window.removeEventListener("keydown", stop, true);
      window.removeEventListener("keyup", stop, true);
    };
  }, [l]);

  return (
    <AnimatePresence>
      {l && (
        <motion.div
          key="loader"
          data-slot="loader"
          role="status"
          aria-live="polite"
          aria-label={l.label || "Loading"}
          className="fixed inset-0 z-[100] grid place-items-center bg-black/55 supports-backdrop-filter:backdrop-blur-xs"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="rounded-lg bg-popover p-2.5 shadow-md">
            <Screen key={l.id} anim={l.anim} />
            {(l.label || l.cancel) && (
              <div className="mt-2 flex min-h-7 items-center gap-2">
                {l.label && (
                  <ShimmeringText
                    key={l.label}
                    text={l.label}
                    className="pl-0.5 text-sm"
                    color="var(--muted-foreground)"
                    shimmeringColor="var(--foreground)"
                  />
                )}
                {l.cancel && (
                  <Button variant="ghost" size="sm" className="ml-auto" onClick={cancelLoader}>
                    Cancel
                  </Button>
                )}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
