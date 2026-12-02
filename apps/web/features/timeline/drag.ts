/** Dragging on the timeline: snapping, the snap guide line, and drags measured in seconds. */
import { startDrag } from "@/hooks/use-drag";
import { snapEdge, snapMove, snapTargets, type Snap } from "@/lib/timeline-edit";
import { activeSceneTime } from "@/stores/editor-store";
import { e, LABEL_W, SNAP_PX } from "./shared";

/** Snapping is a toolbar toggle; drags read it when they start. The guide line is moved imperatively. */
export const snapping = { enabled: true, guide: null as HTMLDivElement | null };

function showGuide(t: number | null, pps: number): void {
  const el = snapping.guide;
  if (!el) return;
  el.style.display = t === null ? "none" : "block";
  if (t !== null) el.style.transform = `translateX(${LABEL_W + t * pps}px)`;
}

/**
 * A snapper for one drag of the item `exclude`. Targets are collected once,
 * when the drag starts; holding Alt (or switching snapping off) leaves only the grid.
 */
export function createSnapper(exclude: string | null, pps: number) {
  const s = e();
  const scene = s.project?.scenes.find((sc) => sc.id === s.activeSceneId);
  const targets = scene && snapping.enabled ? snapTargets(scene, exclude, activeSceneTime()) : [];
  const done = (snap: Snap) => {
    showGuide(snap.guide, pps);
    return snap.t;
  };
  return {
    edge: (t: number, ev: PointerEvent) => done(snapEdge(t, ev.altKey ? [] : targets, SNAP_PX / pps)),
    move: (start: number, length: number, ev: PointerEvent) => done(snapMove(start, length, ev.altKey ? [] : targets, SNAP_PX / pps)),
  };
}

/** Horizontal drag in seconds, as one undo step. `onClick` runs when the pointer did not move. */
export function dragTime(ev: React.PointerEvent, pps: number, apply: (dt: number, ev: PointerEvent) => void, onClick?: () => void): void {
  ev.stopPropagation();
  if (ev.button !== 0) return;
  let started = false;
  startDrag(ev, {
    onMove(dx, _dy, move) {
      if (!started) {
        started = true;
        e().checkpoint();
      }
      apply(dx / pps, move);
    },
    onEnd(moved) {
      showGuide(null, pps);
      if (!moved) onClick?.();
    },
  });
}
