// drop-notice.tsx - what the page shows for sound files dropped on the window (src/files.ts
// does the adding and reports through onFiles):
// - while files are dragged over the window, a dashed frame round the whole window, lightly
//   tinted, with "Drop to add to audio" and an upload icon at its bottom right, in the page's
//   text colour. It is fixed to the window, so it fits however tall the page grows with the
//   grid and arc on.
// - how it went, as shadcn's Base UI toasts at the bottom right, text only (no icons, no
//   colour): one toast per file for a few files (files.ts PER_FILE_MAX), stacked with the
//   earliest behind; pointing at the stack (or focusing it, F6) spreads it out into separate
//   cards and leaving folds it back. A bigger drop gets one toast that counts through the files.
//   Each toast says a shimmering "Adding" while adding, as the link line does while it connects,
//   then done, a warning (added, with something to check: a sample rate, a file left out) or an
//   error (not added). Each goes on its own after Base UI's default 5 s, which pauses while the
//   pointer is over the stack or the window is hidden; there is no close button.
//   The viewport is a polite live region, so screen readers hear each notice.
// The frame fades in and out with Animate UI's fade (only the fade, so reduced motion changes
// nothing). The toasts move with shadcn's own CSS transitions (the ones the stack was designed
// with), not Animate UI's: re-running the Animate UI CLI must leave toast.tsx out
// (`animate all --exclude toast`). Under reduced motion they fade in and out without moving.
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { transition, useTempoTransition } from "@animate-ui/react/utils/motion";
import { UploadIcon } from "lucide-react";
import { ShimmeringText } from "@animate-ui/react/primitives/texts/shimmering";
import { Toaster, toast } from "@/components/ui/toast";
import { onFiles, PER_FILE_MAX } from "@/files";

// Base UI's default, said out loud because a finished "Adding" toast has to ask for it again
const TIMEOUT_MS = 5000;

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
        const type = { wait: "loading", ok: "success", warn: "warning", error: "error" }[e.state];
        // adding again with the same id updates that toast in place. "Adding" stays until the
        // upload ends (it times out after a minute, files.ts); the shimmer keeps its whole text
        // for screen readers and holds still under reduced motion. Done, the timer starts
        // afresh at the provider's default.
        if (e.state === "wait")
          toast.add({
            id,
            type,
            title: <ShimmeringText key={e.title} text={e.title} color="var(--muted-foreground)" shimmeringColor="var(--foreground)" />,
            description: e.detail,
            timeout: 0,
          });
        // a note about the file (its sample rate, why it failed) gets a line of its own under
        // the name; each line is cut to fit, and hovering one shows it whole
        else
          toast.add({
            id,
            type,
            title: e.title,
            description: e.note ? (
              <>
                <span className="block truncate" title={e.detail}>{e.detail}</span>
                <span className="block truncate" title={e.note}>{e.note}</span>
              </>
            ) : (
              e.detail
            ),
            timeout: TIMEOUT_MS,
          });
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
      <Toaster limit={PER_FILE_MAX} timeout={TIMEOUT_MS} />
    </>
  );
}
