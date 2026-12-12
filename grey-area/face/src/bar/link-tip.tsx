// link-tip.tsx - the tooltip on the logo: what the link to matron is doing (the dot on the
// logo's corner shows it in colour), and a link to open maiden in a new tab while it is built.
// The words come from the link line (src/live-text.ts, set by face.ts); screen readers hear
// them from #status, so the tooltip is for the eye and the pointer only.
import { useEffect, useState } from "react";
import { ExternalLinkIcon } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { onLine, type Line } from "@/live-text";
import { getInfo } from "./api";

/** the link line's words, as the tooltip says them */
function words(line: Line): string {
  if (line.state === "ok") return "Connected to matron";
  if (line.state === "off") return "Stopped. Start again with grey-area/run";
  if (line.state === "wait" && line.text !== "Loading") return `${line.text} to matron`;
  return line.text;
}

export function LinkTip() {
  const [line, setLine] = useState<Line>({ text: "Loading", state: "wait" });
  const [maiden, setMaiden] = useState<string | null>(null);
  useEffect(() => onLine("link", setLine), []);
  // maiden's address: asked again whenever the link comes back (a restart may build it)
  useEffect(() => {
    if (line.state === "ok") void getInfo().then((i) => setMaiden(i.maiden));
  }, [line.state]);
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          {/* over the logo tile; hidden from screen readers, which hear #status */}
          <span aria-hidden="true" className="absolute inset-0 rounded-lg" />
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={6}>
          <span>{words(line)}</span>
          {line.state === "ok" && maiden && (
            <a
              href={maiden}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-foreground"
            >
              Open maiden
              <ExternalLinkIcon className="size-3" />
            </a>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
