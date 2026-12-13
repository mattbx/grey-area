// loader-anim.ts - the loader's little screen: 128 x 40 pixels at norns' 16 levels (0-15),
// drawn by loader.tsx at 2x in the LED colour. Pure: each animation fills a level buffer one
// step at a time, so tests can run it without a canvas.
//   bounce - three pixel balls hop along a dotted floor, out of step, with short trails
//   signal - two jacks and a sagging cable, a pulse running A to B and back; the far jack
//            flashes when it lands (the default: starting norns B)
//   wave   - a scrolling sine that drifts in pitch and depth, older columns dimmer

export const W = 128;
export const H = 40;
export const ANIMS = ["bounce", "signal", "wave"] as const;
export type Anim = (typeof ANIMS)[number];
export type Step = (buf: Float32Array, dt: number) => void;

const px = (b: Float32Array, x: number, y: number, l: number) => {
  x |= 0;
  y |= 0;
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = y * W + x;
  if (l > b[i]) b[i] = l;
};
const set = (b: Float32Array, x: number, y: number, l: number) => {
  x |= 0;
  y |= 0;
  if (x >= 0 && y >= 0 && x < W && y < H) b[y * W + x] = l;
};
const dot = (b: Float32Array, x: number, y: number, s: number, l: number) => {
  for (let i = 0; i < s; i++) for (let j = 0; j < s; j++) px(b, x + i, y + j, l);
};
// every pixel a little darker each step, which leaves the trails
const fade = (b: Float32Array, k: number) => {
  for (let i = 0; i < b.length; i++) b[i] = Math.max(0, b[i] - k);
};

const GRAVITY = 300; // pixels / s^2
const BALL = 3;
function bounce(): Step {
  const balls = [0.8, 0.55, 1].map((k, i) => ({ x: -i * 30, y: H - 2 - BALL, vy: 0, k }));
  return (b, dt) => {
    fade(b, 2.2);
    for (let x = 0; x < W; x += 2) px(b, x, H - 2, 2); // the floor
    const floor = H - 2 - BALL;
    const room = floor - 2;
    for (const ball of balls) {
      ball.vy += GRAVITY * dt;
      ball.y += ball.vy * dt;
      ball.x += 38 * dt;
      // back off the floor at the speed that reaches this ball's share of the room
      if (ball.y > floor) {
        ball.y = floor;
        ball.vy = -Math.sqrt(2 * GRAVITY * room * ball.k);
      }
      if (ball.x > W + 4) ball.x -= W + 40;
      dot(b, ball.x, ball.y, BALL, 15);
    }
  };
}

export const JACK_Y = 8;
const A = { x: 12, y: JACK_Y };
const B = { x: 116, y: JACK_Y };
const SAG = H - 3 - (JACK_Y + 4);
// a point on the cable, t from 0 (A) to 1 (B): straight across, dropped by a parabola
export const cableAt = (t: number): [number, number] => [A.x + (B.x - A.x) * t, JACK_Y + 4 + 4 * SAG * t * (1 - t)];
function signal(): Step {
  let s = 0;
  return (b, dt) => {
    fade(b, 1.6);
    for (let t = 0; t <= 1; t += 1 / 200) {
      const [x, y] = cableAt(t);
      px(b, x, y, 3);
    }
    for (const j of [A, B]) {
      dot(b, j.x - 3, j.y - 3, 7, 6);
      for (let i = -1; i < 2; i++) for (let k = -1; k < 2; k++) set(b, j.x + i, j.y + k, 0); // the hole
    }
    s += dt * 0.55;
    const p = s % 2;
    const t = p < 1 ? p : 2 - p;
    const e = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t); // ease in and out of each jack
    const [x, y] = cableAt(e);
    dot(b, x - 1, y - 1, 3, 15);
    if (p % 1 > 0.97) {
      const j = p < 1 ? B : A;
      dot(b, j.x - 3, j.y - 3, 7, 12);
    }
  };
}

function wave(): Step {
  let ph = 0;
  let tm = 0;
  return (b, dt) => {
    b.fill(0);
    tm += dt;
    ph += dt * 3.2;
    const mid = H / 2;
    const room = H / 2 - 3;
    const f = 0.06 + 0.03 * Math.sin(tm * 0.7);
    const amp = room * (0.55 + 0.45 * Math.sin(tm * 1.1));
    let py = -1;
    for (let x = 0; x < W; x++) {
      const y = Math.round(mid + amp * Math.sin(x * f - ph) * Math.sin((x / W) * Math.PI));
      const l = 2 + 13 * (x / W);
      if (py < 0) px(b, x, y, l);
      else for (let k = Math.min(py, y); k <= Math.max(py, y); k++) px(b, x, k, l);
      py = y;
    }
  };
}

export function makeAnim(kind: Anim): Step {
  return kind === "bounce" ? bounce() : kind === "wave" ? wave() : signal();
}
