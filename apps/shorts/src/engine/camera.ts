// Camera rules for every short, measured targets from the reference study:
//  - a key is either a hard cut (big jumps only) or a smootherstep glide of 18-40 frames;
//  - no hold is ever static: between keys the camera creeps toward its target by 0.15-0.35 % of the distance per
//    frame, and by 0.6 %/f while a punch word is spoken;
//  - rolls are a few degrees and belong to the key; there is no hand-held float;
//  - an impact is a kick: an offset that flips sign every frame and dies out over 7 frames.
// Everything is a pure function of the frame number, so any frame renders the same on its own.
import type { Cam, V3 } from "./types";

export type CamKey = {
  /** Frame at which this framing starts (a cut) or at which the glide toward it starts. */
  f: number;
  pos: V3; look: V3;
  fov?: number;
  /** Degrees; positive rolls the horizon clockwise. */
  roll?: number;
  /** Hard cut. The first key of a shot is always a cut. */
  cut?: boolean;
  /** Glide length in frames, clamped to 18-40. Default 24. */
  dur?: number;
  /** Creep while holding this key, % of the camera-target distance per frame. Default 0.25. Negative pulls out. */
  creep?: number;
};
export type Kick = { f: number; /** metres of vertical throw at the look target on the first frame */ amp: number };
export type Punch = [from: number, to: number];

export const GLIDE_MIN = 18, GLIDE_MAX = 40, CREEP = 0.25, CREEP_PUNCH = 0.6, KICK_FRAMES = 7;
export const smootherstep = (x: number) => { const u = Math.max(0, Math.min(1, x)); return u * u * u * (u * (u * 6 - 15) + 10); };
const glide = (k: CamKey) => Math.max(GLIDE_MIN, Math.min(GLIDE_MAX, k.dur ?? 24));
const mix = (a: number, b: number, u: number) => a + (b - a) * u;
const mix3 = (a: V3, b: V3, u: number): V3 => [mix(a[0], b[0], u), mix(a[1], b[1], u), mix(a[2], b[2], u)];

/** Frames of creep collected in [from, to): punch frames count 0.6 / |creep| times as much. */
function creepFrames(from: number, to: number, rate: number, punches: Punch[]) {
  let n = Math.max(0, to - from);
  if (rate === 0) return 0;
  for (const [a, b] of punches) n += Math.max(0, Math.min(to, b) - Math.max(from, a)) * (CREEP_PUNCH / Math.abs(rate) - 1);
  return n;
}

/** The framing of key k at frame f, with its creep applied since the key was reached. */
function held(k: CamKey, f: number, arrived: number, punches: Punch[]): Cam {
  const rate = k.creep ?? CREEP, n = creepFrames(arrived, f, rate, punches);
  const scale = Math.pow(1 - Math.abs(rate) / 100, n), u = rate >= 0 ? 1 - scale : 1 - 1 / scale; // share of the way to the target
  return { pos: mix3(k.pos, k.look, u), look: k.look, fov: k.fov ?? 40, roll: ((k.roll ?? 0) * Math.PI) / 180 };
}

/** Camera of one shot at frame f. `keys` are in frame order; keys[0].f is the shot's first frame. */
export function camTrack(keys: CamKey[], f: number, punches: Punch[] = [], kicks: Kick[] = []): Cam {
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1].f <= f) i++;
  const k = keys[i], isCut = i === 0 || k.cut, d = isCut ? 0 : glide(k);
  let c = held(k, Math.max(f, k.f + d), k.f + d, punches);
  if (!isCut && f < k.f + d) {
    const p = keys[i - 1], pd = i - 1 === 0 || p.cut ? 0 : glide(p);
    const from = held(p, f, p.f + pd, punches), to = held(k, k.f + d, k.f + d, punches), u = smootherstep((f - k.f) / d);
    c = { pos: mix3(from.pos, to.pos, u), look: mix3(from.look, to.look, u), fov: mix(from.fov, to.fov, u), roll: mix(from.roll, to.roll, u) };
  }
  for (const kick of kicks) {
    const n = f - kick.f;
    if (n < 0 || n >= KICK_FRAMES) continue;
    const a = kick.amp * (n % 2 ? -1 : 1) * (1 - n / KICK_FRAMES);
    c = { ...c, look: [c.look[0], c.look[1] + a, c.look[2]], pos: [c.pos[0], c.pos[1] + a * 0.35, c.pos[2]] };
  }
  return c;
}

/** Apparent size change per frame in percent (distance ratio), used by the tests and the QA of a shot plan. */
export function pushRate(a: Cam, b: Cam) {
  const d = (c: Cam) => Math.hypot(c.pos[0] - c.look[0], c.pos[1] - c.look[1], c.pos[2] - c.look[2]) * Math.tan((c.fov * Math.PI) / 360);
  return (d(a) / d(b) - 1) * 100;
}
