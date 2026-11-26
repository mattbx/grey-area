// controls-help.tsx - the keyboard and mouse controls, as text drawn with shadcn's Kbd: pinned
// to the bottom left on wide windows, under the face on narrower ones (both drawn, CSS shows
// one). The control bar's keyboard button (or ?) shows and hides them. The norns keys come
// from face.ts's own maps, so they can't drift from what the keys do; the grid and arc show
// only while they are on.
//
// Each device is a block. Blocks stack up from the bottom: norns always first (on top), then
// the grid and arc in the order they were turned on, so a new one comes in at the bottom and
// pushes the others up. That follows Animate UI's list recipe (skills/animate-ui, interactions/
// list.md), with its motion tokens: a new block fades in and rises 8px; a block that goes
// fades and shrinks a little in place while the others glide down to close the gap. Under
// reduced motion only the fades are left (ReducedMotionConfig drops the rise and the glide).
import { useRef } from "react";
import { AnimatePresence, motion, useIsPresent } from "motion/react";
import {
  ReducedMotionConfig,
  spring,
  transition,
  useMotionTokens,
  useShouldReduceMotion,
  useTempoTransition,
} from "@animate-ui/react/utils/motion";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { ENCMAP, KEYMAP } from "@/face";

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
type Section = { id: string; title: string; rows: Row[] };

/** the ids that are on, in the order they came on: one that turns on goes last */
function useArrivalOrder(on: Record<string, boolean>) {
  const order = useRef<string[]>([]);
  const next = order.current.filter((id) => on[id]);
  for (const id of Object.keys(on)) if (on[id] && !next.includes(id)) next.push(id);
  order.current = next;
  return next;
}

/** one device's block: its title, then what to do (left) and what it does (right). The left
 * column is as wide in every block (wider than its widest entry, the arc's "Click the
 * middle"), so the columns line up across blocks and turning one on or off moves no column. */
function Block({ section }: { section: Section }) {
  const move = useTempoTransition(spring.reflow);
  const fade = useTempoTransition(transition.fade);
  // The stack is anchored at the bottom, so a new block lands where the others still are
  // until they have glided up: it waits for most of that glide (0.1 s, about 80% of
  // spring.reflow's way) before it fades in and rises, so it never shows over them. Our one
  // change to the recipe; under reduced motion nothing glides, so nothing waits.
  const { tempo } = useMotionTokens();
  const reduce = useShouldReduceMotion();
  const wait = reduce ? 0 : 0.1 * tempo;
  // a block on its way out can't be reached or read any more
  const present = useIsPresent();
  return (
    <motion.div
      role="group"
      aria-label={`${section.title} controls`}
      inert={!present}
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0, transition: { ...move, delay: wait, opacity: { ...fade, delay: wait } } }}
      // (under reduced motion Motion would set the scale at once, a visible jump: keep it at 1)
      exit={{ opacity: 0, scale: reduce ? 1 : 0.96, transition: fade }}
      transition={move}
      className="grid origin-bottom-left grid-cols-[--spacing(28)_1fr] items-center gap-x-4 gap-y-2"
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

export function ControlsHelp({
  show,
  grid,
  arc,
  push,
}: {
  show: boolean;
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
      [<Keys codes={keys} />, "Hold K1, K2, K3"],
      ...[1, 2, 3].map((n): Row => [<Keys codes={enc(n)} />, `Turn E${n} left, right`]),
      ["Scroll or drag", "Turn a knob"],
      [<ShiftClick />, "Latch a key"],
    ],
  };
  const extras: Record<string, Section> = {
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
        [<AltScroll />, "Turn it finely"],
        ...(push === "none"
          ? []
          : ([
              ["Click the middle", "Push"],
              [<ShiftClick />, "Latch the push"],
            ] as Row[])),
      ],
    },
  };
  const order = useArrivalOrder({ grid, arc });
  const sections = show ? [norns, ...order.map((id) => extras[id])] : [];

  // gap, not margins, between blocks: a block leaving is taken out of the flow at once
  // (popLayout), and anchored to the bottom, so the ones above close the gap downwards
  return (
    <ReducedMotionConfig>
      <div className="flex flex-col gap-6 font-sans text-xs text-muted-foreground">
        <AnimatePresence mode="popLayout" initial={false} anchorY="bottom">
          {sections.map((section) => (
            <Block key={section.id} section={section} />
          ))}
        </AnimatePresence>
      </div>
    </ReducedMotionConfig>
  );
}
