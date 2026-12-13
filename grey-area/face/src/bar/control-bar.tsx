// control-bar.tsx - the control bar: a column of icon buttons fixed at the top left, under the
// logo, with tooltips and dropdown menus (submenus where a menu holds several devices), plus a
// button that opens the settings panel (a placeholder until the panel is built). Built from
// shadcn/ui parts only; how it looks comes from the shadcn theme in ui.css.
//
// Top to bottom: power | Devices (norns A or A and B, every device on the canvas, Tidy layout) | Audio (input,
// patch), folders, maiden | theme, capture, shortcuts, settings.
//
// It shows only what works where the page is served: with run-norns-mac.sh's face server,
// everything; with any other static server (or later the web version), the screenshot and
// the panel.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AudioLinesIcon,
  AudioLinesOffIcon,
  CameraIcon,
  FolderOpenIcon,
  KeyboardIcon,
  LayoutDashboardIcon,
  PaletteIcon,
  LoaderCircleIcon,
  PowerIcon,
  Settings2Icon,
  SquareCodeIcon,
  SquareIcon,
  WandSparklesIcon,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Toggle } from "@/components/ui/toggle";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { onGrid, setGridSize, type GridState } from "@/grid";
import { onArc, setArcFine, setArcPush, setArcSize, type ArcState } from "@/arc";
import { FINE_DEFAULT, FINE_PRESETS, isFine, type Fine } from "@/wheel-accel";
import { forPageUI } from "@/keys";
import { onLine } from "@/live-text";
import { THEMES, chooseTheme, currentTheme } from "@/themes";
import { getInfo, NO_SERVER, post, type Info } from "./api";
import { ControlsHelp } from "./controls-help";
import { saveScreenshot } from "./screenshot";
import { MAX_MS, startRecording, videoType, type RecordFormat, type Recording } from "./record";
import type { FrameKind } from "./frame";
import { useDevices } from "./device-handles";
import { arrangeAll } from "@/devices";
import { onInfo } from "@/face";
import { setPatch } from "@/cables";
import { PATCHES, type Patch } from "@/patchbay";
import { onMidi, showMidi, type MidiDevice } from "@/midi-devices";
import { showLoader } from "@/loader";

/** an icon button with a tooltip (to its right: the bar is a column at the left); `tip` shows
 * instead of the label when it says more; `asChild` lets a dropdown trigger or a link wrap it */
function BarButton({
  label,
  tip,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { label: string; tip?: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right">{tip ?? label}</TooltipContent>
    </Tooltip>
  );
}

/** an icon button that opens a dropdown menu, with a tooltip of its own */
function BarMenu({
  label,
  icon,
  disabled,
  children,
}: {
  label: string;
  icon: React.ReactNode;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  // the tooltip stays shut while the menu is open, and just after it closes (Radix would
  // otherwise show it over the menu, and again when focus returns to the button)
  const [menu, setMenu] = useState(false);
  const [tip, setTip] = useState(false);
  const closedAt = useRef(0);
  return (
    <DropdownMenu
      open={menu}
      onOpenChange={(open) => {
        setMenu(open);
        setTip(false);
        if (!open) closedAt.current = performance.now();
      }}
    >
      <Tooltip
        open={tip && !menu}
        onOpenChange={(open) => setTip(open && performance.now() - closedAt.current > 300)}
      >
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={label} disabled={disabled}>
              {icon}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent side="right" align="start" className="w-56">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** 0:07 */
const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const FRAME_STORE = "ga-capture-frame";

/** Theme: the page's colours. Picking one reloads the page in it, and this browser remembers
 * the choice (themes.ts). */
function ThemeControl() {
  const groups = [
    { label: "Grey Area", themes: THEMES.filter((t) => t.group === "grey-area") },
    { label: "Tonalist", themes: THEMES.filter((t) => t.group === "tonalist") },
  ];
  return (
    <BarMenu label="Theme" icon={<PaletteIcon />}>
      {groups.map((g, i) => (
        <DropdownMenuRadioGroup key={g.label} value={currentTheme()} onValueChange={chooseTheme}>
          {i > 0 && <DropdownMenuSeparator />}
          <DropdownMenuLabel>{g.label}</DropdownMenuLabel>
          {g.themes.map((t) => (
            <DropdownMenuRadioItem key={t.name} value={t.name}>
              {t.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      ))}
    </BarMenu>
  );
}

/** Capture: a screenshot or a recording, of the screen or the whole norns (remembered in this
 * browser). While recording, the button stops it and its tooltip shows the time so far; it stops by itself
 * at MAX_MS, then saves (a GIF takes a moment to make: Saving). */
function CaptureControl() {
  const [rec, setRec] = useState<Recording | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [saving, setSaving] = useState(false);
  const stopRef = useRef<HTMLButtonElement>(null);
  const video = useState(videoType)[0];
  const [kind, setKind] = useState<FrameKind>(() => {
    try {
      return localStorage.getItem(FRAME_STORE) === "device" ? "device" : "screen";
    } catch {
      return "screen"; // private window
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(FRAME_STORE, kind);
    } catch {
      /* private window */
    }
  }, [kind]);

  const stop = async (r: Recording) => {
    setRec(null);
    setSaving(true);
    try {
      await r.stop();
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!rec) return;
    const tick = setInterval(() => {
      const t = performance.now() - rec.started;
      setElapsed(t);
      if (t >= MAX_MS) {
        clearInterval(tick);
        stop(rec);
      }
    }, 250);
    return () => clearInterval(tick);
  }, [rec]);

  const start = async (format: RecordFormat) => {
    const r = await startRecording(format, kind);
    if (!r) return;
    setElapsed(0);
    setRec(r);
    // the menu's button is gone: keep focus on the bar, on the button that stops it
    requestAnimationFrame(() => stopRef.current?.focus());
  };

  if (saving)
    return (
      <BarButton label="Saving" disabled>
        <LoaderCircleIcon className="motion-safe:animate-spin" />
      </BarButton>
    );
  if (rec)
    return (
      // icon only, to fit the column; the time so far is in its tooltip (not its name, which a
      // screen reader would read out four times a second)
      <BarButton
        ref={stopRef}
        label="Stop recording"
        tip={<span className="tabular-nums">Stop recording {clock(elapsed)}</span>}
        onClick={() => stop(rec)}
      >
        <SquareIcon className="fill-current motion-safe:animate-pulse" />
      </BarButton>
    );
  return (
    <BarMenu label="Capture" icon={<CameraIcon />}>
      <DropdownMenuItem onSelect={() => saveScreenshot(kind)}>Screenshot</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => start("gif")}>Record GIF</DropdownMenuItem>
      {video && <DropdownMenuItem onSelect={() => start("video")}>Record {video.label}</DropdownMenuItem>}
      <DropdownMenuSeparator />
      <DropdownMenuLabel>Frame</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        aria-describedby="capture-note"
        value={kind}
        onValueChange={(v) => setKind(v === "device" ? "device" : "screen")}
      >
        <DropdownMenuRadioItem value="screen">Screen</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="device">Whole norns</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <p id="capture-note" className="px-1.5 py-1 text-xs text-muted-foreground">
        Recordings stop at {MAX_MS / 1000} s
      </p>
    </BarMenu>
  );
}

const PATCH_LABELS: Record<Patch, string> = {
  separate: "Separate",
  "a-into-b": "A into B",
  "b-into-a": "B into A",
  "a-into-b-dry": "A into B, A heard too",
};

const MIDI: { id: MidiDevice; label: string }[] = [
  { id: "twister", label: "Twister" },
  { id: "keys", label: "Keyboard" },
];

const GRID_SIZES = ["0", "64", "128", "256"];
const ARC_SIZES = ["0", "2", "4"];
const PUSH = [
  { value: "each", label: "Each ring (2011)" },
  { value: "one", label: "One key (2025)" },
  { value: "none", label: "None (2012-19)" },
];

/** a restart waiting for a yes: what the dialog says, and the face server call it makes.
 * `quit` adds a Quit button beside it, which stops Grey Area instead. */
interface Confirm {
  title: string;
  description: string;
  action: string;
  path: string;
  quit?: boolean;
}

const HELP_STORE = "ga-controls-help";

/** whether the controls help shows: on until it is turned off, then remembered in this browser */
function useHelp() {
  const [help, setHelp] = useState(() => {
    try {
      return localStorage.getItem(HELP_STORE) !== "off";
    } catch {
      return true; // private window
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(HELP_STORE, help ? "on" : "off");
    } catch {
      /* private window */
    }
  }, [help]);
  // ? (shift and /) shows and hides it too; no norns key uses it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (forPageUI(e)) return; // typed into a menu, the panel or a field
      if (e.key === "?" && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) setHelp((h) => !h);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return [help, setHelp] as const;
}

export function ControlBar() {
  const [info, setInfo] = useState<Info>(NO_SERVER);
  const [grid, setGrid] = useState<GridState>({ size: 0 });
  const [arc, setArc] = useState<ArcState>({ size: 0 });
  const [push, setPush] = useState("each");
  const [fine, setFine] = useState<Fine>(FINE_DEFAULT);
  const [restarting, setRestarting] = useState(false);
  // a restart is easy to click by mistake, so each one asks first
  // (kept after closing, so the dialog's text doesn't empty while it fades out)
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [confirming, setConfirming] = useState(false);
  const ask = (c: Confirm) => {
    setConfirm(c);
    setConfirming(true);
  };
  const [panel, setPanel] = useState(false);
  const devices = useDevices();
  // two norns: the patch between them (face.ts asks /api/info every 2 s while it follows b)
  const [two, setTwo] = useState<{ b: boolean; patch: Patch }>({ b: false, patch: "separate" });
  useEffect(
    () =>
      onInfo((i) =>
        setTwo({ b: !!i.b, patch: (PATCHES as readonly string[]).includes(i.patch ?? "") ? (i.patch as Patch) : "separate" }),
      ),
    [],
  );
  // norns b asked to start or stop from the Devices menu: the loader shows until /api/info
  // shows it happened (a start takes a while) or a minute has gone. Cancel while starting
  // stops it again; if b turns up anyway in that minute (its start was too far along), it is
  // stopped once more.
  const [bWant, setBWant] = useState<{ on: boolean; until: number } | null>(null);
  const bLoader = useRef<ReturnType<typeof showLoader> | null>(null);
  const bCancelled = useRef(0);
  useEffect(() => {
    if (bWant && (two.b === bWant.on || performance.now() > bWant.until)) setBWant(null);
    if (two.b && performance.now() < bCancelled.current) {
      bCancelled.current = 0;
      void post("/api/norns?b=off");
    }
  }, [two.b, bWant]);
  useEffect(() => {
    if (!bWant) {
      bLoader.current?.done();
      bLoader.current = null;
    }
  }, [bWant]);
  const setNornsB = async (on: boolean) => {
    if (on === two.b || bWant) return;
    setBWant({ on, until: performance.now() + 60_000 });
    bLoader.current = showLoader({
      label: on ? "Starting norns B…" : "Stopping norns B…",
      cancel: on
        ? () => {
            bLoader.current = null;
            bCancelled.current = performance.now() + 60_000;
            setBWant({ on: false, until: performance.now() + 60_000 });
            void post("/api/norns?b=off");
          }
        : undefined,
    });
    if (!(await post(`/api/norns?b=${on ? "on" : "off"}`))) setBWant(null);
  };
  const [midi, setMidi] = useState<Record<MidiDevice, boolean>>({ twister: false, keys: false });
  useEffect(() => onMidi(setMidi), []);
  const [help, setHelp] = useHelp();
  const helpRoots = ["controls-help", "controls-help-below"].map((id) => document.getElementById(id));

  // stopped (the link line says so, face.ts), or quitting: restarting and the input need a
  // running Grey Area, so they wait. When it starts again (from the terminal), show the new
  // run's settings, once its face server answers: it starts a moment after matron
  const [stopped, setStopped] = useState(false);
  useEffect(() => {
    let was = "";
    let live = true;
    const off = onLine("link", async ({ state }) => {
      setStopped(state === "off");
      const back = was === "off" && state === "ok";
      was = state;
      if (!back) return;
      for (let i = 0; i < 20 && live && was === "ok"; i++) {
        const now = await getInfo();
        if (now.audio) {
          setInfo(now);
          return;
        }
        await new Promise((r) => setTimeout(r, 500));
      }
    });
    return () => {
      live = false;
      off();
    };
  }, []);

  useEffect(() => {
    getInfo().then(setInfo);
    const offGrid = onGrid(setGrid);
    const offArc = onArc((s, p, f) => {
      setArc(s);
      setPush(p);
      setFine(f);
    });
    return () => {
      offGrid();
      offArc();
    };
  }, []);

  // after a restart, wait for the face server to go and come back (or 60 s), then show the
  // new run's settings (its input, say) and let the buttons work again
  const restart = async (path: string) => {
    if (restarting || !(await post(path))) return;
    setRestarting(true);
    let gone = false;
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const now = await getInfo();
      if (!now.audio) gone = true;
      else if (gone) {
        setInfo(now);
        break;
      }
    }
    setRestarting(false);
  };

  return (
    <TooltipProvider>
      {/* under the logo (index.html), as wide as its tile: 16 px from the left, 16 + 38 + 8 from the top */}
      <div
        role="toolbar"
        aria-label="Grey Area"
        aria-orientation="vertical"
        className="fixed top-[62px] left-4 z-50 flex flex-col items-center gap-1 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
      >
        {info.restart && (
          <BarButton
            label={restarting ? "Restarting…" : "Restart or quit"}
            disabled={restarting || stopped}
            onClick={() =>
              ask({
                title: "Restart or quit?",
                description: "norns saves first.",
                action: "Restart",
                path: "/api/restart",
                quit: true,
              })
            }
          >
            <PowerIcon />
          </BarButton>
        )}

        {info.restart && <Separator />}
        {/* every device that can be on the canvas, one submenu each, then the canvas' own items */}
        <BarMenu label="Devices" icon={<LayoutDashboardIcon />}>
          {/* norns A alone, or A and B (grey-area/run b start or stop, through the face server) */}
          {info.norns && (
            <>
              <DropdownMenuLabel>norns</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                aria-label="norns"
                value={(bWant ? bWant.on : two.b) ? "ab" : "a"}
                onValueChange={(v) => void setNornsB(v === "ab")}
              >
                <DropdownMenuRadioItem value="a" disabled={!!bWant || stopped}>
                  A
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="ab" disabled={!!bWant || stopped}>
                  A and B
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
            </>
          )}
          {(info.arc || info.grid) && <DropdownMenuLabel>monome</DropdownMenuLabel>}
          {info.arc && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Arc</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-56">
                <DropdownMenuRadioGroup aria-label="Arc" value={String(arc.size)} onValueChange={(v) => setArcSize(Number(v))}>
                  {ARC_SIZES.map((s) => (
                    <DropdownMenuRadioItem key={s} value={s}>
                      {s === "0" ? "Off" : s}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Push</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={push} onValueChange={setArcPush}>
                  {PUSH.map((p) => (
                    <DropdownMenuRadioItem key={p.value} value={p.value}>
                      {p.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                {/* how much less a slow scroll turns a ring; fast scrolling is the same in all */}
                <DropdownMenuLabel>Fine control</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={fine} onValueChange={(v) => isFine(v) && setArcFine(v)}>
                  {FINE_PRESETS.map((p) => (
                    <DropdownMenuRadioItem key={p.value} value={p.value}>
                      {p.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          {info.grid && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Grid</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-40">
                <DropdownMenuRadioGroup aria-label="Grid" value={String(grid.size)} onValueChange={(v) => setGridSize(Number(v))}>
                  {GRID_SIZES.map((s) => (
                    <DropdownMenuRadioItem key={s} value={s}>
                      {s === "0" ? "Off" : s}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          {(info.arc || info.grid) && <DropdownMenuSeparator />}
          {/* drawn only for now: they don't send MIDI yet (midi-devices.ts) */}
          <DropdownMenuLabel>MIDI</DropdownMenuLabel>
          {MIDI.map((d) => (
            <DropdownMenuSub key={d.id}>
              <DropdownMenuSubTrigger>{d.label}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-40">
                <DropdownMenuRadioGroup
                  aria-label={d.label}
                  value={midi[d.id] ? "on" : "off"}
                  onValueChange={(v) => showMidi(d.id, v === "on")}
                >
                  <DropdownMenuRadioItem value="off">Off</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="on">On</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ))}
          <DropdownMenuSeparator />
          {/* only once something has been moved: Tidy layout forgets where (devices.ts) */}
          <DropdownMenuItem disabled={!(devices.free && devices.shown.length > 1)} onSelect={() => arrangeAll()}>
            <WandSparklesIcon />
            Tidy layout
          </DropdownMenuItem>
        </BarMenu>

        {(info.mic || two.b || info.open || info.maiden) && <Separator />}
        {/* norns' inputs: whatever macOS has as its sound input (the built-in mic, an audio
            interface, a loopback driver), opened only at start, so a change restarts. The
            setting and the API keep their old name, mic (GA_MIC, /api/mic, settings/mic).
            While two norns run, the patch between them too (cables.ts sends it). Never dimmed
            for "input off": the slashed icon says that, and dimmed means it can't be used */}
        {(info.mic || two.b) && (
          <BarMenu
            label={restarting ? "Restarting…" : "Audio"}
            icon={info.mic === "off" ? <AudioLinesOffIcon /> : <AudioLinesIcon />}
            disabled={restarting || stopped}
          >
            {info.mic && (
              <>
                <DropdownMenuLabel>Input</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  aria-describedby="input-device-note"
                  value={info.mic}
                  onValueChange={(v) =>
                    v !== info.mic &&
                    ask({
                      title: `Turn input ${v}?`,
                      description: "Grey Area will restart.",
                      action: "Restart",
                      path: `/api/mic?on=${v === "on" ? 1 : 0}`,
                    })
                  }
                >
                  <DropdownMenuRadioItem value="off">Off</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="on">On</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                {/* not a menu item, so the radio group points at it for screen readers */}
                <p id="input-device-note" className="px-1.5 py-1 text-xs text-muted-foreground">
                  {info.device ? `Uses ${info.device}` : "Pick the device in Sound settings"}
                </p>
              </>
            )}
            {info.mic && two.b && <DropdownMenuSeparator />}
            {two.b && (
              <>
                <DropdownMenuLabel>Patch</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={two.patch} onValueChange={(v) => setPatch(v as Patch)}>
                  {PATCHES.map((p) => (
                    <DropdownMenuRadioItem key={p} value={p}>
                      {PATCH_LABELS[p]}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </>
            )}
          </BarMenu>
        )}
        {info.open && (
          <BarMenu label="Open in Finder" icon={<FolderOpenIcon />}>
            <DropdownMenuItem onSelect={() => post("/api/open?what=folder")}>Grey Area</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => post("/api/open?what=audio")}>Audio</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => post("/api/open?what=tape")}>Tapes</DropdownMenuItem>
          </BarMenu>
        )}
        {info.maiden && (
          <BarButton label="maiden" asChild>
            <a href={info.maiden} target="_blank" rel="noreferrer">
              <SquareCodeIcon />
            </a>
          </BarButton>
        )}

        <Separator />
        {/* the screenshot and recording are used less than the rest, so they sit at the end,
            before the shortcuts toggle and settings (the maintainer, 2026-11-28) */}
        <ThemeControl />
        <CaptureControl />
        <Tooltip>
          <TooltipTrigger asChild>
            <Toggle size="sm" className="size-7 px-0 [&_svg:not([class*='size-'])]:size-4" aria-label="Shortcuts" aria-keyshortcuts="?" pressed={help} onPressedChange={setHelp}>
              <KeyboardIcon />
            </Toggle>
          </TooltipTrigger>
          <TooltipContent side="right">
            {help ? "Hide" : "Show"} shortcuts <Kbd>?</Kbd>
          </TooltipContent>
        </Tooltip>
        <BarButton label="Settings" onClick={() => setPanel(true)}>
          <Settings2Icon />
        </BarButton>
      </div>

      {helpRoots.map(
        (root) =>
          root &&
          createPortal(
            <ControlsHelp show={help} grid={grid.size > 0} arc={arc.size > 0} push={push} />,
            root,
            root.id,
          ),
      )}

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirm?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            {/* the page then says Stopped (face.ts); grey-area/run starts it again */}
            {confirm?.quit && (
              <AlertDialogAction
                variant="outline"
                // norns saves first, which takes a few seconds: nothing else to click meanwhile
                onClick={async () => (await post("/api/quit")) && setStopped(true)}
              >
                Quit
              </AlertDialogAction>
            )}
            <AlertDialogAction onClick={() => confirm && restart(confirm.path)}>{confirm?.action}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Sheet open={panel} onOpenChange={setPanel}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Grey Area</SheetTitle>
            <SheetDescription>Coming soon.</SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>
    </TooltipProvider>
  );
}
