"use client";

import type { ReactElement, ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Wrap a single interactive element with a tooltip (and optional shortcut hint). */
export function Tip({ label, shortcut, side = "bottom", children }: { label: ReactNode; shortcut?: string; side?: "top" | "bottom" | "left" | "right"; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side={side}>
        {label}
        {shortcut ? <kbd className="ml-2 rounded bg-background/20 px-1 font-mono text-[10px]">{shortcut}</kbd> : null}
      </TooltipContent>
    </Tooltip>
  );
}
