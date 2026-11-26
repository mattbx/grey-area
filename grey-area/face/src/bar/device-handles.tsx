// device-handles.tsx - a handle on the top edge of each device (norns, grid, arc) for putting
// them in another order: drag it onto another device's place, or focus it and use the arrow
// keys (left or up for earlier, right or down for later). A double click on any handle puts
// them back to norns, grid, arc. Shown only while two or more devices are on, and only on
// hover (or focus, or always on a touch screen), so the devices stay clean.
//
// Drawn into each device's block by a portal, so it moves with the block; devices.ts does the
// dragging, the keys and the layout, so the page still lays out without React.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { GripHorizontalIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { DEVICES, type DeviceId } from "@/layout";
import { deviceBlock, devicesState, moveBy, onDevices, resetOrder, startDrag, type DevicesState } from "@/devices";

const NAMES: Record<DeviceId, string> = { norns: "norns", grid: "grid", arc: "arc" };
const HINT = "device-move-hint";

/** the order, the devices shown and the one being dragged (devices.ts) */
export function useDevices(): DevicesState {
  const [state, setState] = useState(devicesState);
  useEffect(() => onDevices(setState), []);
  return state;
}

function Handle({ id, dragging }: { id: DeviceId; dragging: boolean }) {
  const label = `Move ${NAMES[id]}`;
  // the tooltip stays shut while the device is dragged (the button keeps focus and hover)
  const [tip, setTip] = useState(false);
  // and stays shut after it, though the button still has the focus the drag gave it
  useEffect(() => {
    if (dragging) setTip(false);
  }, [dragging]);
  return (
    // the wrapper places it, half over the device's top edge; the button's own transforms
    // (its press nudge) stay free. Hidden until the device is hovered, the handle focused or
    // the device dragged; always there on a touch screen
    <div
      className={
        "pointer-events-none absolute top-0 left-1/2 z-10 -translate-x-1/2 -translate-y-1/2 opacity-0 " +
        "transition-opacity group-hover/dev:pointer-events-auto group-hover/dev:opacity-100 " +
        "group-data-dragging/dev:opacity-100 has-focus-visible:pointer-events-auto has-focus-visible:opacity-100 " +
        "pointer-coarse:pointer-events-auto pointer-coarse:opacity-100 motion-reduce:transition-none"
      }
    >
      <Tooltip open={tip && !dragging} onOpenChange={setTip}>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="xs"
            aria-label={label}
            aria-describedby={HINT}
            className="w-10 cursor-grab touch-none bg-popover text-muted-foreground active:cursor-grabbing dark:bg-popover"
            onPointerDown={(e) => startDrag(id, e.nativeEvent, e.currentTarget)}
            onDoubleClick={() => resetOrder()}
            onKeyDown={(e) => {
              const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
              if (!by) return;
              e.preventDefault();
              e.stopPropagation();
              moveBy(id, by);
            }}
          >
            <GripHorizontalIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">{label}</TooltipContent>
      </Tooltip>
    </div>
  );
}

export function DeviceHandles() {
  const { shown, dragging } = useDevices();
  const many = shown.length > 1;
  // one portal per device, always in the same order (each into its own block), so a new order
  // never moves a handle while it is being dragged
  return (
    <TooltipProvider>
      {DEVICES.map((id) => {
        const block = deviceBlock(id);
        return block && many && shown.includes(id) ? createPortal(<Handle id={id} dragging={dragging === id} />, block, id) : null;
      })}
      <span id={HINT} hidden>
        Arrow keys move it
      </span>
    </TooltipProvider>
  );
}
