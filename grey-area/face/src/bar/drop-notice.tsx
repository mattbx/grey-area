// drop-notice.tsx - what the page shows for sound files dropped on the window (src/files.ts
// does the adding and reports through onFiles):
// - while files are dragged over the window, a dashed frame round the whole window, lightly
//   tinted, with "Drop to add to audio" and an upload icon at its bottom right, in the page's
//   text colour. It is fixed to the window, so it
//   fits however tall the page grows with the grid and arc on.
// - how it went, as a shadcn toast (Sonner) at the bottom right, text only (no icons, no colour):
//   a shimmering "Adding" while adding, as the link line does while it connects, then done, a
//   warning (added, with something to check: a sample rate, a file left out) or an error
//   (nothing added). Each goes on its own after Sonner's default time (4 s, longer while
//   the pointer is over it or the window is hidden); there is no close button.
//   Sonner's list is a polite live region, so screen readers hear each notice once.
// The frame fades in and out with Animate UI's fade (only the fade, so reduced motion changes
// nothing); Sonner moves its toasts itself and honours reduced motion too.
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { transition, useTempoTransition } from "@animate-ui/react/utils/motion";
import { UploadIcon } from "lucide-react";
import { ShimmeringText } from "@animate-ui/react/primitives/texts/shimmering";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { onFiles } from "@/files";

export function DropNotice() {
  const [dragging, setDragging] = useState(false);
  const fade = useTempoTransition(transition.fade);

  useEffect(
    () =>
      onFiles((e) => {
        if (e.kind === "drag") {
          setDragging(e.on);
          return;
        }
        const id = `drop-${e.id}`;
        const opts = { id, description: e.detail };
        // (the upload times out after a minute, files.ts, so "Adding" always ends). The shimmer
        // keeps its whole text for screen readers and holds still under reduced motion.
        if (e.state === "wait")
          toast.loading(
            <ShimmeringText key={e.title} text={e.title} color="var(--muted-foreground)" shimmeringColor="var(--foreground)" />,
            { ...opts, duration: Infinity },
          );
        // a notice with the same id replaces "Adding"; passing duration again restarts the
        // timer at Sonner's default rather than keeping the endless one
        else if (e.state === "ok") toast.success(e.title, { ...opts, duration: undefined });
        else if (e.state === "warn") toast.warning(e.title, { ...opts, duration: undefined });
        else toast.error(e.title, { ...opts, duration: undefined });
      }),
    [],
  );

  return (
    <>
      <AnimatePresence>
        {dragging && (
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={fade}
            className="pointer-events-none fixed inset-2.5 z-60 rounded-xl border-2 border-dashed border-green-500/70 bg-green-500/3"
          >
            <span className="absolute right-5 bottom-4 flex items-center gap-2 text-sm text-foreground">
              <UploadIcon className="size-4" />
              Drop to add to audio
            </span>
          </motion.div>
        )}
      </AnimatePresence>
      <Toaster position="bottom-right" offset={16} mobileOffset={16} />
    </>
  );
}
