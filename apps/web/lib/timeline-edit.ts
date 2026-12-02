/** Timeline editing that is independent of the UI: snapping, and copy / cut / paste. */
import { objectEnd } from "@toonstudio/animation-engine";
import { audioClipSchema, newId, type AnimationSegment, type AudioClip, type ExpressionSegment, type Scene, type SceneObject } from "@toonstudio/scene-schema";
import { activeSceneTime, useEditor } from "@/stores/editor-store";
import { useTimelineSelection } from "@/stores/timeline-selection";

const r2 = (n: number) => Math.round(n * 100) / 100;
const GRID = 0.05;

/**
 * Times in a scene that an edge being dragged may snap to: the scene's ends,
 * the playhead, and the edges and keyframes of everything except the item
 * being dragged (`exclude` is an object id or a clip id).
 */
export function snapTargets(scene: Scene, exclude: string | null, playhead: number): number[] {
  const out = new Set<number>([0, r2(scene.duration), r2(playhead)]);
  for (const o of scene.objects) {
    if (o.id !== exclude) {
      out.add(r2(o.start));
      out.add(r2(objectEnd(o, scene.duration)));
      for (const k of o.keyframes) out.add(r2(k.t));
    }
    if (o.type !== "character") continue;
    for (const seg of [...o.animations, ...o.expressions]) {
      if (seg.id === exclude) continue;
      out.add(r2(seg.start));
      out.add(r2(seg.start + seg.duration));
    }
  }
  for (const a of scene.audio) {
    if (a.id === exclude) continue;
    out.add(r2(a.start));
    out.add(r2(a.start + a.duration));
  }
  for (const k of scene.camera) out.add(r2(k.t));
  return [...out].sort((a, b) => a - b);
}

export interface Snap {
  t: number;
  /** The target that was snapped to (for the guide line), or null when only the grid applied. */
  guide: number | null;
}

/** Snap a time to the nearest target within `tolerance` seconds, otherwise to the 0.05 s grid. */
export function snapEdge(t: number, targets: readonly number[], tolerance: number): Snap {
  let best: number | null = null;
  for (const target of targets) if (Math.abs(target - t) <= tolerance && (best === null || Math.abs(target - t) < Math.abs(best - t))) best = target;
  return best === null ? { t: Math.round(t / GRID) * GRID, guide: null } : { t: best, guide: best };
}

/** Snap a bar of fixed `length` being moved: whichever of its two edges is nearer a target wins. */
export function snapMove(start: number, length: number, targets: readonly number[], tolerance: number): Snap {
  const head = snapEdge(start, targets, tolerance);
  const tail = snapEdge(start + length, targets, tolerance);
  if (tail.guide !== null && (head.guide === null || Math.abs(tail.guide - (start + length)) < Math.abs(head.guide - start))) return { t: tail.guide - length, guide: tail.guide };
  return head;
}

// ---------------------------------------------------------------- clipboard ----

export type ClipboardItem =
  | { kind: "object"; object: SceneObject }
  | { kind: "anim"; segment: AnimationSegment }
  | { kind: "expr"; segment: ExpressionSegment }
  | { kind: "audio"; clip: AudioClip; projectId: string };

let clipboard: ClipboardItem | null = null;
export const peekClipboard = () => clipboard;
export const clearClipboard = () => void (clipboard = null);

/**
 * A copy of `source` ready to be added to `scene`: fresh ids, on top, timing
 * fitted to the scene, and nudged aside when it would land exactly on an
 * object that is already there. A bubble keeps its speaker only if that
 * character is in the scene.
 */
export function prepareObjectPaste(source: SceneObject, scene: Scene): SceneObject {
  const copy = structuredClone(source);
  copy.id = newId("obj");
  copy.z = scene.objects.reduce((m, o) => Math.max(m, o.z), 0) + 1;
  copy.locked = false;
  while (scene.objects.some((o) => Math.abs(o.x - copy.x) < 0.005 && Math.abs(o.y - copy.y) < 0.005)) copy.x = r2(Math.min(1.5, copy.x + 0.05));
  if (copy.start >= scene.duration - 0.1) copy.start = 0;
  if (copy.end !== null && (copy.end > scene.duration || copy.end <= copy.start)) copy.end = null;
  copy.keyframes = copy.keyframes.filter((k) => k.t <= scene.duration);
  if (copy.type === "character") {
    copy.animations = copy.animations.filter((a) => a.start < scene.duration).map((a) => ({ ...a, id: newId("anim"), duration: r2(Math.min(a.duration, scene.duration - a.start)) }));
    copy.expressions = copy.expressions.filter((x) => x.start < scene.duration).map((x) => ({ ...x, id: newId("expr"), duration: r2(Math.min(x.duration, scene.duration - x.start)) }));
  }
  if (copy.type === "text" && copy.targetId && !scene.objects.some((o) => o.id === copy.targetId)) copy.targetId = null;
  if (copy.type === "prop" && copy.holderId && !scene.objects.some((o) => o.id === copy.holderId && o.type === "character")) copy.holderId = null;
  return copy;
}

/** Start and length for a clip pasted at `t` in a scene `duration` long (it is shortened to fit, never dropped). */
export function fitClip(t: number, length: number, duration: number): { start: number; duration: number } {
  const start = r2(Math.min(Math.max(0, t), Math.max(0, duration - 0.1)));
  return { start, duration: r2(Math.max(0.1, Math.min(length, duration - start))) };
}

function activeScene(): Scene | null {
  const s = useEditor.getState();
  return s.project?.scenes.find((sc) => sc.id === s.activeSceneId) ?? null;
}

/** Copy the selected timeline clip, or else the selected object. Returns what was copied, for a message. */
export function copySelection(): string | null {
  const editor = useEditor.getState();
  const scene = activeScene();
  if (!scene || !editor.project) return null;
  // A selected clip wins, if it still exists (an undo may have removed it); otherwise the selected object.
  const { segment } = useTimelineSelection.getState();
  if (segment) {
    const owner = scene.objects.find((o) => o.id === segment.objectId);
    const audio = segment.kind === "audio" ? scene.audio.find((a) => a.id === segment.id) : undefined;
    const animation = segment.kind === "anim" && owner?.type === "character" ? owner.animations.find((a) => a.id === segment.id) : undefined;
    const expression = segment.kind === "expr" && owner?.type === "character" ? owner.expressions.find((x) => x.id === segment.id) : undefined;
    if (audio) {
      clipboard = { kind: "audio", clip: structuredClone(audio), projectId: editor.project.id };
      return "audio clip";
    }
    if (animation) {
      clipboard = { kind: "anim", segment: structuredClone(animation) };
      return "animation clip";
    }
    if (expression) {
      clipboard = { kind: "expr", segment: structuredClone(expression) };
      return "expression clip";
    }
  }
  const object = scene.objects.find((o) => o.id === editor.selectedId);
  if (!object) return null;
  clipboard = { kind: "object", object: structuredClone(object) };
  return object.name || object.type;
}

export interface PasteResult {
  ok: boolean;
  message: string;
}

/** Paste into the active scene: objects keep their place and timing, clips land at the playhead. One undo step. */
export function pasteClipboard(): PasteResult {
  const editor = useEditor.getState();
  const scene = activeScene();
  if (!clipboard || !scene || !editor.project) return { ok: false, message: "Nothing to paste. Copy an object or a clip first (Ctrl+C)." };
  const item = clipboard;
  const t = activeSceneTime();

  if (item.kind === "object") {
    const copy = prepareObjectPaste(item.object, scene);
    editor.mutateScene((s) => void s.objects.push(copy));
    useTimelineSelection.getState().set(null);
    useEditor.getState().select(copy.id);
    return { ok: true, message: `Pasted ${copy.name || copy.type}` };
  }
  if (item.kind === "audio") {
    if (item.projectId !== editor.project.id) return { ok: false, message: "Audio clips can only be pasted inside the project they came from." };
    const fit = fitClip(t, item.clip.duration, scene.duration);
    const speaker = item.clip.characterObjectId && scene.objects.some((o) => o.id === item.clip.characterObjectId) ? item.clip.characterObjectId : null;
    const id = newId("aud");
    editor.mutateScene((s) => {
      let track = 0;
      while (s.audio.some((a) => a.track === track && a.start < fit.start + fit.duration && fit.start < a.start + a.duration)) track++;
      s.audio.push(audioClipSchema.parse({ ...item.clip, id, start: fit.start, duration: fit.duration, track: Math.min(track, 16), characterObjectId: speaker, mouthCues: speaker ? item.clip.mouthCues : null }));
    });
    useTimelineSelection.getState().set({ kind: "audio", objectId: null, id });
    return { ok: true, message: "Pasted audio clip at the playhead" };
  }
  const selected = scene.objects.find((o) => o.id === editor.selectedId);
  if (selected?.type !== "character") return { ok: false, message: "Select the character that should get the clip, then paste." };
  const fit = fitClip(t, item.segment.duration, scene.duration);
  const id = newId(item.kind);
  editor.mutateObject(selected.id, (o) => {
    if (o.type !== "character") return;
    if (item.kind === "anim") o.animations.push({ ...item.segment, id, ...fit });
    else o.expressions.push({ ...item.segment, id, ...fit });
  });
  useTimelineSelection.getState().set({ kind: item.kind, objectId: selected.id, id });
  return { ok: true, message: `Pasted ${item.kind === "anim" ? "animation" : "expression"} clip on ${selected.name}` };
}
