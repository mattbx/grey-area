// link-tip.tsx - the tooltip on the logo: what the link to matron is doing (the dot on the
// logo's corner shows it in colour), and an icon linking to maiden (a new tab) while it is built.
// The words come from the link line (src/live-text.ts, set by face.ts); screen readers hear
// them from #status, so the tooltip is for the eye and the pointer only.
import { useEffect, useState } from "react";
import { ExternalLinkIcon } from "lucide-react";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { onLine, type Line } from "@/live-text";
import { getInfo } from "./api";

/** the link line's words, as the tooltip says them */
function words(line: Line): string {
  if (line.state === "ok") return "Connected to matron";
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
            <>
              <Separator orientation="vertical" className="mx-1.5 data-vertical:h-3.5 data-vertical:self-center" />
              <a href={maiden} target="_blank" rel="noreferrer" aria-label="maiden" className="hover:text-foreground">
                <ExternalLinkIcon className="size-3.5" />
              </a>
            </>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
