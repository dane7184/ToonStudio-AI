import { objectTransformAt } from "@toonstudio/animation-engine";
import type { Keyframe, KeyframeProp, SceneObject } from "@toonstudio/scene-schema";

export const KEY_TOLERANCE = 0.04;
const round = (n: number) => Math.round(n * 1000) / 1000;

export function keyframeAt(obj: SceneObject, t: number): Keyframe | undefined {
  return obj.keyframes.find((k) => Math.abs(k.t - t) <= KEY_TOLERANCE);
}

export function isAnimated(obj: SceneObject, prop: KeyframeProp): boolean {
  return obj.keyframes.some((k) => k[prop] !== undefined);
}

/**
 * Set an animatable property (mutates an immer draft). If the property is
 * already keyframed, the value is written to a keyframe at `t` (auto-key);
 * otherwise the object's base value changes.
 */
export function setAnimatable(obj: SceneObject, prop: KeyframeProp, value: number, t: number): void {
  if (!isAnimated(obj, prop)) {
    obj[prop] = value;
    return;
  }
  const existing = keyframeAt(obj, t);
  if (existing) existing[prop] = value;
  else {
    obj.keyframes.push({ t: round(t), [prop]: value });
    obj.keyframes.sort((a, b) => a.t - b.t);
  }
}

/** Record the object's current pose as a keyframe at `t`. */
export function addKeyframe(obj: SceneObject, t: number): void {
  const now = objectTransformAt(obj, t);
  const existing = keyframeAt(obj, t);
  const values = { x: round(now.x), y: round(now.y), scale: round(now.scale), rotation: round(now.rotation), opacity: round(now.opacity) };
  if (existing) Object.assign(existing, values);
  else {
    obj.keyframes.push({ t: round(t), ...values });
    obj.keyframes.sort((a, b) => a.t - b.t);
  }
}

export function removeKeyframe(obj: SceneObject, t: number): void {
  const before = objectTransformAt(obj, t);
  obj.keyframes = obj.keyframes.filter((k) => Math.abs(k.t - t) > KEY_TOLERANCE);
  // Removing the last keyframe keeps the object where it was on screen.
  if (obj.keyframes.length === 0) Object.assign(obj, { x: before.x, y: before.y, scale: before.scale, rotation: before.rotation, opacity: before.opacity });
}
