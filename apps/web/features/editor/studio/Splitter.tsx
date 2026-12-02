"use client";

import { startDrag } from "@/hooks/use-drag";

/** A draggable divider between two panels. */
export function Splitter({ direction, onDrag, label }: { direction: "x" | "y"; onDrag(delta: number): void; label: string }) {
  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation={direction === "x" ? "vertical" : "horizontal"}
      className={
        direction === "x"
          ? "group relative z-10 w-px shrink-0 cursor-col-resize bg-border after:absolute after:inset-y-0 after:-left-1 after:w-2 hover:bg-primary"
          : "group relative z-10 h-px shrink-0 cursor-row-resize bg-border after:absolute after:inset-x-0 after:-top-1 after:h-2 hover:bg-primary"
      }
      onPointerDown={(e) => {
        e.preventDefault();
        let last = 0;
        startDrag(e, {
          onMove(dx, dy) {
            const d = direction === "x" ? dx : dy;
            onDrag(d - last);
            last = d;
          },
        }, 0);
      }}
    />
  );
}
