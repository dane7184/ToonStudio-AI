import type { PointerEvent as ReactPointerEvent } from "react";

export interface DragHandlers {
  onMove(dx: number, dy: number, event: PointerEvent): void;
  onEnd?(moved: boolean, event: PointerEvent): void;
}

/**
 * Start a pointer drag from a pointerdown event. Uses window listeners so the
 * drag keeps tracking outside the element; dx/dy are in CSS px from the start.
 */
export function startDrag(e: ReactPointerEvent | PointerEvent, handlers: DragHandlers, threshold = 2): void {
  const x0 = e.clientX;
  const y0 = e.clientY;
  let moved = false;
  const move = (ev: PointerEvent) => {
    const dx = ev.clientX - x0;
    const dy = ev.clientY - y0;
    if (!moved && Math.hypot(dx, dy) < threshold) return;
    moved = true;
    handlers.onMove(dx, dy, ev);
  };
  const up = (ev: PointerEvent) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    handlers.onEnd?.(moved, ev);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}
