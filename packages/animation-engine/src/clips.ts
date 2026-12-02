/**
 * Keyframed animation clips. Clips are plain data, target the standard bone
 * ids and are therefore reusable across every rig.
 *
 * Conventions
 * - "L" / "R" are SCREEN left / right of the unflipped character.
 * - Rotation in degrees, clockwise. A limb hanging down swings towards screen
 *   left with positive rotation: the L arm raises outward with +, the R arm with -.
 * - x / y offsets are in rig units for a 440 unit tall character and are scaled
 *   to the actual rig height at evaluation time.
 * - Feet are planted on the ground automatically (see character.ts); the
 *   "root" track then moves the whole planted figure (jumps, hops).
 */
import { DEFAULT_EASE, getEase } from "./easing";
import { lerp, REST, type Transform } from "./math";
import type { Pose } from "./rig";

export type Channel = "rotation" | "x" | "y" | "scaleX" | "scaleY";
export interface ClipKey {
  t: number;
  v: number;
  /** Ease used to arrive at this key. */
  ease?: string;
}
export type ClipTracks = Record<string, Partial<Record<Channel, ClipKey[]>>>;

export interface AnimationClip {
  id: string;
  name: string;
  category: "basic" | "movement" | "gesture" | "emotion";
  duration: number;
  loop: boolean;
  /** Expression applied while the clip plays (unless the user overrides it). */
  expression?: string;
  tracks: ClipTracks;
}

type K = [t: number, v: number, ease?: string];
const keys = (...ks: K[]): ClipKey[] => ks.map(([t, v, ease]) => (ease ? { t, v, ease } : { t, v }));
/** Constant value for the whole clip. */
const hold = (v: number): ClipKey[] => [{ t: 0, v }];
/** Oscillate a -> b -> a `cycles` times over `duration`. */
function osc(duration: number, a: number, b: number, cycles = 1, phase = 0): ClipKey[] {
  const out: ClipKey[] = [];
  const half = duration / cycles / 2;
  const n = cycles * 2;
  for (let i = 0; i <= n; i++) out.push({ t: i * half, v: (i + phase) % 2 === 0 ? a : b });
  return out;
}

function clip(
  id: string,
  name: string,
  category: AnimationClip["category"],
  duration: number,
  loop: boolean,
  tracks: ClipTracks,
  expression?: string,
): AnimationClip {
  return { id, name, category, duration, loop, tracks, expression };
}

const idle = clip("idle", "Idle", "basic", 4, true, {
  armUpperL: { rotation: osc(4, 6, 9) },
  armUpperR: { rotation: osc(4, -6, -9) },
  armLowerL: { rotation: osc(4, -5, -8) },
  armLowerR: { rotation: osc(4, 5, 8) },
  head: { rotation: keys([0, 0], [1, 1.5], [2, 0], [3, -1.5], [4, 0]) },
  torso: { rotation: keys([0, 0], [2, 0.6], [4, 0]) },
});

const standing = clip("standing", "Standing", "basic", 4, true, {
  armUpperL: { rotation: hold(3) },
  armUpperR: { rotation: hold(-3) },
  armLowerL: { rotation: hold(-2) },
  armLowerR: { rotation: hold(2) },
  head: { rotation: keys([0, 0], [2, 0.8], [4, 0]) },
});

const W = 0.9;
const walking = clip("walking", "Walking", "movement", W, true, {
  legUpperL: { scaleY: keys([0, 1], [W * 0.25, 0.72], [W * 0.5, 1], [W, 1]), rotation: keys([0, 0], [W * 0.25, 5], [W * 0.5, 0], [W, 0]) },
  legLowerL: { scaleY: keys([0, 1], [W * 0.25, 0.8], [W * 0.5, 1], [W, 1]) },
  legUpperR: { scaleY: keys([0, 1], [W * 0.5, 1], [W * 0.75, 0.72], [W, 1]), rotation: keys([0, 0], [W * 0.5, 0], [W * 0.75, -5], [W, 0]) },
  legLowerR: { scaleY: keys([0, 1], [W * 0.5, 1], [W * 0.75, 0.8], [W, 1]) },
  armUpperL: { rotation: osc(W, 20, -4) },
  armUpperR: { rotation: osc(W, 4, -20) },
  armLowerL: { rotation: osc(W, -28, -8) },
  armLowerR: { rotation: osc(W, 8, 28) },
  hips: { x: osc(W, -3, 3), rotation: osc(W, -1.5, 1.5) },
  torso: { rotation: osc(W, 2.5, -2.5) },
  head: { rotation: osc(W, -1.5, 1.5) },
  root: { y: osc(W, 0, -5, 2) },
});

const R = 0.5;
const running = clip("running", "Running", "movement", R, true, {
  legUpperL: { scaleY: keys([0, 1], [R * 0.25, 0.5], [R * 0.5, 1], [R, 1]), rotation: keys([0, 0], [R * 0.25, 9], [R * 0.5, 0], [R, 0]) },
  legLowerL: { scaleY: keys([0, 1], [R * 0.25, 0.7], [R * 0.5, 1], [R, 1]) },
  legUpperR: { scaleY: keys([0, 1], [R * 0.5, 1], [R * 0.75, 0.5], [R, 1]), rotation: keys([0, 0], [R * 0.5, 0], [R * 0.75, -9], [R, 0]) },
  legLowerR: { scaleY: keys([0, 1], [R * 0.5, 1], [R * 0.75, 0.7], [R, 1]) },
  armUpperL: { rotation: osc(R, 34, -6) },
  armUpperR: { rotation: osc(R, 6, -34) },
  armLowerL: { rotation: osc(R, -95, -70) },
  armLowerR: { rotation: osc(R, 70, 95) },
  hips: { x: osc(R, -4, 4), rotation: osc(R, -3, 3) },
  torso: { rotation: osc(R, 5, -5), y: hold(2) },
  head: { rotation: osc(R, -3, 3) },
  root: { y: osc(R, 0, -16, 2) },
});

const talking = clip("talking", "Talking", "gesture", 3.2, true, {
  armUpperR: { rotation: keys([0, -24], [0.5, -34], [1.1, -26], [1.7, -36], [2.4, -28], [3.2, -24]) },
  armLowerR: { rotation: keys([0, -108], [0.5, -124], [1.1, -112], [1.7, -128], [2.4, -114], [3.2, -108]) },
  handR: { rotation: keys([0, 0], [0.5, -12], [1.1, 6], [1.7, -12], [2.4, 4], [3.2, 0]) },
  armUpperL: { rotation: keys([0, 8], [1.4, 8], [1.9, 22], [2.6, 20], [3.2, 8]) },
  armLowerL: { rotation: keys([0, -8], [1.4, -8], [1.9, 96], [2.6, 104], [3.2, -8]) },
  head: { rotation: keys([0, 0], [0.5, 2.5], [1.1, -1], [1.7, 2], [2.4, -2], [3.2, 0]), y: osc(3.2, 0, 1.5, 4) },
  torso: { rotation: keys([0, 0], [1.6, 1.2], [3.2, 0]) },
});

const sitting = clip("sitting", "Sitting", "basic", 4, true, {
  legUpperL: { scaleY: hold(0.36), rotation: hold(4) },
  legUpperR: { scaleY: hold(0.36), rotation: hold(-4) },
  armUpperL: { rotation: hold(5) },
  armUpperR: { rotation: hold(-5) },
  armLowerL: { rotation: osc(4, -9, -11) },
  armLowerR: { rotation: osc(4, 9, 11) },
  head: { rotation: keys([0, 0], [1, 1.2], [2, 0], [3, -1.2], [4, 0]) },
});

const J = 1.3;
const jumping = clip("jumping", "Jumping", "movement", J, true, {
  legUpperL: { scaleY: keys([0, 1], [0.25, 0.72, "power2.out"], [0.42, 1, "power2.in"], [0.7, 0.8], [0.95, 1], [1.08, 0.8, "power2.out"], [J, 1]) },
  legUpperR: { scaleY: keys([0, 1], [0.25, 0.72, "power2.out"], [0.42, 1, "power2.in"], [0.7, 0.8], [0.95, 1], [1.08, 0.8, "power2.out"], [J, 1]) },
  legLowerL: { scaleY: keys([0, 1], [0.25, 0.8, "power2.out"], [0.42, 1, "power2.in"], [0.7, 0.85], [0.95, 1], [1.08, 0.86, "power2.out"], [J, 1]) },
  legLowerR: { scaleY: keys([0, 1], [0.25, 0.8, "power2.out"], [0.42, 1, "power2.in"], [0.7, 0.85], [0.95, 1], [1.08, 0.86, "power2.out"], [J, 1]) },
  root: { y: keys([0, 0], [0.38, 0], [0.7, -120, "power2.out"], [0.98, 0, "power2.in"], [J, 0]) },
  armUpperL: { rotation: keys([0, 8], [0.25, 26], [0.6, 150, "power2.out"], [0.9, 120], [1.1, 20], [J, 8]) },
  armUpperR: { rotation: keys([0, -8], [0.25, -26], [0.6, -150, "power2.out"], [0.9, -120], [1.1, -20], [J, -8]) },
  armLowerL: { rotation: keys([0, -6], [0.6, 10], [J, -6]) },
  armLowerR: { rotation: keys([0, 6], [0.6, -10], [J, 6]) },
  torso: { scaleY: keys([0, 1], [0.25, 0.96], [0.5, 1.03], [0.98, 1], [1.08, 0.96], [J, 1]) },
  head: { rotation: keys([0, 0], [0.25, 3], [0.6, -4], [1.08, 3], [J, 0]) },
}, "happy");

const waving = clip("waving", "Waving", "gesture", 1.6, true, {
  armUpperR: { rotation: osc(1.6, -148, -156, 2) },
  armLowerR: { rotation: osc(1.6, -28, 22, 2) },
  handR: { rotation: osc(1.6, -14, 14, 2) },
  armUpperL: { rotation: hold(7) },
  armLowerL: { rotation: hold(-6) },
  head: { rotation: osc(1.6, 3, 5) },
  torso: { rotation: osc(1.6, -1.5, -0.5) },
}, "happy");

const thinking = clip("thinking", "Thinking", "gesture", 4, true, {
  armUpperR: { rotation: osc(4, 12, 14) },
  armLowerR: { rotation: osc(4, 152, 156) },
  handR: { rotation: osc(4, 0, 10, 4) },
  armUpperL: { rotation: hold(-4) },
  armLowerL: { rotation: hold(-78) },
  head: { rotation: keys([0, -6], [2, -8], [4, -6]), y: hold(1) },
  torso: { rotation: hold(-1.5) },
}, "thinking");

const crying = clip("crying", "Crying", "emotion", 1.2, true, {
  armUpperR: { rotation: osc(1.2, -104, -108, 2) },
  armLowerR: { rotation: osc(1.2, 204, 210, 2) },
  armUpperL: { rotation: osc(1.2, 104, 108, 2) },
  armLowerL: { rotation: osc(1.2, -204, -210, 2) },
  head: { rotation: osc(1.2, 2, -2), y: osc(1.2, 5, 8, 4) },
  torso: { y: osc(1.2, 0, 3, 4), scaleY: osc(1.2, 0.98, 1, 4) },
}, "crying");

const laughing = clip("laughing", "Laughing", "emotion", 0.8, true, {
  armUpperL: { rotation: hold(-6) },
  armLowerL: { rotation: osc(0.8, -84, -78, 2) },
  armUpperR: { rotation: hold(6) },
  armLowerR: { rotation: osc(0.8, 84, 78, 2) },
  head: { rotation: osc(0.8, -7, -4, 2), y: osc(0.8, 0, -3, 4) },
  torso: { scaleY: osc(0.8, 1, 0.965, 4), rotation: osc(0.8, -1, 1) },
  root: { y: osc(0.8, 0, -4, 4) },
}, "laughing");

const D = 2;
const dancing = clip("dancing", "Dancing", "movement", D, true, {
  hips: { x: osc(D, -10, 10, 2), rotation: osc(D, -4, 4, 2) },
  torso: { rotation: osc(D, 6, -6, 2) },
  head: { rotation: osc(D, -5, 5, 2) },
  armUpperL: { rotation: osc(D, 130, 60, 2) },
  armLowerL: { rotation: osc(D, 30, -60, 2) },
  armUpperR: { rotation: osc(D, -60, -130, 2) },
  armLowerR: { rotation: osc(D, 60, -30, 2) },
  legUpperL: { scaleY: keys([0, 1], [0.25, 0.8], [0.5, 1], [1, 1], [1.25, 0.8], [1.5, 1], [D, 1]) },
  legUpperR: { scaleY: keys([0, 1], [0.5, 1], [0.75, 0.8], [1, 1], [1.5, 1], [1.75, 0.8], [D, 1]) },
  root: { y: osc(D, 0, -8, 4) },
}, "happy");

const pointing = clip("pointing", "Pointing", "gesture", 2.4, true, {
  armUpperR: { rotation: osc(2.4, -84, -88, 2) },
  armLowerR: { rotation: osc(2.4, -4, -8, 2) },
  handR: { rotation: hold(-4) },
  armUpperL: { rotation: hold(8) },
  armLowerL: { rotation: hold(-8) },
  torso: { rotation: hold(-2) },
  head: { rotation: osc(2.4, -3, -1) },
});

const C = 0.5;
const clapping = clip("clapping", "Clapping", "gesture", C, true, {
  armUpperL: { rotation: hold(-10) },
  armUpperR: { rotation: hold(10) },
  armLowerL: { rotation: keys([0, -158], [C * 0.45, -138, "power2.in"], [C, -158, "power2.out"]) },
  armLowerR: { rotation: keys([0, 158], [C * 0.45, 138, "power2.in"], [C, 158, "power2.out"]) },
  head: { rotation: osc(C, -1.5, 1.5), y: osc(C, 0, 1.5) },
  torso: { scaleY: osc(C, 1, 0.99) },
}, "happy");

const sleeping = clip("sleeping", "Sleeping", "emotion", 4.5, true, {
  head: { rotation: osc(4.5, 13, 16), y: osc(4.5, 3, 5) },
  torso: { rotation: hold(2.5), scaleY: osc(4.5, 1, 1.03) },
  armUpperL: { rotation: hold(4) },
  armUpperR: { rotation: hold(-2) },
  armLowerL: { rotation: hold(-3) },
  armLowerR: { rotation: hold(3) },
}, "sleepy");

const surprised = clip("surprised", "Surprised", "emotion", 2, true, {
  root: { y: keys([0, 0], [0.14, -22, "power2.out"], [0.32, 0, "power2.in"], [2, 0]) },
  armUpperL: { rotation: keys([0, 8], [0.18, 58, "back.out(2)"], [1.6, 54], [2, 8]) },
  armLowerL: { rotation: keys([0, -6], [0.18, 62, "back.out(2)"], [1.6, 58], [2, -6]) },
  armUpperR: { rotation: keys([0, -8], [0.18, -58, "back.out(2)"], [1.6, -54], [2, -8]) },
  armLowerR: { rotation: keys([0, 6], [0.18, -62, "back.out(2)"], [1.6, -58], [2, 6]) },
  head: { rotation: keys([0, 0], [0.18, -4], [2, 0]), y: keys([0, 0], [0.18, -3], [2, 0]) },
  torso: { scaleY: keys([0, 1], [0.18, 1.03], [0.5, 1], [2, 1]) },
}, "surprised");

const angry = clip("angry", "Angry", "emotion", 1.2, true, {
  armUpperL: { rotation: osc(1.2, 35, 37, 3) },
  armLowerL: { rotation: hold(-76) },
  armUpperR: { rotation: osc(1.2, -35, -37, 3) },
  armLowerR: { rotation: hold(76) },
  torso: { rotation: osc(1.2, -0.8, 0.8, 6), scaleY: osc(1.2, 1, 1.02, 2) },
  head: { y: hold(3), rotation: osc(1.2, -1, 1, 6) },
  legUpperR: { scaleY: keys([0, 1], [0.15, 0.86], [0.3, 1], [1.2, 1]) },
}, "angry");

// Eating: the R hand carries a bite from chest height to the mouth, then the
// head bobs through three chews while the hand comes back down.
const EAT = 2.4;
const eating = clip("eating", "Eating", "gesture", EAT, true, {
  armUpperR: { rotation: keys([0, 8], [0.5, 14, "power2.out"], [1, 14], [1.5, 8], [EAT, 8]) },
  armLowerR: { rotation: keys([0, 96], [0.5, 158, "power2.out"], [1, 158], [1.5, 96], [EAT, 96]) },
  handR: { rotation: keys([0, 0], [0.5, 12], [1, 12], [1.5, 0], [EAT, 0]) },
  armUpperL: { rotation: hold(-4) },
  armLowerL: { rotation: hold(-78) },
  head: {
    rotation: keys([0, 0], [0.5, -5], [1, -5], [1.5, 0], [EAT, 0]),
    y: keys([0, 0], [0.5, 2], [1, 2], [1.2, 0], [1.4, 2.5], [1.6, 0], [1.8, 2.5], [2, 0], [2.2, 2], [EAT, 0]),
  },
  torso: { rotation: keys([0, 0], [0.5, -1.5], [1, -1.5], [1.5, 0], [EAT, 0]) },
}, "happy");

// Drinking: lift the cup hand to the mouth, tip hand and head back for a long
// sip (the torso swells with each gulp), then lower it again.
const DRINK = 3;
const drinking = clip("drinking", "Drinking", "gesture", DRINK, true, {
  armUpperR: { rotation: keys([0, 8], [0.6, 18, "power2.out"], [1.9, 24], [2.5, 8], [DRINK, 8]) },
  armLowerR: { rotation: keys([0, 96], [0.6, 156, "power2.out"], [1.9, 162], [2.5, 96], [DRINK, 96]) },
  handR: { rotation: keys([0, 0], [0.6, 16], [1.9, 30], [2.5, 0], [DRINK, 0]) },
  armUpperL: { rotation: hold(6) },
  armLowerL: { rotation: hold(-6) },
  head: {
    rotation: keys([0, 0], [0.6, 3], [1.9, 9], [2.5, 0], [DRINK, 0]),
    y: keys([0, 0], [0.6, -1], [1.9, -3], [2.5, 0], [DRINK, 0]),
  },
  torso: { scaleY: keys([0, 1], [0.7, 1], [1, 1.02], [1.3, 1], [1.6, 1.02], [1.9, 1], [DRINK, 1]) },
});

export const CLIPS: Record<string, AnimationClip> = Object.fromEntries(
  [
    idle, walking, running, talking, sitting, standing, jumping, waving, thinking,
    crying, laughing, dancing, pointing, clapping, sleeping, surprised, angry,
    eating, drinking,
  ].map((c) => [c.id, c]),
);

export function getClip(id: string): AnimationClip {
  return CLIPS[id] ?? CLIPS.idle;
}

/** Interpolate one keyframe track at `time` (clamped to the first / last key). */
export function sampleTrack(track: ClipKey[], time: number): number {
  const n = track.length;
  if (n === 0) return 0;
  if (time <= track[0].t) return track[0].v;
  if (time >= track[n - 1].t) return track[n - 1].v;
  let i = 1;
  while (track[i].t < time) i++;
  const a = track[i - 1];
  const b = track[i];
  const span = b.t - a.t;
  if (span <= 0) return b.v;
  const p = getEase(b.ease ?? DEFAULT_EASE)((time - a.t) / span);
  return lerp(a.v, b.v, p);
}

/** Map an absolute time onto the clip (wrap when looping, clamp otherwise). */
export function clipTime(c: AnimationClip, time: number, loop: boolean = c.loop): number {
  if (time <= 0) return 0;
  if (loop) return time % c.duration;
  return Math.min(time, c.duration);
}

/** Evaluate a clip at `time`. Pure: same inputs always give the same pose. */
export function sampleClip(c: AnimationClip, time: number, unit = 1): Pose {
  const pose: Pose = {};
  for (const bone in c.tracks) {
    const channels = c.tracks[bone];
    const t: Transform = { ...REST };
    if (channels.rotation) t.rotation = sampleTrack(channels.rotation, time);
    if (channels.x) t.x = sampleTrack(channels.x, time) * unit;
    if (channels.y) t.y = sampleTrack(channels.y, time) * unit;
    if (channels.scaleX) t.scaleX = sampleTrack(channels.scaleX, time);
    if (channels.scaleY) t.scaleY = sampleTrack(channels.scaleY, time);
    pose[bone] = t;
  }
  return pose;
}

/** Blend two poses; bones missing from one side are treated as rest. */
export function blendPoses(a: Pose, b: Pose, alpha: number): Pose {
  if (alpha <= 0) return a;
  if (alpha >= 1) return b;
  const out: Pose = {};
  const ids = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const id of ids) {
    const pa = a[id] ?? REST;
    const pb = b[id] ?? REST;
    out[id] = {
      x: lerp(pa.x, pb.x, alpha),
      y: lerp(pa.y, pb.y, alpha),
      rotation: lerp(pa.rotation, pb.rotation, alpha),
      scaleX: lerp(pa.scaleX, pb.scaleX, alpha),
      scaleY: lerp(pa.scaleY, pb.scaleY, alpha),
    };
  }
  return out;
}
