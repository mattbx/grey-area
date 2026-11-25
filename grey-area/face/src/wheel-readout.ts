// wheel-readout.ts - with ?wheel=1 in the page's address, a corner readout of the last scroll
// events over the arc: what the browser sent and what the fine control made of it. It is for
// tuning wheel-accel.ts's SLOW and FAST from a real trackpad and mouse, not for everyday use.

import { FAST, SLOW } from "./wheel-accel";

export interface WheelRow {
  mode: number; // deltaMode: 0 pixels, 1 lines, 2 pages
  deltaY: number; // as the browser sent it
  dt: number; // ms since the last event over the arc
  speed: number; // px/s, after this event
  gain: number; // the fine control's gain, Alt included
  ticks: number; // the turn this event added (fractions carry over)
}

const ROWS = 18;
const fmt = (v: number, w: number, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : "-").padStart(w);

/** the readout's add-a-row function, or null when the page has no ?wheel */
export function wheelReadout(): ((r: WheelRow) => void) | null {
  if (!new URLSearchParams(location.search).has("wheel")) return null;
  const el = document.createElement("pre");
  el.setAttribute("aria-hidden", "true");
  Object.assign(el.style, {
    position: "fixed",
    left: "8px",
    bottom: "8px",
    zIndex: "60",
    margin: "0",
    padding: "8px 10px",
    font: "11px/1.35 ui-monospace, Menlo, monospace",
    color: "#d4d4d8",
    background: "rgba(17, 17, 19, 0.92)",
    border: "1px solid #2c2c30",
    borderRadius: "6px",
    pointerEvents: "none",
    whiteSpace: "pre",
  });
  document.body.append(el);
  const head = `arc scroll (SLOW ${SLOW}, FAST ${FAST} px/s)\nmode  deltaY    dt   px/s  gain  ticks`;
  const rows: string[] = [];
  el.textContent = `${head}\n(scroll over a ring)`;
  return (r) => {
    rows.push(
      `${fmt(r.mode, 4)}  ${fmt(r.deltaY, 6, 1)}  ${fmt(r.dt, 4)}  ${fmt(r.speed, 5)}  ${fmt(r.gain, 4, 2)}  ${fmt(r.ticks, 5, 1)}`,
    );
    if (rows.length > ROWS) rows.shift();
    el.textContent = `${head}\n${rows.join("\n")}`;
  };
}
