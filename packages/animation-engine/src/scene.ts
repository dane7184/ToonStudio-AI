/**
 * Scene-level evaluation shared by the editor preview and the exporter:
 * timeline lookup, object keyframes, camera, transitions, text animation and
 * the inputs handed to the character runtime.
 */
import type {
  CharacterObject,
  Keyframe,
  KeyframeProp,
  Project,
  PropObject,
  Scene,
  SceneObject,
  TextObject,
  Transition,
} from "@toonstudio/scene-schema";
import { STAGE_SIZES, type Viseme } from "@toonstudio/shared-types";
import { evaluateCharacter, type CharacterInput } from "./character";
import { getEase } from "./easing";
import { proceduralViseme, visemeAt } from "./lipsync";
import { apply, clamp, compose, hashString, lerp, type Matrix } from "./math";
import type { CharacterRig } from "./rig";

export interface StageSize {
  width: number;
  height: number;
}

export function stageSize(project: Pick<Project, "aspectRatio">): StageSize {
  return STAGE_SIZES[project.aspectRatio];
}

/** A character at scale 1 is this fraction of the stage height. */
export const CHARACTER_HEIGHT_FRACTION = 0.4;
/** Background art is authored 1920x1080 and shown "cover", so 1 art px = stage.height / 1080. */
export const ART_REFERENCE_HEIGHT = 1080;

export function projectDuration(project: Project): number {
  let d = 0;
  for (const s of project.scenes) d += s.duration;
  return d;
}

export function sceneStartTimes(project: Project): number[] {
  const out: number[] = [];
  let t = 0;
  for (const s of project.scenes) {
    out.push(t);
    t += s.duration;
  }
  return out;
}

export interface TimelineLocation {
  sceneIndex: number;
  /** Seconds since the start of that scene. */
  localTime: number;
  /** Set while the scene's intro transition is running. */
  transition: { type: Transition["type"]; progress: number; fromSceneIndex: number } | null;
}

/** Map a global project time to a scene. Times past the end clamp to the last frame. */
export function locate(project: Project, time: number): TimelineLocation {
  const scenes = project.scenes;
  let t = Math.max(0, time);
  let index = scenes.length - 1;
  for (let i = 0; i < scenes.length; i++) {
    if (t < scenes[i].duration || i === scenes.length - 1) {
      index = i;
      break;
    }
    t -= scenes[i].duration;
  }
  const scene = scenes[index];
  const localTime = Math.min(t, scene.duration);
  let transition: TimelineLocation["transition"] = null;
  const tr = scene.transition;
  if (index > 0 && tr.type !== "none" && tr.duration > 0) {
    const d = Math.min(tr.duration, scene.duration);
    if (localTime < d) transition = { type: tr.type, progress: localTime / d, fromSceneIndex: index - 1 };
  }
  return { sceneIndex: index, localTime, transition };
}

export interface ObjectTransform {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
}

/**
 * Value of an animatable property at `t`. Keyframes that define the property
 * are interpolated (ease belongs to the keyframe being arrived at); without
 * keyframes the object's base value is used.
 */
export function sampleProperty(obj: { keyframes: Keyframe[] } & Record<KeyframeProp, number>, prop: KeyframeProp, t: number): number {
  let prev: Keyframe | null = null;
  let next: Keyframe | null = null;
  for (const k of obj.keyframes) {
    if (k[prop] === undefined) continue;
    if (k.t <= t) {
      if (!prev || k.t >= prev.t) prev = k;
    } else if (!next || k.t < next.t) next = k;
  }
  if (!prev && !next) return obj[prop];
  if (!prev) return next![prop] as number;
  if (!next) return prev[prop] as number;
  const span = next.t - prev.t;
  if (span <= 0) return next[prop] as number;
  const p = getEase(next.ease ?? "power1.inOut")((t - prev.t) / span);
  return lerp(prev[prop] as number, next[prop] as number, p);
}

export function objectTransformAt(obj: SceneObject, t: number): ObjectTransform {
  if (obj.keyframes.length === 0)
    return { x: obj.x, y: obj.y, scale: obj.scale, rotation: obj.rotation, opacity: obj.opacity };
  return {
    x: sampleProperty(obj, "x", t),
    y: sampleProperty(obj, "y", t),
    scale: sampleProperty(obj, "scale", t),
    rotation: sampleProperty(obj, "rotation", t),
    opacity: sampleProperty(obj, "opacity", t),
  };
}

export function objectEnd(obj: SceneObject, sceneDuration: number): number {
  return obj.end === null ? sceneDuration : Math.min(obj.end, sceneDuration);
}

export function isObjectVisible(obj: SceneObject, t: number, sceneDuration: number): boolean {
  if (obj.hidden) return false;
  // The last frame of a scene is inclusive so a paused playhead at the end still shows it.
  const end = objectEnd(obj, sceneDuration);
  return t >= obj.start && (t < end || (end >= sceneDuration && t <= sceneDuration));
}

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

export function cameraAt(scene: Scene, t: number): CameraState {
  const kfs = scene.camera;
  if (kfs.length === 0) return { x: 0.5, y: 0.5, zoom: 1 };
  const sorted = kfs.length > 1 ? [...kfs].sort((a, b) => a.t - b.t) : kfs;
  if (t <= sorted[0].t) return { x: sorted[0].x, y: sorted[0].y, zoom: sorted[0].zoom };
  const last = sorted[sorted.length - 1];
  if (t >= last.t) return { x: last.x, y: last.y, zoom: last.zoom };
  let i = 1;
  while (sorted[i].t < t) i++;
  const a = sorted[i - 1];
  const b = sorted[i];
  const p = getEase(b.ease ?? "power2.inOut")((t - a.t) / (b.t - a.t));
  return { x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p), zoom: lerp(a.zoom, b.zoom, p) };
}

/** World (stage px) -> view (stage px) matrix for a camera state. */
export function cameraMatrix(cam: CameraState, stage: StageSize): Matrix {
  const z = cam.zoom;
  return [z, 0, 0, z, stage.width / 2 - cam.x * stage.width * z, stage.height / 2 - cam.y * stage.height * z];
}

/** Offsets / alphas for the incoming and outgoing scene layers during a transition. */
export function transitionLayers(
  type: Transition["type"],
  progress: number,
  stage: StageSize,
): { incoming: { x: number; y: number; alpha: number }; outgoing: { x: number; y: number; alpha: number } } {
  const p = getEase("power2.inOut")(clamp(progress, 0, 1));
  const still = { x: 0, y: 0, alpha: 1 };
  switch (type) {
    case "fade":
      return { incoming: { x: 0, y: 0, alpha: p }, outgoing: still };
    case "slide-left":
      return { incoming: { x: stage.width * (1 - p), y: 0, alpha: 1 }, outgoing: { x: -stage.width * p, y: 0, alpha: 1 } };
    case "slide-right":
      return { incoming: { x: -stage.width * (1 - p), y: 0, alpha: 1 }, outgoing: { x: stage.width * p, y: 0, alpha: 1 } };
    case "slide-up":
      return { incoming: { x: 0, y: stage.height * (1 - p), alpha: 1 }, outgoing: { x: 0, y: -stage.height * p, alpha: 1 } };
    case "slide-down":
      return { incoming: { x: 0, y: -stage.height * (1 - p), alpha: 1 }, outgoing: { x: 0, y: stage.height * p, alpha: 1 } };
    default:
      return { incoming: still, outgoing: { x: 0, y: 0, alpha: 0 } };
  }
}

/** Height in rig units of an adult; shorter rigs (children) keep their relative size on stage. */
export const RIG_REFERENCE_HEIGHT = 440;

/** Rig units -> stage px for a character object. */
export function characterScale(_rig: CharacterRig, scale: number, stage: StageSize): number {
  return (scale * CHARACTER_HEIGHT_FRACTION * stage.height) / RIG_REFERENCE_HEIGHT;
}

/** Root matrix placing the rig origin (ground point between the feet) on the stage. */
export function characterRootMatrix(obj: CharacterObject, tr: ObjectTransform, rig: CharacterRig, stage: StageSize): Matrix {
  const k = characterScale(rig, tr.scale, stage);
  return compose({
    x: tr.x * stage.width,
    y: tr.y * stage.height,
    rotation: tr.rotation,
    scaleX: obj.flipX ? -k : k,
    scaleY: k,
  });
}

/**
 * Mouth shape for a character at scene time `t`:
 * 1. a voice clip assigned to the character (Rhubarb cues, or a procedural flap if it has none),
 * 2. otherwise a visible speech bubble targeting the character,
 * 3. otherwise null (not speaking).
 */
export function visemeFor(scene: Scene, obj: CharacterObject, t: number): Viseme | null {
  const seed = hashString(obj.id);
  for (const a of scene.audio) {
    if (a.characterObjectId !== obj.id || a.muted) continue;
    if (t < a.start || t >= a.start + a.duration) continue;
    const local = t - a.start + a.offset;
    return a.mouthCues ? visemeAt(a.mouthCues, local) : proceduralViseme(t - a.start, seed);
  }
  for (const o of scene.objects) {
    if (o.type !== "text" || o.style !== "speech" || o.targetId !== obj.id) continue;
    if (!isObjectVisible(o, t, scene.duration)) continue;
    // Talk for as long as it takes to "say" the text, then close the mouth.
    const speakFor = Math.max(0.6, o.text.length / 15);
    const local = t - o.start;
    return local < speakFor ? proceduralViseme(local, seed) : "X";
  }
  return null;
}

export function characterInputFor(scene: Scene, obj: CharacterObject, t: number): CharacterInput {
  return {
    time: t,
    baseClip: obj.animation,
    segments: obj.animations,
    baseExpression: obj.expression,
    expressionSegments: obj.expressions,
    viseme: visemeFor(scene, obj, t),
    seed: hashString(obj.id),
    hairStyle: obj.customization.hairStyle,
  };
}

/** The character object holding `prop`, or null when it is free-standing (or the holder is gone). */
export function holderOf(scene: Scene, prop: PropObject): CharacterObject | null {
  if (!prop.holderId) return null;
  const holder = scene.objects.find((o) => o.id === prop.holderId);
  return holder && holder.type === "character" ? holder : null;
}

/** A held prop is shown only while both it and its holder are on stage. */
export function isSceneObjectVisible(scene: Scene, obj: SceneObject, t: number): boolean {
  if (!isObjectVisible(obj, t, scene.duration)) return false;
  const holder = obj.type === "prop" ? holderOf(scene, obj) : null;
  return !holder || isObjectVisible(holder, t, scene.duration);
}

/** Palm centre below the wrist joint, as a fraction of the rig height. */
const GRIP_FRACTION = 0.03;

/**
 * Transform of a prop held in a character's hand at scene time `t`, or null
 * when the prop is not held (use objectTransformAt then).
 *
 * - x / y: the holder's palm (normalised stage position); the prop is drawn
 *   CENTRED there, unlike a free prop which stands on its x / y.
 * - scale: the prop's own scale times the holder's, so it grows with them.
 * - rotation: the prop stays upright relative to the holder and only tips with
 *   the wrist (the hand bone's own rotation), e.g. a cup while drinking.
 * - opacity: the prop's own times the holder's.
 */
export function heldPropTransform(
  scene: Scene,
  prop: PropObject,
  t: number,
  stage: StageSize,
  rigOf: (characterId: string) => CharacterRig | undefined,
): ObjectTransform | null {
  const holder = holderOf(scene, prop);
  const rig = holder ? rigOf(holder.characterId) : undefined;
  if (!holder || !rig) return null;
  const own = objectTransformAt(prop, t);
  const body = objectTransformAt(holder, t);
  const frame = evaluateCharacter(rig, characterInputFor(scene, holder, t), characterRootMatrix(holder, body, rig, stage));
  const bone = prop.holderHand === "left" ? "handL" : "handR";
  const palm = apply(frame.world[bone], 0, rig.height * GRIP_FRACTION);
  const wrist = (frame.pose[bone]?.rotation ?? 0) * (holder.flipX ? -1 : 1);
  return {
    x: palm.x / stage.width,
    y: palm.y / stage.height,
    scale: own.scale * body.scale,
    rotation: own.rotation + body.rotation + wrist,
    opacity: own.opacity * body.opacity,
  };
}

export interface TextAnimationState {
  opacity: number;
  scale: number;
  /** Vertical offset in stage px. */
  dy: number;
  /** Number of characters to show (Infinity = all). */
  visibleChars: number;
}

export const TEXT_INTRO_SECONDS = 0.35;
export const TYPEWRITER_CPS = 28;

export function textAnimationAt(obj: TextObject, t: number): TextAnimationState {
  const local = t - obj.start;
  const p = clamp(local / TEXT_INTRO_SECONDS, 0, 1);
  switch (obj.animation) {
    case "fade":
      return { opacity: p, scale: 1, dy: 0, visibleChars: Infinity };
    case "pop":
      return { opacity: clamp(p * 3, 0, 1), scale: Math.max(0.01, getEase("back.out(1.7)")(p)), dy: 0, visibleChars: Infinity };
    case "slide-up":
      return { opacity: p, scale: 1, dy: (1 - getEase("power2.out")(p)) * 60, visibleChars: Infinity };
    case "typewriter":
      return { opacity: 1, scale: 1, dy: 0, visibleChars: Math.max(0, Math.floor(local * TYPEWRITER_CPS)) };
    default:
      return { opacity: 1, scale: 1, dy: 0, visibleChars: Infinity };
  }
}

/** Objects of a scene in draw order (stable for equal z). */
export function drawOrder(scene: Scene): SceneObject[] {
  return scene.objects.map((o, i) => ({ o, i })).sort((a, b) => a.o.z - b.o.z || a.i - b.i).map((e) => e.o);
}
