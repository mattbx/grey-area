// control-bar.tsx - the floating control bar: the things you reach for most, as icon buttons
// with tooltips and dropdown menus, plus a button that opens the full panel (a placeholder
// until the panel is built). Built from shadcn/ui parts only; how it looks comes from the
// shadcn theme in ui.css.
//
// It shows only what works where the page is served: with run-norns-mac.sh's face server,
// everything; with any other static server (or later the web version), the screenshot and
// the panel.
import { useEffect, useRef, useState } from "react";
import {
  CameraIcon,
  CircleDashedIcon,
  EllipsisIcon,
  FolderOpenIcon,
  GripVerticalIcon,
  Grid3X3Icon,
  MicIcon,
  MicOffIcon,
  RotateCcwIcon,
  SquareCodeIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { screenCanvas } from "@/face";
import { onGrid, setGridSize, type GridState } from "@/grid";
import { onArc, setArcPush, setArcSize, type ArcState } from "@/arc";
import { getInfo, NO_SERVER, post, type Info } from "./api";
import { saveScreenshot } from "./screenshot";
import { usePosition } from "./use-position";

/** an icon button with a tooltip; `asChild` lets a dropdown trigger or a link wrap it */
function BarButton({ label, children, ...props }: React.ComponentProps<typeof Button> & { label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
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
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-56">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const GRID_SIZES = ["0", "64", "128", "256"];
const ARC_SIZES = ["0", "2", "4"];
const PUSH = [
  { value: "each", label: "Each ring (2011 arc)" },
  { value: "one", label: "One key (2025 arc)" },
  { value: "none", label: "None (2012-2019 arcs)" },
];

/** what the grid or arc menu says about the device: how norns sees it, or why it doesn't */
function deviceNote(s: GridState | ArcState, name: string) {
  if (s.lost) return "Link lost, reconnecting";
  if (!s.size) return null;
  return s.claimed ? `norns sees "${name}"` : "Waiting for norns to find it";
}

export function ControlBar() {
  const [info, setInfo] = useState<Info>(NO_SERVER);
  const [grid, setGrid] = useState<GridState>({ size: 0 });
  const [arc, setArc] = useState<ArcState>({ size: 0 });
  const [push, setPush] = useState("each");
  const [restarting, setRestarting] = useState(false);
  const [panel, setPanel] = useState(false);
  const { ref, pos, grip } = usePosition();

  useEffect(() => {
    getInfo().then(setInfo);
    const offGrid = onGrid(setGrid);
    const offArc = onArc((s, p) => {
      setArc(s);
      setPush(p);
    });
    return () => {
      offGrid();
      offArc();
    };
  }, []);

  // after a restart, wait for the face server to go and come back (or 60 s), then show the
  // new run's settings (its microphone, say) and let the buttons work again
  const gridNote = deviceNote(grid, `monome ${grid.size} virtual`);
  const arcNote = deviceNote(arc, `monome arc ${arc.size} virtual`);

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
      <div
        ref={ref}
        role="toolbar"
        aria-label="Grey Area controls"
        className={cn(
          "fixed z-50 flex items-center gap-1 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md",
          !pos && "top-4 right-4",
        )}
        style={pos ? { left: pos.x, top: pos.y } : undefined}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <div
              {...grip}
              aria-label="Move the bar (double-click: back to the top right)"
              className="flex h-7 cursor-grab touch-none items-center text-muted-foreground active:cursor-grabbing"
            >
              <GripVerticalIcon />
            </div>
          </TooltipTrigger>
          <TooltipContent side="bottom">Drag to move · double-click to put it back</TooltipContent>
        </Tooltip>

        <BarButton
          label="Save a screenshot of the screen"
          onClick={() => {
            const c = screenCanvas();
            if (c) saveScreenshot(c);
          }}
        >
          <CameraIcon />
        </BarButton>
        {info.restart && (
          <BarButton
            label={restarting ? "Restarting..." : "Restart Grey Area (saves first)"}
            disabled={restarting}
            onClick={() => restart("/api/restart")}
          >
            <RotateCcwIcon />
          </BarButton>
        )}

        {(info.grid || info.arc) && <Separator orientation="vertical" />}
        {info.grid && (
          <BarMenu label="Virtual grid" icon={<Grid3X3Icon />}>
            <DropdownMenuLabel>Virtual grid</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={String(grid.size)} onValueChange={(v) => setGridSize(Number(v))}>
              {GRID_SIZES.map((s) => (
                <DropdownMenuRadioItem key={s} value={s}>
                  {s === "0" ? "Off" : s}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            {gridNote && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{gridNote}</DropdownMenuLabel>
                <DropdownMenuLabel>
                  <Kbd>Shift</Kbd> click a key to latch it
                </DropdownMenuLabel>
              </>
            )}
          </BarMenu>
        )}
        {info.arc && (
          <BarMenu label="Virtual arc" icon={<CircleDashedIcon />}>
            <DropdownMenuLabel>Virtual arc</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={String(arc.size)} onValueChange={(v) => setArcSize(Number(v))}>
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
            {arcNote && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{arcNote}</DropdownMenuLabel>
                <DropdownMenuLabel>Scroll or drag around a ring to turn it</DropdownMenuLabel>
                {push !== "none" && (
                  <>
                    <DropdownMenuLabel>Click its middle to push it</DropdownMenuLabel>
                    <DropdownMenuLabel>
                      <Kbd>Shift</Kbd> click to latch the push
                    </DropdownMenuLabel>
                  </>
                )}
              </>
            )}
          </BarMenu>
        )}

        {(info.mic || info.open || info.maiden) && <Separator orientation="vertical" />}
        {info.mic && (
          <BarMenu
            label={restarting ? "Restarting..." : `Microphone: ${info.mic}`}
            icon={info.mic === "on" ? <MicIcon /> : <MicOffIcon />}
            disabled={restarting}
          >
            <DropdownMenuLabel>Microphone (changing it restarts Grey Area)</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={info.mic}
              onValueChange={(v) => v !== info.mic && restart(`/api/mic?on=${v === "on" ? 1 : 0}`)}
            >
              <DropdownMenuRadioItem value="off">Off</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="on">On</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </BarMenu>
        )}
        {info.open && (
          <BarMenu label="Open a folder in Finder" icon={<FolderOpenIcon />}>
            <DropdownMenuItem onSelect={() => post("/api/open?what=folder")}>Your folder</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => post("/api/open?what=audio")}>Audio</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => post("/api/open?what=tape")}>Tapes</DropdownMenuItem>
            {info.audio && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Drop sound files on the window to add them to Audio</DropdownMenuLabel>
              </>
            )}
          </BarMenu>
        )}
        {info.maiden && (
          <BarButton label="Open maiden, the script editor" asChild>
            <a href={info.maiden} target="_blank" rel="noreferrer">
              <SquareCodeIcon />
            </a>
          </BarButton>
        )}

        <Separator orientation="vertical" />
        <BarButton label="All controls" onClick={() => setPanel(true)}>
          <EllipsisIcon />
        </BarButton>
      </div>

      <Sheet open={panel} onOpenChange={setPanel}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Grey Area</SheetTitle>
            <SheetDescription>The full panel comes next. For now the bar has the controls.</SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>
    </TooltipProvider>
  );
}
