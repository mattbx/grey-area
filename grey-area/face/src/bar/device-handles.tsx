// device-handles.tsx - a hidden grab spot in the top-right corner of each device (norns, grid,
// arc) for putting them in another order: drag it onto another device's place, or focus it
// (Tab) and use the arrow keys (left or up for earlier, right or down for later; Home and End
// for first and last). A double click on any spot puts them back to norns, grid, arc. There
// only while two or more devices are on, and never drawn, so nothing sits on the instruments
// while they are played: hovering it shows the grab cursor and a tooltip.
//
// Drawn into each device's block by a portal, so it moves with the block; devices.ts does the
// dragging, the keys and the layout, so the page still lays out without React.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { DEVICE_NAMES, DEVICES, type DeviceId } from "@/layout";
import { deviceBlock, devicesState, moveBy, onDevices, resetOrder, startDrag, type DevicesState } from "@/devices";

const HINT = "device-move-hint";

/** the order, the devices shown and the one being dragged (devices.ts) */
export function useDevices(): DevicesState {
  const [state, setState] = useState(devicesState);
  useEffect(() => onDevices(setState), []);
  return state;
}

function Handle({ id, dragging }: { id: DeviceId; dragging: boolean }) {
  const label = `Move ${DEVICE_NAMES[id]}`;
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
          onDoubleClick={() => resetOrder()}
          onKeyDown={(e) => {
            const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1, Home: -Infinity, End: Infinity }[e.key];
            if (!by) return;
            e.preventDefault();
            e.stopPropagation();
            moveBy(id, by);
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
