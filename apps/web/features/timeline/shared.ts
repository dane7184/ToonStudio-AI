/** Sizes and helpers shared by the parts of the timeline. */
import type { Scene } from "@toonstudio/scene-schema";
import { useEditor } from "@/stores/editor-store";
import type { SegmentRef } from "@/stores/timeline-selection";

export const LABEL_W = 176;
export const ROW_H = 26;
export const MIN_LEN = 0.1;
/** How close (in screen px) an edge must come to another edge or the playhead to snap to it. */
export const SNAP_PX = 8;
export const r2 = (n: number) => Math.round(n * 100) / 100;

export function findSegment(scene: Scene, ref: SegmentRef): { start: number; duration: number } | undefined {
  if (ref.kind === "audio") return scene.audio.find((a) => a.id === ref.id);
  const obj = scene.objects.find((o) => o.id === ref.objectId);
  if (obj?.type !== "character") return undefined;
  return ref.kind === "anim" ? obj.animations.find((a) => a.id === ref.id) : obj.expressions.find((x) => x.id === ref.id);
}

/** The editor store's state, read at call time (handlers must not close over a stale document). */
export const e = useEditor.getState;
