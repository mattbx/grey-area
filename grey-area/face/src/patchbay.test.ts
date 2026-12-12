// patchbay.test.ts - the model against the wiring tabletop/patch.sh makes, written out by hand
// from its table (patch.sh, "case $(kept)"), and every change the page can ask for.
import { describe, expect, it } from "vitest";
import { build, move, patchName, plug, unplug, PATCHES, type ServerState } from "./patchbay";

const ON = (patch: string, extra: Partial<ServerState> = {}): ServerState =>
  ({ b: true, patch, grid: null, arc: null, ...extra });
const ids = (s: ServerState) => build(s).cables.map((c) => c.id).sort();

const MIC = "mac-in.out>norns-a.in";
const A_OUT = "norns-a.out>mac-out.in";
const B_OUT = "norns-b.out>mac-out.in";
const A_B = "norns-a.out>norns-b.in";
const B_A = "norns-b.out>norns-a.in";

describe("build", () => {
  it("wires each patch as patch.sh does", () => {
    // patch.sh: separate a_out=1 b_out=1; a-into-b b_out a_to_b; b-into-a a_out b_to_a;
    // a-into-b-dry a_out b_out a_to_b. The Mac's input always goes to a.
    expect(ids(ON("separate"))).toEqual([MIC, A_OUT, B_OUT].sort());
    expect(ids(ON("a-into-b"))).toEqual([MIC, A_B, B_OUT].sort());
    expect(ids(ON("b-into-a"))).toEqual([MIC, B_A, A_OUT].sort());
    expect(ids(ON("a-into-b-dry"))).toEqual([MIC, A_B, A_OUT, B_OUT].sort());
  });

  it("wires a stock with b off, whatever the patch", () => {
    for (const p of PATCHES) expect(ids({ b: false, patch: p, grid: null, arc: null })).toEqual([MIC, A_OUT].sort());
    expect(build(ON("a-into-b", { b: false })).devices.map((d) => d.id)).toEqual(["mac-in", "norns-a", "mac-out"]);
  });

  it("reads an unknown or missing patch as separate, as patch.sh does", () => {
    expect(patchName("nonsense")).toBe("separate");
    expect(patchName(null)).toBe("separate");
    expect(patchName("b-into-a")).toBe("b-into-a");
  });

  it("plugs the grid and arc into their owners", () => {
    const s = ON("separate", { grid: "b", arc: "a" });
    expect(ids(s)).toContain("grid.out>norns-b.grid");
    expect(ids(s)).toContain("arc.out>norns-a.arc");
    expect(build(s).devices.map((d) => d.id)).toEqual(["mac-in", "norns-a", "norns-b", "grid", "arc", "mac-out"]);
  });

  it("leaves a lead loose when its owner b is off, and leaves out a device that's off", () => {
    const s: ServerState = { b: false, patch: "separate", grid: "b", arc: null };
    expect(ids(s)).toEqual([MIC, A_OUT].sort());
    expect(build(s).devices.map((d) => d.id)).toContain("grid");
    expect(build(s).devices.map((d) => d.id)).not.toContain("arc");
  });

  it("only ever runs a cable from an out jack to an in jack of the same kind", () => {
    for (const p of PATCHES) {
      const bay = build(ON(p, { grid: "a", arc: "b" }));
      for (const c of bay.cables) {
        const f = bay.ports[c.from], t = bay.ports[c.to];
        expect([f.dir, t.dir]).toEqual(["out", "in"]);
        expect(f.carries).toBe(c.carries);
        expect(t.carries).toBe(c.carries);
      }
    }
  });
});

describe("move", () => {
  it("moves a's lead from the Mac's output to b's input: a-into-b", () => {
    expect(move(ON("separate"), A_OUT, "to", "norns-b.in")).toEqual({ ok: true, request: { kind: "patch", name: "a-into-b" } });
  });

  it("moves it back: separate", () => {
    expect(move(ON("a-into-b"), A_B, "to", "mac-out.in")).toEqual({ ok: true, request: { kind: "patch", name: "separate" } });
  });

  it("moves b's lead onto a's input: b-into-a", () => {
    expect(move(ON("separate"), B_OUT, "to", "norns-a.in")).toEqual({ ok: true, request: { kind: "patch", name: "b-into-a" } });
  });

  it("asks nothing when the cable is dropped where it was", () => {
    expect(move(ON("separate"), A_OUT, "to", "mac-out.in")).toEqual({ ok: true, request: null });
  });

  it("refuses wiring no patch makes, and keeps the Mac's input on a", () => {
    // a > b and b > a at once: a loop between the two, which no patch makes
    expect(move(ON("a-into-b"), B_OUT, "to", "norns-a.in")).toEqual({ ok: false, why: "no-patch" });
    // the Mac's input to b
    expect(move(ON("separate"), MIC, "to", "norns-b.in")).toEqual({ ok: false, why: "fixed" });
  });

  it("refuses the wrong kind, the wrong way round, a device into itself and a jack that isn't there", () => {
    expect(move(ON("separate"), A_OUT, "to", "norns-b.grid")).toEqual({ ok: false, why: "carries" });
    expect(move(ON("separate"), A_OUT, "to", "norns-b.out")).toEqual({ ok: false, why: "direction" });
    expect(move(ON("separate"), A_OUT, "to", "norns-a.in")).toEqual({ ok: false, why: "loop" });
    expect(move(ON("separate", { b: false }), A_OUT, "to", "norns-b.in")).toEqual({ ok: false, why: "missing" });
    expect(move(ON("separate"), "nope>nope", "to", "norns-b.in")).toEqual({ ok: false, why: "missing" });
  });

  it("moves the grid's lead between norns at the norns end only", () => {
    const s = ON("separate", { grid: "a" });
    expect(move(s, "grid.out>norns-a.grid", "to", "norns-b.grid"))
      .toEqual({ ok: true, request: { kind: "assign", device: "grid", owner: "b" } });
    expect(move(s, "grid.out>norns-a.grid", "to", "norns-a.grid")).toEqual({ ok: true, request: null });
    expect(move(s, "grid.out>norns-a.grid", "to", "norns-b.arc")).toEqual({ ok: false, why: "carries" });
  });
});

describe("plug", () => {
  it("adds a dry lead from a to the Mac's output beside a-into-b: a-into-b-dry", () => {
    expect(plug(ON("a-into-b"), "norns-a.out", "mac-out.in")).toEqual({ ok: true, request: { kind: "patch", name: "a-into-b-dry" } });
    // either end first
    expect(plug(ON("a-into-b"), "mac-out.in", "norns-a.out")).toEqual({ ok: true, request: { kind: "patch", name: "a-into-b-dry" } });
  });

  it("adds a into b beside separate: the same patch", () => {
    expect(plug(ON("separate"), "norns-a.out", "norns-b.in")).toEqual({ ok: true, request: { kind: "patch", name: "a-into-b-dry" } });
  });

  it("refuses b into a beside a into b", () => {
    expect(plug(ON("a-into-b"), "norns-b.out", "norns-a.in")).toEqual({ ok: false, why: "no-patch" });
  });

  it("plugs the arc into b", () => {
    expect(plug(ON("separate", { arc: "a" }), "arc.out", "norns-b.arc"))
      .toEqual({ ok: true, request: { kind: "assign", device: "arc", owner: "b" } });
  });
});

describe("unplug", () => {
  const to = (name: string) => ({ ok: true, request: { kind: "patch", name } });

  it("pulls the crossing out: back to separate", () => {
    expect(unplug(ON("a-into-b"), A_B)).toEqual(to("separate"));
    expect(unplug(ON("b-into-a"), B_A)).toEqual(to("separate"));
    expect(unplug(ON("a-into-b-dry"), A_B)).toEqual(to("separate"));
  });

  it("pulls the dry lead out of a-into-b-dry: a-into-b", () => {
    expect(unplug(ON("a-into-b-dry"), A_OUT)).toEqual(to("a-into-b"));
  });

  it("won't leave a norns unheard, or start a crossing to make up for one", () => {
    // separate without b > Mac out would need b > a, a crossing that wasn't there
    expect(unplug(ON("separate"), B_OUT)).toEqual({ ok: false, why: "fixed" });
    expect(unplug(ON("a-into-b"), B_OUT)).toEqual({ ok: false, why: "fixed" });
    expect(unplug(ON("b-into-a"), A_OUT)).toEqual({ ok: false, why: "fixed" });
  });

  it("keeps the Mac's input, the grid's and arc's leads, and a's stock wiring with b off", () => {
    expect(unplug(ON("separate"), MIC)).toEqual({ ok: false, why: "fixed" });
    expect(unplug(ON("separate", { grid: "a" }), "grid.out>norns-a.grid")).toEqual({ ok: false, why: "fixed" });
    expect(unplug(ON("separate", { b: false }), A_OUT)).toEqual({ ok: false, why: "fixed" });
  });
});

describe("every patch can be reached from every other", () => {
  // breadth-first over every move, plug and unplug the model allows: the page must never strand
  // someone in a patch they can't drag their way out of
  it("by dragging alone", () => {
    for (const start of PATCHES) {
      const seen = new Set<string>([start]);
      const queue: string[] = [start];
      while (queue.length) {
        const s = ON(queue.shift()!);
        const bay = build(s);
        const ports = Object.keys(bay.ports);
        const answers = [
          ...bay.cables.flatMap((c) => ports.flatMap((p) => [move(s, c.id, "to", p), move(s, c.id, "from", p)])),
          ...ports.flatMap((p) => ports.map((q) => plug(s, p, q))),
          ...bay.cables.map((c) => unplug(s, c.id)),
        ];
        for (const a of answers) {
          if (a.ok && a.request?.kind === "patch" && !seen.has(a.request.name)) {
            seen.add(a.request.name);
            queue.push(a.request.name);
          }
        }
      }
      expect([...seen].sort()).toEqual([...PATCHES].sort());
    }
  });
});
