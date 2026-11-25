// key-hints.tsx - the line under the face that says how to play it from the keyboard and
// mouse, drawn with shadcn's Kbd. The keys come from face.ts's own maps, so the hints can't
// drift from what the keys do.
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { ENCMAP, KEYMAP } from "@/face";

/** "Digit1" -> "1", "KeyQ" -> "Q" */
const label = (code: string) => code.replace(/^(Digit|Key)/, "");

/** the codes that turn encoder n, left one first */
function encoderKeys(n: number) {
  return Object.entries(ENCMAP)
    .filter(([, [enc]]) => enc === n)
    .sort(([, [, a]], [, [, b]]) => a - b)
    .map(([code]) => code);
}

function Hint({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1.5">{children}</span>;
}

export function KeyHints() {
  const keys = Object.entries(KEYMAP).sort(([, a], [, b]) => a - b);
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 font-sans text-xs text-muted-foreground">
      <Hint>
        Keys
        <KbdGroup>
          {keys.map(([code]) => (
            <Kbd key={code}>{label(code)}</Kbd>
          ))}
        </KbdGroup>
        (hold)
      </Hint>
      {[1, 2, 3].map((n) => (
        <Hint key={n}>
          E{n}
          <KbdGroup>
            {encoderKeys(n).map((code) => (
              <Kbd key={code}>{label(code)}</Kbd>
            ))}
          </KbdGroup>
        </Hint>
      ))}
      <Hint>Scroll or drag a knob</Hint>
      <Hint>
        <Kbd>Shift</Kbd> click a key to latch it
      </Hint>
    </div>
  );
}
