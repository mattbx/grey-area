// device-handles.tsx - a hidden grab spot in the top-right corner of each device (norns A and
// B, grid, arc) for moving it on the canvas: drag it anywhere, or focus it (Tab) and use the
// arrow keys (Shift for bigger steps). Home, or a double click on any spot, arranges them all
// again. There only while two or more devices are on, and never drawn, so nothing sits on the
// instruments while they are played: hovering it shows the grab cursor and a tooltip.
//
// Drawn into each device's block by a portal, so it moves with the block; devices.ts does the
// dragging, the keys and the layout, so the page still lays out without React.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { deviceName, DEVICES, type DeviceId } from "@/layout";
import { arrangeAll, deviceBlock, devicesState, moveBy, onDevices, startDrag, type DevicesState } from "@/devices";

const HINT = "device-move-hint";

/** the order, the devices shown and the one being dragged (devices.ts) */
export function useDevices(): DevicesState {
  const [state, setState] = useState(devicesState);
  useEffect(() => onDevices(setState), []);
  return state;
}

function Handle({ id, dragging, two }: { id: DeviceId; dragging: boolean; two: boolean }) {
  const label = `Move ${deviceName(id, two)}`;
  // the tooltip stays shut while the device is dragged (the button keeps focus and hover)
  const [tip, setTip] = useState(false);
  // and stays shut after it, though the button still has the focus the drag gave it
  useEffect(() => {
    if (dragging) setTip(false);
  }, [dragging]);
  return (
    // An invisible spot in the device's top-right corner, as big as the grid's frame there
    // (--grab, set by devices.ts), so it never covers a key, ring or knob. Nothing shows while
    // playing: only the grab cursor and the tooltip on hover, and a focus ring from the keyboard.
    <Tooltip open={tip && !dragging} onOpenChange={setTip}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-describedby={HINT}
          className={
            "absolute top-0 right-0 z-10 size-(--grab) cursor-grab touch-none rounded-sm " +
            "outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing"
          }
          onPointerDown={(e) => startDrag(id, e.nativeEvent, e.currentTarget)}
          onDoubleClick={() => arrangeAll()}
          onKeyDown={(e) => {
            const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
            if (!dir && e.key !== "Home") return;
            e.preventDefault();
            e.stopPropagation();
            if (dir) moveBy(id, dir[0], dir[1], e.shiftKey);
            else arrangeAll();
          }}
        />
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

export function DeviceHandles() {
  const { shown, dragging } = useDevices();
  const many = shown.length > 1;
  const two = shown.includes("norns-b");
  // one portal per device, always in the same order (each into its own block), so a new order
  // never moves a handle while it is being dragged
  return (
    <TooltipProvider>
      {DEVICES.map((id) => {
        const block = deviceBlock(id);
        return block && many && shown.includes(id) ? createPortal(<Handle id={id} dragging={dragging === id} two={two} />, block, id) : null;
      })}
      <span id={HINT} hidden>
        Arrow keys move it, Home arranges all
      </span>
    </TooltipProvider>
  );
}
