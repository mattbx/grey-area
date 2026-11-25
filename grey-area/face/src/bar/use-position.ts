// use-position.ts - where the control bar floats. Top right until it is dragged by its grip;
// then where it was left, remembered in this browser and kept inside the window. A double
// click on the grip puts it back.
import { useCallback, useEffect, useRef, useState } from "react";

const STORE = "ga-bar-position";

type Pos = { x: number; y: number } | null;

function load(): Pos {
  try {
    const p = JSON.parse(localStorage.getItem(STORE) || "null");
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
  } catch {
    return null;
  }
}

function save(p: Pos) {
  try {
    if (p) localStorage.setItem(STORE, JSON.stringify(p));
    else localStorage.removeItem(STORE);
  } catch {
    /* a private window */
  }
}

/** keeps the bar's whole box inside the window */
function clamp(p: { x: number; y: number }, el: HTMLElement | null) {
  const w = el?.offsetWidth ?? 0;
  const h = el?.offsetHeight ?? 0;
  return {
    x: Math.min(Math.max(0, p.x), Math.max(0, window.innerWidth - w)),
    y: Math.min(Math.max(0, p.y), Math.max(0, window.innerHeight - h)),
  };
}

export function usePosition() {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Pos>(load);
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null);

  // a smaller window, a saved place from a bigger one, or the bar growing as its buttons
  // appear: pull it back inside
  useEffect(() => {
    const fit = () => setPos((p) => (p ? clamp(p, ref.current) : p));
    fit();
    window.addEventListener("resize", fit);
    const grew = new ResizeObserver(fit);
    if (ref.current) grew.observe(ref.current);
    return () => {
      window.removeEventListener("resize", fit);
      grew.disconnect();
    };
  }, []);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, dx: e.clientX - box.left, dy: e.clientY - box.top };
  }, []);
  const onPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    setPos(clamp({ x: e.clientX - d.dx, y: e.clientY - d.dy }, ref.current));
  }, []);
  const onPointerUp = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    drag.current = null;
    setPos((p) => {
      save(p);
      return p;
    });
  }, []);
  const reset = useCallback(() => {
    save(null);
    setPos(null);
  }, []);

  return {
    ref,
    /** null: the default place, top right */
    pos,
    grip: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onDoubleClick: reset },
  };
}
