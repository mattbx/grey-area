// patchbay.ts - the page's one model of what is wired to what: the devices, their jacks (ports)
// and the cables between them. Sums only, no page: the canvas, the cable layer and drag to patch
// all read it, and it is tested on its own (patchbay.test.ts).
//
// The face server holds the truth: the audio patch (settings/patch, grey-area/run patch) and
// which norns owns the grid and the arc (settings/devices.json, grey-area/run grid|arc a|b).
// build() turns what the server says into devices and cables. A change made on the page goes
// through move(), plug() or unplug(), which answer with the one request to send the server (or
// why not); the page redraws when the server reports the change, never before, so a cable is
// only ever drawn where something is really wired.
//
// The patches are the four of tabletop/patch.sh, and the cables here are its wires:
//   separate      Mac in > a, a > Mac out, b > Mac out
//   a-into-b      Mac in > a, a > b,       b > Mac out
//   b-into-a      Mac in > a, b > a,       a > Mac out
//   a-into-b-dry  Mac in > a, a > b,       a > Mac out, b > Mac out
// With norns b off, a is wired as stock crone wires it (Mac in > a > Mac out), whatever the
// patch. The Mac's input only ever goes to a, so its cable can't be moved.
//
// MIDI controllers join in phase 2.5 as another kind of cable, wired like the grid.

export const PATCHES = ["separate", "a-into-b", "b-into-a", "a-into-b-dry"] as const;
export type Patch = (typeof PATCHES)[number];
export type Norns = "a" | "b";
export type Carries = "audio" | "grid" | "arc";
export type Side = "top" | "bottom" | "left" | "right";
export type Dir = "in" | "out";
export type DeviceKind = "norns" | "grid" | "arc" | "mac-in" | "mac-out";

/** a jack: the side of its device it sits on, what it carries and which way */
export type Port = { id: string; device: string; carries: Carries; dir: Dir; side: Side };
/** fixed: drawn at the canvas edge, can't be moved (the Mac's input and output) */
export type Device = { id: string; kind: DeviceKind; fixed: boolean; ports: Port[] };
/** always from an out jack to an in jack; the id is "<from>><to>" */
export type Cable = { id: string; from: string; to: string; carries: Carries };
export type Bay = { devices: Device[]; ports: Record<string, Port>; cables: Cable[] };

/** what the face server says: /api/info's "b" and "patch", and the grid's and arc's owners
 * from their streams (null while that device is off) */
export type ServerState = { b: boolean; patch: string | null; grid: Norns | null; arc: Norns | null };

/** what to ask the server for: POST /api/patch?name= or POST /api/assign?kind=&to= */
export type Request = { kind: "patch"; name: Patch } | { kind: "assign"; device: "grid" | "arc"; owner: Norns };
/** why a change can't be made (the page names it; the cable springs back):
 *   missing    a jack or cable that isn't on the canvas
 *   carries    audio into a grid jack, or the like
 *   direction  out to out, or in to in
 *   loop       a device into itself
 *   no-patch   audio wiring that none of the four patches makes
 *   fixed      a cable that is always there (the Mac's input, the grid's and arc's leads) */
export type Refusal = "missing" | "carries" | "direction" | "loop" | "no-patch" | "fixed";
export type Answer = { ok: true; request: Request | null } | { ok: false; why: Refusal };

const norns = (n: Norns) => `norns-${n}`;
const port = (device: string, name: string, carries: Carries, dir: Dir, side: Side): Port =>
  ({ id: `${device}.${name}`, device, carries, dir, side });
const cable = (from: string, to: string, carries: Carries): Cable => ({ id: `${from}>${to}`, from, to, carries });

export const MAC_IN = "mac-in.out";
export const MAC_OUT = "mac-out.in";
const IN = (n: Norns) => `${norns(n)}.in`;
const OUT = (n: Norns) => `${norns(n)}.out`;

/** the patch kept on the server, or separate (patch.sh does the same with a name it doesn't know) */
export function patchName(p: string | null | undefined): Patch {
  return (PATCHES as readonly string[]).includes(p ?? "") ? (p as Patch) : "separate";
}

/** a patch's audio cables, as patch.sh wires them; with b off, a's stock wiring */
export function audioCables(patch: Patch, b: boolean): Cable[] {
  const wires: [string, string][] = [[MAC_IN, IN("a")]];
  if (!b) wires.push([OUT("a"), MAC_OUT]);
  else {
    const aOut = patch !== "a-into-b", bOut = patch !== "b-into-a";
    if (patch === "a-into-b" || patch === "a-into-b-dry") wires.push([OUT("a"), IN("b")]);
    if (patch === "b-into-a") wires.push([OUT("b"), IN("a")]);
    if (aOut) wires.push([OUT("a"), MAC_OUT]);
    if (bOut) wires.push([OUT("b"), MAC_OUT]);
  }
  return wires.map(([f, t]) => cable(f, t, "audio"));
}

function nornsDevice(n: Norns): Device {
  const id = norns(n);
  // in and out on the top edge, as the shield's tabs; the grid's and arc's leads underneath
  return { id, kind: "norns", fixed: false, ports: [
    port(id, "in", "audio", "in", "top"), port(id, "out", "audio", "out", "top"),
    port(id, "grid", "grid", "in", "bottom"), port(id, "arc", "arc", "in", "bottom"),
  ] };
}

/** the devices on the canvas and the cables between them, from what the server says */
export function build(s: ServerState): Bay {
  const devices: Device[] = [
    { id: "mac-in", kind: "mac-in", fixed: true, ports: [port("mac-in", "out", "audio", "out", "right")] },
    nornsDevice("a"),
  ];
  if (s.b) devices.push(nornsDevice("b"));
  const cables = audioCables(patchName(s.patch), s.b);
  for (const kind of ["grid", "arc"] as const) {
    const owner = s[kind];
    if (owner === null) continue;
    devices.push({ id: kind, kind, fixed: false, ports: [port(kind, "out", kind, "out", "top")] });
    // owned by b while b is off: nothing to plug into, so the lead hangs loose (no cable)
    if (owner === "a" || s.b) cables.push(cable(`${kind}.out`, `${norns(owner)}.${kind}`, kind));
  }
  devices.push({ id: "mac-out", kind: "mac-out", fixed: true, ports: [port("mac-out", "in", "audio", "in", "left")] });
  const ports: Record<string, Port> = {};
  for (const d of devices) for (const p of d.ports) ports[p.id] = p;
  return { devices, ports, cables };
}

/** whether two jacks may take a cable, and which way round it goes */
function check(bay: Bay, a: string, b: string): { ok: true; from: Port; to: Port } | { ok: false; why: Refusal } {
  const p = bay.ports[a], q = bay.ports[b];
  if (!p || !q) return { ok: false, why: "missing" };
  if (p.carries !== q.carries) return { ok: false, why: "carries" };
  if (p.dir === q.dir) return { ok: false, why: "direction" };
  if (p.device === q.device) return { ok: false, why: "loop" };
  return p.dir === "out" ? { ok: true, from: p, to: q } : { ok: true, from: q, to: p };
}

const key = (cs: Cable[]) => cs.filter((c) => c.carries === "audio").map((c) => c.id).sort().join(" ");
/** the patch whose audio cables are exactly these, if one is */
function patchFor(cables: Cable[]): Patch | null {
  const want = key(cables);
  return PATCHES.find((p) => key(audioCables(p, true)) === want) ?? null;
}

/** the request for one lead (grid or arc) plugged into a norns */
function assign(s: ServerState, kind: "grid" | "arc", to: Port): Answer {
  const owner: Norns = to.device === norns("b") ? "b" : "a";
  return { ok: true, request: s[kind] === owner ? null : { kind: "assign", device: kind, owner } };
}

/** the audio cables with one taken out and/or one put in, as a patch (or no-patch) */
function rewire(s: ServerState, bay: Bay, out: Cable | null, add: Cable | null): Answer {
  const next = bay.cables.filter((c) => c.carries === "audio" && c.id !== out?.id);
  if (add && !next.some((c) => c.id === add.id)) next.push(add);
  if (!next.some((c) => c.id === `${MAC_IN}>${IN("a")}`)) return { ok: false, why: "fixed" };
  const p = patchFor(next);
  if (!p) return { ok: false, why: "no-patch" };
  return { ok: true, request: s.b && p === patchName(s.patch) ? null : { kind: "patch", name: p } };
}

/** pick up one end of a cable and drop it on another jack: the other end stays where it is.
 * Lands only where a patch wires exactly that, so the cable goes where it was dropped or back
 * where it was (moving a > Mac out onto b's input from separate gives a-into-b). */
export function move(s: ServerState, cableId: string, end: "from" | "to", portId: string): Answer {
  const bay = build(s);
  const c = bay.cables.find((x) => x.id === cableId);
  if (!c) return { ok: false, why: "missing" };
  const keep = end === "from" ? c.to : c.from;
  const ch = check(bay, keep, portId);
  if (!ch.ok) return ch;
  const next = cable(ch.from.id, ch.to.id, ch.from.carries);
  if (next.id === c.id) return { ok: true, request: null };
  if (c.carries !== "audio") {
    // a grid's or arc's lead moves between norns only at the norns end
    if (end === "from") return { ok: false, why: "fixed" };
    return assign(s, c.carries, ch.to);
  }
  return rewire(s, bay, c, next);
}

/** a new cable between two jacks (an out jack can feed more than one: a heard dry beside b) */
export function plug(s: ServerState, a: string, b: string): Answer {
  const bay = build(s);
  const ch = check(bay, a, b);
  if (!ch.ok) return ch;
  if (ch.from.carries !== "audio") return assign(s, ch.from.carries, ch.to);
  return rewire(s, bay, null, cable(ch.from.id, ch.to.id, "audio"));
}

/** pull a cable out. Audio falls back to the nearest patch without it that adds no new crossing
 * between the norns (a > b out of a-into-b gives separate; a > Mac out of a-into-b-dry gives
 * a-into-b). One that would leave a norns unheard, the Mac's input and the grid's and arc's
 * leads stay: there is always one norns they belong to. */
export function unplug(s: ServerState, cableId: string): Answer {
  const bay = build(s);
  const c = bay.cables.find((x) => x.id === cableId);
  if (!c) return { ok: false, why: "missing" };
  if (c.carries !== "audio" || !s.b) return { ok: false, why: "fixed" };
  const now = bay.cables.filter((x) => x.carries === "audio");
  const crossing = (cs: Cable[]) => cs.filter((x) => x.from.startsWith("norns-") && x.to.startsWith("norns-")).map((x) => x.id);
  const nowCross = crossing(now);
  const ids = new Set(now.map((x) => x.id));
  let best: Patch | null = null, bestDiff = Infinity;
  for (const p of PATCHES) {
    const cs = audioCables(p, true);
    if (cs.some((x) => x.id === c.id)) continue;
    if (!crossing(cs).every((id) => nowCross.includes(id))) continue;
    const diff = cs.filter((x) => !ids.has(x.id)).length + now.filter((x) => !cs.some((y) => y.id === x.id)).length;
    if (diff < bestDiff) { best = p; bestDiff = diff; }
  }
  if (!best) return { ok: false, why: "fixed" };
  return { ok: true, request: { kind: "patch", name: best } };
}
