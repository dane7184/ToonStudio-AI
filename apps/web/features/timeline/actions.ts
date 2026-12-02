/** Timeline commands used by the toolbar and by the studio's keyboard shortcuts. */
import { objectEnd } from "@toonstudio/animation-engine";
import { newId, type SceneObject } from "@toonstudio/scene-schema";
import { addKeyframe, keyframeAt, removeKeyframe } from "@/lib/keyframes";
import { activeSceneTime, useEditor } from "@/stores/editor-store";
import { useTimelineSelection } from "@/stores/timeline-selection";
import { findSegment, MIN_LEN, r2 } from "./shared";

/** Delete the selected timeline clip. Returns false when nothing was selected. */
export function deleteSelectedSegment(): boolean {
  const { segment, set } = useTimelineSelection.getState();
  if (!segment) return false;
  useEditor.getState().mutateScene((scene) => {
    if (segment.kind === "audio") scene.audio = scene.audio.filter((a) => a.id !== segment.id);
    const obj = scene.objects.find((o) => o.id === segment.objectId);
    if (obj?.type === "character") {
      if (segment.kind === "anim") obj.animations = obj.animations.filter((a) => a.id !== segment.id);
      if (segment.kind === "expr") obj.expressions = obj.expressions.filter((x) => x.id !== segment.id);
    }
  });
  set(null);
  return true;
}

/** Split the selected clip (or, failing that, the selected object's bar) at the playhead. */
export function splitAtPlayhead(): boolean {
  const editor = useEditor.getState();
  const t = r2(activeSceneTime());
  const { segment } = useTimelineSelection.getState();
  const scene = editor.project?.scenes.find((s) => s.id === editor.activeSceneId);
  if (!scene) return false;
  if (segment) {
    const seg = findSegment(scene, segment);
    if (!seg || t <= seg.start + MIN_LEN || t >= seg.start + seg.duration - MIN_LEN) return false;
    editor.mutateScene((s) => {
      if (segment.kind === "audio") {
        const a = s.audio.find((x) => x.id === segment.id);
        if (!a) return;
        const firstLen = t - a.start;
        s.audio.push({ ...a, id: newId("aud"), start: t, duration: r2(a.duration - firstLen), offset: a.offset + firstLen, fadeIn: 0 });
        a.duration = r2(firstLen);
        a.fadeOut = 0;
        return;
      }
      const obj = s.objects.find((o) => o.id === segment.objectId);
      if (obj?.type !== "character") return;
      if (segment.kind === "anim") {
        const a = obj.animations.find((x) => x.id === segment.id);
        if (!a) return;
        obj.animations.push({ ...a, id: newId("anim"), start: t, duration: r2(a.start + a.duration - t) });
        a.duration = r2(t - a.start);
      } else {
        const x = obj.expressions.find((y) => y.id === segment.id);
        if (!x) return;
        obj.expressions.push({ ...x, id: newId("expr"), start: t, duration: r2(x.start + x.duration - t) });
        x.duration = r2(t - x.start);
      }
    });
    return true;
  }
  const obj = scene.objects.find((o) => o.id === editor.selectedId);
  if (!obj) return false;
  const end = objectEnd(obj, scene.duration);
  if (t <= obj.start + MIN_LEN || t >= end - MIN_LEN) return false;
  editor.mutateScene((s) => {
    const o = s.objects.find((x) => x.id === obj.id);
    if (!o) return;
    const copy = JSON.parse(JSON.stringify(o)) as SceneObject;
    copy.id = newId("obj");
    copy.start = t;
    copy.z = o.z;
    if (copy.type === "character") {
      copy.animations.forEach((a) => (a.id = newId("anim")));
      copy.expressions.forEach((x) => (x.id = newId("expr")));
    }
    o.end = t;
    s.objects.splice(s.objects.indexOf(o) + 1, 0, copy);
  });
  return true;
}

export function toggleKeyframeAtPlayhead(): boolean {
  const editor = useEditor.getState();
  if (!editor.selectedId) return false;
  const t = activeSceneTime();
  editor.mutateObject(editor.selectedId, (o) => (keyframeAt(o, t) ? removeKeyframe(o, t) : addKeyframe(o, t)));
  return true;
}
