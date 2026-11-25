// controls-help.tsx - the keyboard and mouse controls, as text drawn with shadcn's Kbd: at the
// top left under the link to matron on wide windows, under the face on narrower ones (both
// drawn, CSS shows one). The control bar's keyboard button (or ?) shows and hides them. The norns keys come from face.ts's own maps, so they can't drift from what the keys do;
// the grid and arc show only while they are on.
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { ENCMAP, KEYMAP } from "@/face";
import { cn } from "@/lib/utils";

/** "Digit1" -> "1", "KeyQ" -> "Q" */
const label = (code: string) => code.replace(/^(Digit|Key)/, "");

function Keys({ codes }: { codes: string[] }) {
  return (
    <KbdGroup>
      {codes.map((code) => (
        <Kbd key={code}>{label(code)}</Kbd>
      ))}
    </KbdGroup>
  );
}

/** Alt and a scroll, for turning an arc ring finely (Mac keyboards call Alt Option) */
const ALT = /Mac|iPhone|iPad/.test(navigator.platform) ? "Option" : "Alt";
function AltScroll() {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Kbd>{ALT}</Kbd> scroll
    </span>
  );
}

/** Shift and a click, for latching */
function ShiftClick() {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Kbd>Shift</Kbd> click
    </span>
  );
}

type Row = [React.ReactNode, string];

export function ControlsHelp({ grid, arc, push }: { grid: boolean; arc: boolean; push: string }) {
  const keys = Object.entries(KEYMAP)
    .sort(([, a], [, b]) => a - b)
    .map(([code]) => code);
  // the codes that turn encoder n, left one first
  const enc = (n: number) =>
    Object.entries(ENCMAP)
      .filter(([, [e]]) => e === n)
      .sort(([, [, a]], [, [, b]]) => a - b)
      .map(([code]) => code);

  // each device: what to do (left) and what it does (right), in one grid so the columns line up.
  // The left column is at least as wide as its widest entry in any section (the arc's "Click the
  // middle"), so turning the grid or arc on or off doesn't move the right column.
  const sections: [string, Row[]][] = [
    [
      "norns",
      [
        [<Keys codes={keys} />, "Hold K1, K2, K3"],
        ...[1, 2, 3].map((n): Row => [<Keys codes={enc(n)} />, `Turn E${n} left, right`]),
        ["Scroll or drag", "Turn a knob"],
        [<ShiftClick />, "Latch a key"],
      ],
    ],
  ];
  if (grid) {
    sections.push([
      "Grid",
      [
        ["Click", "Press a key"],
        [<ShiftClick />, "Latch a key"],
      ],
    ]);
  }
  if (arc) {
    const pushRows: Row[] = [
      ["Click the middle", "Push"],
      [<ShiftClick />, "Latch the push"],
    ];
    sections.push([
      "Arc",
      [["Scroll or drag", "Turn a ring"], [<AltScroll />, "Turn it finely"], ...(push === "none" ? [] : pushRows)],
    ]);
  }

  return (
    <div className="grid grid-cols-[minmax(--spacing(28),auto)_1fr] items-center gap-x-4 gap-y-2 font-sans text-xs text-muted-foreground">
      {sections.map(([title, rows], i) => (
        <div key={title} role="group" aria-label={`${title} controls`} className="contents">
          <h2 className={cn("col-span-2 font-medium text-foreground", i > 0 && "mt-4")}>{title}</h2>
          {rows.map(([how, what]) => (
            <div key={what} className="contents">
              <span>{how}</span>
              <span>{what}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
