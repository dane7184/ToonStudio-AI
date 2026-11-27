/**
 * Deterministic character runtime: (rig, input, time) -> pose + slot selection
 * + world matrices. No hidden state, no clocks: the same input always produces
 * the same frame, which is what lets the editor preview and the exporter agree.
 */
import type { Viseme } from "@toonstudio/shared-types";
import { blendPoses, clipTime, getClip, sampleClip } from "./clips";
import { getEase } from "./easing";
import { getExpression, type BrowPose } from "./expressions";
import { apply, compose, hash01, IDENTITY, lerp, multiply, REST, type Matrix } from "./math";
import { computeWorld, type CharacterRig, type Pose } from "./rig";

export interface ClipSegment {
  clip: string;
  start: number;
  duration: number;
  speed?: number;
  loop?: boolean;
}

export interface ExpressionSpan {
  expression: string;
  start: number;
  duration: number;
}

export interface CharacterInput {
  /** Seconds, local to the scene the character lives in. */
  time: number;
  baseClip: string;
  segments: readonly ClipSegment[];
  baseExpression: string;
  expressionSegments: readonly ExpressionSpan[];
  /** Active lip-sync mouth shape, or null when the character is not speaking. */
  viseme: Viseme | null;
  /** Per-character seed so two characters do not blink in unison. */
  seed: number;
  hairStyle?: string;
  blink?: boolean;
  breathing?: boolean;
  headSway?: boolean;
}

export interface CharacterFrame {
  pose: Pose;
  slots: Record<string, string>;
  world: Record<string, Matrix>;
  expression: string;
  clip: string;
}

export const CLIP_BLEND_SECONDS = 0.28;
export const EXPRESSION_BLEND_SECONDS = 0.16;
const BLINK_PERIOD = 3.4;
const BLINK_JITTER = 1.8;
const BLINK_LENGTH = 0.13;
const REFERENCE_HEIGHT = 440;

interface ActiveState {
  clip: string;
  /** When this state became active (-Infinity for the base clip from t=0). */
  start: number;
  speed: number;
  loop: boolean | undefined;
  base: boolean;
}

function stateAt(input: CharacterInput, t: number): ActiveState {
  let active: ClipSegment | null = null;
  let lastEnd = -Infinity;
  for (const s of input.segments) {
    const end = s.start + s.duration;
    if (t >= s.start && t < end) {
      if (!active || s.start >= active.start) active = s;
    } else if (end <= t && end > lastEnd) {
      lastEnd = end;
    }
  }
  if (active) return { clip: active.clip, start: active.start, speed: active.speed ?? 1, loop: active.loop, base: false };
  return { clip: input.baseClip, start: lastEnd, speed: 1, loop: undefined, base: true };
}

function samplePose(state: ActiveState, t: number, unit: number): Pose {
  const c = getClip(state.clip);
  const local = state.base ? t : (t - state.start) * state.speed;
  return sampleClip(c, clipTime(c, local, state.loop ?? c.loop), unit);
}

function expressionAt(input: CharacterInput, t: number, clipExpression: string | undefined): { id: string; start: number } {
  let seg: ExpressionSpan | null = null;
  let lastEnd = -Infinity;
  for (const s of input.expressionSegments) {
    const end = s.start + s.duration;
    if (t >= s.start && t < end) {
      if (!seg || s.start >= seg.start) seg = s;
    } else if (end <= t && end > lastEnd) lastEnd = end;
  }
  if (seg) return { id: seg.expression, start: seg.start };
  return { id: clipExpression ?? input.baseExpression, start: lastEnd };
}

/** True while the eyes are shut by the automatic blink. */
export function isBlinking(time: number, seed: number): boolean {
  if (time < 0) return false;
  const n = Math.floor(time / BLINK_PERIOD);
  for (let i = n - 1; i <= n; i++) {
    if (i < 0) continue;
    const at = i * BLINK_PERIOD + 0.6 + hash01(seed, i) * BLINK_JITTER;
    if (time >= at && time < at + BLINK_LENGTH) return true;
  }
  return false;
}

function mixBrow(a: BrowPose, b: BrowPose, k: number): BrowPose {
  return { rotation: lerp(a.rotation, b.rotation, k), y: lerp(a.y, b.y, k) };
}

export function evaluateCharacter(rig: CharacterRig, input: CharacterInput, rootMatrix: Matrix = IDENTITY): CharacterFrame {
  const t = Math.max(0, input.time);
  const unit = rig.height / REFERENCE_HEIGHT;
  const phase = hash01(input.seed, 7) * Math.PI * 2;

  // 1. Body pose from the active clip, cross-faded from the previous one.
  const cur = stateAt(input, t);
  let pose = samplePose(cur, t, unit);
  const sinceStart = t - cur.start;
  if (sinceStart < CLIP_BLEND_SECONDS && cur.start > 1e-6) {
    const prev = stateAt(input, cur.start - 1e-4);
    if (prev.clip !== cur.clip) {
      const alpha = getEase("sine.inOut")(sinceStart / CLIP_BLEND_SECONDS);
      pose = blendPoses(samplePose(prev, t, unit), pose, alpha);
    }
  }
  pose = { ...pose };
  const bone = (id: string) => (pose[id] = { ...(pose[id] ?? REST) });

  // 2. Procedural layers.
  const speaking = input.viseme !== null && input.viseme !== "X";
  if (input.breathing !== false) {
    const b = Math.sin((t * Math.PI * 2) / 3.2 + phase);
    const torso = bone("torso");
    torso.scaleY *= 1 + 0.012 * b;
    bone("armUpperL").y -= 0.9 * b * unit;
    bone("armUpperR").y -= 0.9 * b * unit;
  }
  if (input.headSway !== false) {
    const head = bone("head");
    head.rotation += 1.1 * Math.sin(t * 0.83 + phase);
    if (speaking) {
      head.rotation += 1.0 * Math.sin(t * 7.1 + phase);
      head.y += 0.9 * Math.sin(t * 11.3 + phase) * unit;
    }
  }

  if (hasTail(rig)) {
    // Optional "tail" bone: a slow sway, quicker while speaking.
    bone("tail").rotation += 7 * Math.sin(t * (speaking ? 9 : 2.6) + phase);
  }

  // 3. Face.
  const clipExpr = getClip(cur.clip).expression;
  const exprNow = expressionAt(input, t, clipExpr);
  const expr = getExpression(exprNow.id);
  let browL = expr.browL;
  let browR = expr.browR;
  const exprAge = t - exprNow.start;
  if (exprAge < EXPRESSION_BLEND_SECONDS && exprNow.start > 1e-6) {
    const prevClip = getClip(stateAt(input, exprNow.start - 1e-4).clip).expression;
    const before = getExpression(expressionAt(input, exprNow.start - 1e-4, prevClip).id);
    const k = exprAge / EXPRESSION_BLEND_SECONDS;
    browL = mixBrow(before.browL, expr.browL, k);
    browR = mixBrow(before.browR, expr.browR, k);
  }
  const bl = bone("browL");
  bl.rotation += browL.rotation;
  bl.y += browL.y * unit;
  const br = bone("browR");
  br.rotation += browR.rotation;
  br.y += browR.y * unit;

  const slots: Record<string, string> = { ...rig.slots };
  if (input.hairStyle && rig.hairStyles.some((h) => h.id === input.hairStyle)) slots.hair = input.hairStyle;
  slots.eyes = expr.eyes;
  if (expr.blink && input.blink !== false && isBlinking(t, input.seed)) slots.eyes = "closed";
  slots.mouth = speaking ? (input.viseme as string) : expr.mouth;
  slots.faceFx = expr.fx;

  // 4. Plant the feet: evaluate the body, find the lowest sole, shift it to y = 0.
  const rootPose = pose.root ?? REST;
  const bodyPose: Pose = { ...pose, root: REST };
  const local = computeWorld(rig, bodyPose);
  const sole = rig.height * 0.045;
  const lowest = Math.max(apply(local.footL, 0, sole).y, apply(local.footR, 0, sole).y);
  const restLocal = restSoleY(rig);
  const groundShift = restLocal - lowest;
  const placed = multiply(
    rootMatrix,
    compose({ x: rootPose.x, y: rootPose.y + groundShift, rotation: rootPose.rotation, scaleX: rootPose.scaleX, scaleY: rootPose.scaleY }),
  );
  const world: Record<string, Matrix> = {};
  for (const id in local) world[id] = multiply(placed, local[id]);

  return { pose, slots, world, expression: expr.id, clip: cur.clip };
}

const tailCache = new WeakMap<CharacterRig, boolean>();
function hasTail(rig: CharacterRig): boolean {
  let v = tailCache.get(rig);
  if (v === undefined) {
    v = rig.bones.some((b) => b.id === "tail");
    tailCache.set(rig, v);
  }
  return v;
}

const restSoleCache = new WeakMap<CharacterRig, number>();
/** Sole height of the rest pose; planting keeps the lowest foot at this level. */
function restSoleY(rig: CharacterRig): number {
  let v = restSoleCache.get(rig);
  if (v === undefined) {
    const w = computeWorld(rig, {});
    const sole = rig.height * 0.045;
    v = Math.max(apply(w.footL, 0, sole).y, apply(w.footR, 0, sole).y);
    restSoleCache.set(rig, v);
  }
  return v;
}
