// live-text.tsx - the text you see of a status line (src/live-text.ts): plain when it has
// settled, with Animate UI's shimmering text while something is in progress ("wait":
// connecting to matron, retrying, adding files).
//
// The element is aria-hidden: screen readers hear the line's own live region instead, once per
// change, never the letters of the shimmer. Under reduced motion the shimmer holds still in
// its first colour (Animate UI does that itself), and it pauses off screen and in a hidden tab.
import { useEffect, useState } from "react";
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
  useEffect(() => onLine(name, setLine), [name]);
  if (line.state !== "wait") return line.text;
  // keyed by the text, so a new message starts its glint from the first letter
  return <ShimmeringText key={line.text} text={line.text} color={color} shimmeringColor={shimmeringColor} />;
}
