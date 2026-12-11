// owner-badge.ts - whose grid or arc it is, while two norns run.
//
// face-server.py keeps one virtual grid and one arc for each norns and shows one of each on the
// page, the owner's; its streams say whose ("owner", a or b) and whether norns b runs ("b").
// While b runs, a letter in the frame's top-left corner says the owner (style.css .owner), and
// a click gives the device to the other norns (POST /api/assign, as grey-area/run grid|arc a|b).

const HEADERS = { "X-Grey-Area": "1" };
const NAMES = { grid: "Grid", arc: "Arc" } as const;

/** puts the badge in wrap; returns the update for each frame of the stream */
export function ownerBadge(wrap: HTMLElement, kind: "grid" | "arc") {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "owner";
  btn.hidden = true;
  wrap.appendChild(btn);
  let owner: "a" | "b" = "a";
  // not a key or a ring: the grid's and arc's own pointer handlers never see it
  btn.addEventListener("pointerdown", (e) => e.stopPropagation());
  btn.addEventListener("click", () => {
    const to = owner === "a" ? "b" : "a";
    fetch(`/api/assign?kind=${kind}&to=${to}`, { method: "POST", headers: HEADERS }).catch(() => {
      // the server is going: the stream says so (run-ending.ts)
    });
  });
  return (o: string | undefined, b: boolean | undefined) => {
    owner = o === "b" ? "b" : "a";
    btn.hidden = !b;
    const name = owner.toUpperCase();
    const label = `${NAMES[kind]} on norns ${name}. Click for ${owner === "a" ? "B" : "A"}`;
    if (btn.textContent !== name) btn.textContent = name;
    if (btn.title !== label) {
      btn.title = label;
      btn.setAttribute("aria-label", label);
    }
  };
}
