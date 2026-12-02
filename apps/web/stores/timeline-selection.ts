import { create } from "zustand";
import { useEditor } from "./editor-store";

export type SegmentKind = "anim" | "expr" | "audio";

/** A clip on the timeline: an animation or expression clip of a character, or an audio clip of the scene. */
export interface SegmentRef {
  kind: SegmentKind;
  /** Owning character for anim / expr clips; null for audio. */
  objectId: string | null;
  id: string;
}

/** Selected clip on the timeline (separate from the selected stage object). */
export const useTimelineSelection = create<{ segment: SegmentRef | null; set(s: SegmentRef | null): void }>((set) => ({
  segment: null,
  set: (segment) => set({ segment }),
}));

// A clip stays selected only while its owner does: picking another object, or another scene,
// makes that the selection again (otherwise copy and delete would act on a clip that is out of sight).
useEditor.subscribe((state, previous) => {
  const { segment, set } = useTimelineSelection.getState();
  if (!segment) return;
  const sceneChanged = state.activeSceneId !== previous.activeSceneId;
  const otherObject = state.selectedId !== previous.selectedId && state.selectedId !== null && state.selectedId !== segment.objectId;
  if (sceneChanged || otherObject) set(null);
});
