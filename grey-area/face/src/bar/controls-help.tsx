// controls-help.tsx - the keyboard and mouse controls, in a popover from a ghost button fixed at
// the top right of the window. It floats over the devices (nothing moves to make room), is
// closed when Grey Area starts, and closes again with its X, a click outside, Escape, or ? (the
// keyboard shortcut that opens it). The norns keys come from keys.ts's own maps, so they can't
// drift from what the keys do; the grid and arc show only while they are on.
//
// Each device is a block, in the order the devices are on the page (devices.ts: norns, grid,
// arc unless moved with their handles), top to bottom. Animate UI's list recipe, with its motion
// tokens: a block turned on while it is open fades in and rises 8px; a block that goes fades
// and shrinks a little in place while the ones below glide up. Under reduced motion only the
// fades are left (ReducedMotionConfig drops the rise and the glide).
import { AnimatePresence, motion, useIsPresent } from "motion/react";
import {
  ReducedMotionConfig,
  spring,
  transition,
  useShouldReduceMotion,
  useTempoTransition,
} from "@animate-ui/react/utils/motion";
import { useEffect, useState } from "react";
import { KeyboardIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { forPageUI } from "@/keys";
import { ENCMAP, KEYMAP, SPACE_K1 } from "@/keys";
import { useDevices } from "./device-handles";

/** "Digit1" -> "1", "KeyQ" -> "Q", "Space" stays "Space" */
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
type Section = { id: string; title: string; rows: Row[] };

/** one device's block: its title, then what to do (left) and what it does (right). The left
 * column is as wide in every block (wider than its widest entry, the arc's "Click the
 * middle"), so the columns line up across blocks and turning one on or off moves no column. */
function Block({ section }: { section: Section }) {
  const move = useTempoTransition(spring.reflow);
  const fade = useTempoTransition(transition.fade);
  const reduce = useShouldReduceMotion();
  // a block on its way out can't be reached or read any more
  const present = useIsPresent();
  return (
    <motion.div
      role="group"
      aria-label={`${section.title} shortcuts`}
      inert={!present}
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0, transition: { ...move, opacity: fade } }}
      // (under reduced motion Motion would set the scale at once, a visible jump: keep it at 1)
      exit={{ opacity: 0, scale: reduce ? 1 : 0.96, transition: fade }}
      transition={move}
      className="grid origin-top-left grid-cols-[--spacing(28)_1fr] items-center gap-x-4 gap-y-2"
    >
      <h2 className="col-span-2 font-medium text-foreground">{section.title}</h2>
      {section.rows.map(([how, what]) => (
        <div key={what} className="contents">
          <span>{how}</span>
          <span>{what}</span>
        </div>
      ))}
    </motion.div>
  );
}

function ControlsHelp({
  grid,
  arc,
  push,
}: {
  grid: boolean;
  arc: boolean;
  push: string;
}) {
  const keys = Object.entries(KEYMAP)
    .sort(([, a], [, b]) => a - b)
    .map(([code]) => code);
  // the codes that turn encoder n, left one first
  const enc = (n: number) =>
    Object.entries(ENCMAP)
      .filter(([, [e]]) => e === n)
      .sort(([, [, a]], [, [, b]]) => a - b)
      .map(([code]) => code);

  const norns: Section = {
    id: "norns",
    title: "norns",
    rows: [
      [<Keys codes={keys} />, "K1-K3"],
      [<Keys codes={[SPACE_K1]} />, "K1"],
      ...[1, 2, 3].map((n): Row => [<Keys codes={enc(n)} />, `Turn E${n}`]),
      ["Scroll or drag", "Turn a knob"],
      [<ShiftClick />, "Latch a key"],
    ],
  };
  const byDevice: Record<string, Section> = {
    norns,
    grid: {
      id: "grid",
      title: "Grid",
      rows: [
        ["Click", "Press a key"],
        [<ShiftClick />, "Latch a key"],
      ],
    },
    arc: {
      id: "arc",
      title: "Arc",
      rows: [
        ["Scroll or drag", "Turn a ring"],
        [<AltScroll />, "Fine turn"],
        ...(push === "none"
          ? []
          : ([
              ["Click the middle", "Push"],
              [<ShiftClick />, "Latch the push"],
            ] as Row[])),
      ],
    },
  };
  const on: Record<string, boolean> = { norns: true, grid, arc };
  const { order } = useDevices();
  const sections = order.filter((id) => on[id]).map((id) => byDevice[id]);

  // gap, not margins, between blocks: a block leaving is taken out of the flow at once
  // (popLayout), so the ones below close the gap upwards
  return (
    <ReducedMotionConfig>
      <div className="flex flex-col gap-6 font-sans text-xs text-muted-foreground">
        <AnimatePresence mode="popLayout" initial={false}>
          {sections.map((section) => (
            <Block key={section.id} section={section} />
          ))}
        </AnimatePresence>
      </div>
    </ReducedMotionConfig>
  );
}

/** the shortcuts button, fixed top right, and its popover. Closed on every start (not
 * remembered). Focus stays on the page while it is open, so the norns keys still play and
 * can be tried while reading. */
export function Shortcuts({ grid, arc, push }: { grid: boolean; arc: boolean; push: string }) {
  const [open, setOpen] = useState(false);
  // ? (shift and /) opens and closes it too; no norns key uses it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (forPageUI(e)) return; // typed into a menu, the panel or a field
      if (e.key === "?" && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) setOpen((o) => !o);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className="fixed top-4 right-4 z-40">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Shortcuts"
            aria-keyshortcuts="?"
            className="text-muted-foreground hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground"
          >
            <KeyboardIcon />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          sideOffset={8}
          collisionPadding={16}
          // the page keeps the keyboard: a focused popover (role dialog) would hold back the norns keys
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="relative w-auto max-h-(--radix-popover-content-available-height) overflow-y-auto bg-popover/80 p-6 pr-12"
        >
          <PopoverClose asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Close" className="absolute top-4 right-4 text-muted-foreground hover:text-foreground">
              <XIcon />
            </Button>
          </PopoverClose>
          <ControlsHelp grid={grid} arc={arc} push={push} />
        </PopoverContent>
      </Popover>
    </div>
  );
}
