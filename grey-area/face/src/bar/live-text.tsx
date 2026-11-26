// live-text.tsx - the text you see of a status line (src/live-text.ts): plain when it has
// settled, with Animate UI's shimmering text while something is in progress ("wait":
// loading, connecting or reconnecting to matron).
//
// The element is aria-hidden: screen readers hear the line's own live region instead, once per
// change, never the letters of the shimmer. Under reduced motion the shimmer holds still in
// its first colour (Animate UI does that itself), and it pauses off screen and in a hidden tab.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ShimmeringText } from "@animate-ui/react/primitives/texts/shimmering";
import { onLine, type Line } from "@/live-text";

export function LiveText({
  name,
  initial,
  color,
  shimmeringColor,
}: {
  name: string;
  initial: Line;
  /** the text's colour while it shimmers, and the glint's */
  color: string;
  shimmeringColor: string;
}) {
  const [line, setLine] = useState(initial);
  // only once React has drawn the element does live-text.ts stop writing it as plain text, so a
  // render that throws (and empties the root) leaves the plain text working
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current?.parentElement;
    if (el) el.dataset.live = "react";
  }, []);
  useEffect(() => onLine(name, setLine), [name]);
  return (
    <span ref={ref}>
      {line.state !== "wait" ? (
        line.text
      ) : (
        // keyed by the text, so a new message starts its glint from the first letter
        <ShimmeringText key={line.text} text={line.text} color={color} shimmeringColor={shimmeringColor} />
      )}
    </span>
  );
}
