// Shot plan of "The Lake That Went Down the Drain". Everything is timed to the narrator's words (words.json, made by
// scripts/shorts/voice.py): a shot starts 2 frames before its line, reactions land 0-3 frames before their word.
// This file is data: shots, light per shot, crossfades, the flash after the hook, camera keys, impact kicks,
// punch-word push-ins, depth of field per beat, foreground props, and the story's own clock (water level, whirlpool,
// rig). Re-run the voice stage and every frame number here follows the new timings.
import WORDS from "./words.json";
import { camTrack, type CamKey, type Kick, type Punch } from "../../engine/camera";
import type { Cam, Dof, Layer, Shot, V3 } from "../../engine/types";

export const FPS = 30;
const words = WORDS as [string, number, number, number][];
/** First frame of the nth occurrence of a word, minus `lead` frames so the picture lands just before the sound. */
export function W(word: string, nth = 1, lead = 2): number {
  let n = 0;
  for (const w of words) if (w[0] === word && ++n === nth) return Math.max(0, w[1] - lead);
  throw new Error(`story.ts: word "${word}" #${nth} is not in words.json`);
}
/** End frame of a word. */
export const WE = (word: string, nth = 1) => { let n = 0; for (const w of words) if (w[0] === word && ++n === nth) return w[2]; throw new Error(`no word ${word}`); };
const L = (line: number) => Math.max(0, words.find((w) => w[3] === line)![1] - 2);
export const TOTAL = words[words.length - 1][2] + 10; // the video ends on the last word

// ---------------- places ----------------
export const GY = 0.6;            // shore height above the calm water (water is y = 0)
export const LAKE_R = 104;
export const MINE: V3 = [3000, 0, 0];
export const KITCHEN: V3 = [-3000, 0, 0];
export const HEAD: V3 = [-150, GY, 40];    // mine headframe on the west shore
export const BOAT: V3 = [-18, 0, 88];      // the fisherman
export const CANAL_BOAT: V3 = [200, GY, 0];
export const SHORE: V3 = [20, GY, 112];    // where the crew lands
export const END: V3 = [-10, GY, 112];     // the last argument
const m = (o: V3, x: number, y: number, z: number): V3 => [o[0] + x, o[1] + y, o[2] + z];

// ---------------- shots ----------------
export const SHOTS: Shot[] = [
  { id: 1, a: 0, b: L(1), light: "day" },                       // hook: the whirlpool, mid-disaster
  { id: 2, a: L(1), b: L(2), light: "day" },                    // the calm lake, the fisherman
  { id: 3, a: L(2), b: L(3), light: "day" },                    // the crew drills; stuck
  { id: 4, a: L(3), b: L(4), light: "day" },                    // the rig leans
  { id: 5, a: L(4), b: W("watch"), light: "day" },              // seven men run for shore
  { id: 6, a: W("watch"), b: L(5), light: "day" },              // the rig vanishes
  { id: 7, a: L(5), b: L(6), light: "day" },                    // the water turns
  { id: 8, a: L(6), b: L(7), light: "day" },                    // tugboat, barges, land
  { id: 9, a: L(7), b: L(8), light: "day" },                    // the canal runs backwards; waterfall
  { id: 10, a: L(8), b: L(9), light: "day", sunAz: 120, sunEl: 55 },   // the salt mine; the drill comes through
  { id: 11, a: L(9), b: L(10), light: "day" },                  // all 55 out
  { id: 12, a: L(10), b: L(11), light: "day", sunAz: 120, sunEl: 55 }, // the lake comes in
  { id: 13, a: L(11), b: L(12), light: "day", sunAz: 120, sunEl: 55 }, // a small hole, in salt
  { id: 14, a: L(12), b: L(13), light: "day", sunAz: 130, sunEl: 50 }, // sugar cube under the tap
  { id: 15, a: L(13), b: L(14), light: "day", sunAz: 120, sunEl: 55 }, // the hole widens
  { id: 16, a: L(14), b: L(15), light: "golden", sunAz: -35, sunEl: 12 }, // the sea has filled it
  { id: 17, a: L(15), b: L(16), light: "golden", sunAz: 60, sunEl: 14 },  // 200 feet deep, and salty
  { id: 18, a: L(16), b: L(17), light: "golden", sunAz: -40, sunEl: 12 }, // nine barges pop up
  { id: 19, a: L(17), b: TOTAL, light: "golden", sunAz: 65, sunEl: 14 },  // who pulled the plug
];
/** Crossfade length in frames at the start of a shot: only where the place or the time changes. */
export const XFADE: Record<number, number> = { 10: 8, 11: 6, 12: 6, 14: 8, 15: 6, 16: 8 };
/** White flash (4 frames) as the hook ends. */
export const FLASH_AT = L(1) - 2;

export const shotAt = (f: number) => SHOTS.find((s) => f >= s.a && f < s.b) ?? SHOTS[SHOTS.length - 1];
export function layersAt(f: number): Layer[] {
  const s = shotAt(f), n = XFADE[s.id];
  if (n && f - s.a < n && s.id > 1) return [{ id: s.id - 1, alpha: 1 }, { id: s.id, alpha: (f - s.a + 1) / (n + 1) }];
  return [{ id: s.id, alpha: 1 }];
}

// ---------------- camera ----------------
const S = (id: number) => SHOTS[id - 1].a;
export const CAMS: Record<number, CamKey[]> = {
  1: [{ f: 0, pos: [44, 50, 72], look: [0, -5, 0], fov: 40, roll: 4, creep: 0.3 }],
  2: [
    { f: S(2), pos: [-34, 8, 150], look: [-6, 3, 20], fov: 40, creep: 0.2 },
    { f: W("ten") - 14, pos: m(BOAT, 4.2, 1.75, 8.6), look: m(BOAT, 0, 1.15, 0), fov: 34, dur: 30 },
  ],
  3: [
    { f: S(3), pos: [2.4, 5.5, 12.6], look: [0.45, 5.0, 4.4], fov: 36 },
    { f: W("when"), pos: [1.9, 5.45, 9.2], look: [0.3, 5.15, 4.4], fov: 36, dur: 20 },
  ],
  4: [{ f: S(4), pos: [-10, 1.6, 17], look: [0, 12.5, 0], fov: 44, roll: -4.6, creep: 0.32 }],
  5: [
    { f: S(5), pos: m(SHORE, 1.2, 0.95, 12.5), look: m(SHORE, 0, 0.8, 2), fov: 38 },
    { f: W("turn"), pos: m(SHORE, 0.6, 0.85, 9.2), look: m(SHORE, 0, 0.95, 2), fov: 38, dur: 20 },
  ],
  6: [
    { f: S(6), pos: [36, 7, 62], look: [0, 7, 0], fov: 36, roll: 4 },
    { f: W("into"), pos: [8, 2.8, 12.5], look: [0.5, 0.4, 1.5], fov: 36, dur: 24, roll: 0 },
  ],
  7: [
    { f: S(7), pos: [0, 74, 34], look: [0, 0, 0], fov: 40 },
    { f: S(7) + 8, pos: [0, 66, 30], look: [0, 0, 0], fov: 40, roll: 5, dur: 30 },
  ],
  8: [
    { f: S(8), pos: [62, 40, 78], look: [0, -3, 0], fov: 40 },
    { f: W("a", 5) - 4, pos: [40, 17, 44], look: [6, -3, 5], fov: 40, dur: 22 },
    { f: W("eleven") - 6, pos: [-58, 32, 62], look: [0, -5, 0], fov: 40, cut: true },
    { f: W("sixty-five") - 10, pos: [-4, 24, -26], look: [-33, -4, -80], fov: 42, cut: true, roll: -4 },
  ],
  9: [
    { f: S(9), pos: m(CANAL_BOAT, 9.5, 1.5, 6.5), look: m(CANAL_BOAT, 0, 0.75, 0), fov: 38 },
    { f: W("pours") - 4, pos: [38, -6, 36], look: [103.4, -23, 0], fov: 46, cut: true, roll: 4.2, creep: 0.2 },
  ],
  10: [
    { f: S(10), pos: m(MINE, -1.4, 1.5, 8.6), look: m(MINE, 0.1, 1.4, 0.5), fov: 40 },
    { f: W("and", 7) - 4, pos: m(MINE, -1.2, 1.2, 9.5), look: m(MINE, 0, 4.4, 0), fov: 44, dur: 20 },
  ],
  11: [
    { f: S(11), pos: m(HEAD, 1, 1.0, 21), look: m(HEAD, 0, 0.75, 6), fov: 40 },
    { f: W("miners") - 6, pos: m(HEAD, 2, 4.6, 29), look: m(HEAD, 0, 0.6, 5), fov: 40, dur: 24 },
  ],
  12: [{ f: S(12), pos: m(MINE, -5, 5.6, 20), look: m(MINE, 0, 2.6, 0), fov: 44, roll: 4.5, creep: 0.3 }],
  13: [
    { f: S(13), pos: m(MINE, 2.6, 1.3, 10.5), look: m(MINE, 0, 4.1, 0), fov: 46 },
    { f: W("but"), pos: m(MINE, 1.5, 2.6, 5.2), look: m(MINE, 0, 6.9, 0), fov: 40, dur: 22 },
  ],
  14: [
    { f: S(14), pos: m(KITCHEN, 0.75, 1.5, 1.9), look: m(KITCHEN, -0.12, 1.3, 0), fov: 34 },
    { f: W("the", 11) - 2, pos: m(KITCHEN, 0.42, 1.36, 1.0), look: m(KITCHEN, -0.02, 1.16, 0), fov: 34, dur: 20 },
  ],
  15: [
    { f: S(15), pos: m(MINE, 3.0, 1.5, 6.4), look: m(MINE, 0, 6.4, 0), fov: 40, creep: 0.2 },
    { f: W("so", 1) - 4, pos: m(MINE, 5.5, 2.6, 19), look: m(MINE, 0, 3.8, 0), fov: 44, dur: 26, roll: -4.2, creep: 0.2 },
  ],
  16: [
    { f: S(16), pos: [-46, 15, 166], look: [-4, 2, 20], fov: 40, creep: 0.2 },
    { f: W("the", 13) - 4, pos: [-30, 8, 146], look: [-4, 2, 20], fov: 40, dur: 36 },
  ],
  17: [
    { f: S(17), pos: m(BOAT, 4.4, 1.7, 8.2), look: m(BOAT, 0, 1.15, 0), fov: 34 },
    { f: W("and", 8) - 6, pos: m(BOAT, 3.2, 1.65, 5.8), look: m(BOAT, 0.55, 1.45, 0), fov: 34, dur: 18 },
  ],
  18: [
    { f: S(18), pos: [30, 15, 74], look: [-2, 0, 0], fov: 40 },
    { f: W("popped") - 8, pos: [24, 12, 60], look: [-2, 0.5, 0], fov: 40, dur: 24 },
  ],
  19: [
    { f: S(19), pos: m(END, 0.2, 0.95, 9.2), look: m(END, 0, 0.75, 0), fov: 36 },
    { f: W("who") - 6, pos: m(END, 0.1, 0.75, 4.6), look: m(END, 0, 0.12, 0.7), fov: 36, dur: 20 },
  ],
};
/** Impacts: the frame shakes for 7 frames, flipping sign every frame. */
export const KICKS: Kick[] = [
  { f: W("plug"), amp: 1.6 }, { f: W("stuck"), amp: 0.16 }, { f: W("vanish"), amp: 0.7 }, { f: W("tugboat"), amp: 0.9 },
  { f: W("barges"), amp: 1.2 }, { f: W("included"), amp: 1.1 }, { f: W("roof"), amp: 0.22 }, { f: W("through", 3), amp: 0.3 },
  { f: W("salty"), amp: 0.05 }, { f: W("popped"), amp: 0.5 },
];
/** Punch words: the push-in speeds up to 0.6 % per frame while they are spoken. */
export const PUNCH: Punch[] = [
  [W("plug"), WE("plug")], [W("stuck"), WE("stuck")], [W("ten", 2), WE("deep", 2)], [W("hundred"), WE("high")], [W("roof"), WE("roof")],
  [W("salt", 2), WE("salt", 2)], [W("eats"), WE("it", 5)], [W("salty"), WE("salty")], [W("plug", 2), TOTAL],
];
export const camAt = (id: number, f: number): Cam => camTrack(CAMS[id], f, PUNCH, KICKS.filter((k) => { const s = SHOTS[id - 1]; return k.f >= s.a && k.f < s.b; }));

// ---------------- lens ----------------
/** Blur at infinity in px at 1080 wide, per beat; wides and aerials stay sharp. Focus defaults to the camera target. */
const DOF: Record<number, (f: number) => Dof> = {
  2: (f) => (f > W("ten") ? { cInf: 11, focus: m(BOAT, 0, 1.4, 0) } : { cInf: 0 }),
  3: () => ({ cInf: 10, focus: [0.5, 5.4, 4.4] }),
  5: () => ({ cInf: 10, focus: m(SHORE, 0, 1.4, 2.5) }),
  9: (f) => (f < W("pours") - 4 ? { cInf: 9, focus: m(CANAL_BOAT, 0, 0.9, 0) } : { cInf: 0 }),
  10: () => ({ cInf: 7 }),
  11: (f) => (f < W("miners") - 6 ? { cInf: 8, focus: m(HEAD, 0, 1.4, 8) } : { cInf: 0 }),
  13: (f) => (f < W("but") ? { cInf: 6, focus: m(MINE, 0, 1.5, 0.6) } : { cInf: 11, focus: m(MINE, 0, 7.8, 0) }),
  14: () => ({ cInf: 14, focus: m(KITCHEN, 0, 1.15, 0) }),
  17: () => ({ cInf: 12, focus: m(BOAT, 0, 1.4, 0) }),
  19: (f) => (f < W("who") ? { cInf: 11, focus: m(END, 0, 1.4, 0) } : { cInf: 13, focus: m(END, 0, 0.1, 0.7) }),
};
export const dofAt = (f: number): Dof => DOF[shotAt(f).id]?.(f) ?? { cInf: 0 };

// ---------------- foreground props ----------------
/** Reeds near the lens to frame a shot (about a third of the shots). Kept 2.5 m or more from the camera. */
export const FOREGROUND: { shot: number; at: V3; h: number }[] = [
  { shot: 2, at: m(BOAT, 6.4, -0.1, 6.0), h: 2.3 }, { shot: 2, at: m(BOAT, 1.6, -0.1, 6.6), h: 1.5 },
  { shot: 5, at: m(SHORE, 3.2, 0, 9.4), h: 1.5 }, { shot: 5, at: m(SHORE, -2.6, 0, 8.6), h: 1.3 },
  { shot: 9, at: m(CANAL_BOAT, 7.4, 0, 6.4), h: 1.7 },
  { shot: 11, at: m(HEAD, -3.4, 0, 17.4), h: 1.4 },
  { shot: 17, at: m(BOAT, 5.6, -0.1, 5.4), h: 2.0 },
  { shot: 19, at: m(END, 3.3, 0, 6.2), h: 1.4 }, { shot: 19, at: m(END, -3.5, 0, 5.4), h: 1.6 },
];

// ---------------- the story's clock ----------------
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const smooth = (x: number) => { const u = clamp01(x); return u * u * (3 - 2 * u); };
export const lin = (pts: [number, number][], x: number) => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0); }
  return pts[pts.length - 1][1];
};
export type State = { level: number; whirl: number; spin: number; tilt: number; sink: number; rig: boolean; after: boolean; hook: boolean };
const T = { stuck: W("stuck"), lean: L(3), run: L(4), vanish: W("vanish"), turn: L(5), swallow: L(6), canal: L(7), fall: W("waterfall") };
export function stateAt(id: number, f: number): State {
  if (id === 1) return { level: -5, whirl: 1, spin: 0.085 * f + 2, tilt: 0.42 + 0.002 * f, sink: 6 + 0.05 * f, rig: true, after: false, hook: true };
  if (id >= 16) return { level: 0, whirl: 0, spin: 0, tilt: 0, sink: 99, rig: false, after: true, hook: false };
  const whirl = lin([[T.turn - 12, 0], [T.swallow, 0.5], [T.swallow + 70, 1]], f);
  const level = lin([[T.swallow + 10, 0], [T.canal, -10], [T.canal + 20, -30], [T.fall - 10, -49], [T.fall + 300, -52]], f);
  const tilt = lin([[T.lean, 0], [T.run, 0.2], [T.vanish - 24, 0.3], [T.vanish, 0.62], [T.vanish + 36, 0.85]], f);
  const sink = lin([[T.run + 30, 0], [T.vanish - 18, 3], [T.vanish, 14], [T.vanish + 24, 34]], f);
  return { level, whirl, spin: 0.07 * Math.max(0, f - (T.turn - 12)) * (0.3 + 0.7 * whirl), tilt, sink, rig: sink < 33.5, after: false, hook: false };
}
/** Height of the water surface at distance r from the drain. */
export const waterY = (r: number, s: State) => s.level - (s.whirl * 15) / (1 + (r / 9) ** 2);

/** Things the whirlpool takes: the tugboat (0), eleven barges (1-11). Returns polar position or null once gone. */
export const FLOATERS = 12;
export function floater(i: number, f: number, s: State): { r: number; th: number; k: number } | null {
  const home = { r: 46 + (i % 4) * 9 + (i === 0 ? -14 : 0), th: 2.5 + i * 0.21 };
  if (s.after) return null;
  if (s.hook) return { r: 20 + i * 3.4, th: home.th * 2 + 0.05 * f, k: 0.5 };
  const t0 = i === 0 ? W("tugboat") - 44 : W("barges") - 52 + i * 4, u = clamp01((f - t0) / 46);
  if (u >= 1) return null;
  const e = u * u;
  return { r: home.r * (1 - e) + 2 * e, th: home.th + 5.5 * e + 0.004 * Math.max(0, f - T.turn), k: u };
}
/** The slab of shore that slides in ("sixty-five acres of land, trees included"): 0 = in place, 1 = gone. */
export const landAt = (f: number, s: State) => (s.after ? 1 : s.hook ? 0 : smooth((f - (W("sixty-five") - 6)) / (WE("included") - W("sixty-five"))));
/** Nine barges come back: height factor of barge i (0 = under, 1 = floating), with a damped bob. */
export function popAt(i: number, f: number) {
  const t = f - (W("popped") - 6 + i * 6);
  if (t < 0) return -1;
  return 1 + 0.5 * Math.exp(-t / 9) * Math.cos(t / 2.6);
}
/** Mine clock: the drill comes through, the hole in the roof and the flood. */
export function mineAt(id: number, f: number) {
  const through = W("drilled"), hit = W("roof");
  if (id === 10) return { pipe: lin([[through, 0], [hit, 1.6]], f), hole: 0.2, stream: f >= hit ? 0.16 : 0, water: 0 };
  if (id === 12) return { pipe: 0, hole: 1.4, stream: 1.25, water: lin([[SHOTS[11].a, 0.6], [SHOTS[11].b, 3.2]], f) };
  if (id === 13) return { pipe: 0, hole: 0.2, stream: 0.16, water: 0.05 };
  const g = smooth((f - SHOTS[14].a) / (SHOTS[14].b - SHOTS[14].a - 10));
  return { pipe: 0, hole: 0.2 + 1.2 * g * g, stream: 0.16 + 1.09 * g * g, water: 0.05 + 1.2 * g };
}
/** Sugar cube: 1 = whole, shrinking under the tap. */
export const cubeAt = (f: number) => 1 - 0.82 * smooth((f - W("tap")) / (WE("it", 5) - W("tap")));
export const T_STORY = T;

// ---------------- sound ----------------
/** Event table for scripts/shorts/sound.py. A span (f..to) is a loop with fades; a single frame is a one-shot.
 *  Camera glides get a soft whoosh automatically (see scripts/shorts/shots.mts). gain is linear, 1 = as designed. */
export type Sfx = { f: number; to?: number; kind: "roar" | "thud" | "splash" | "whoosh" | "creak" | "drill" | "clunk" | "steps" | "bubbles" | "stream" | "lap" | "pop" | "boing" | "drone" | "tink"; gain?: number; gainTo?: number };
export const SFX: Sfx[] = [
  { f: 0, to: L(1), kind: "roar", gain: 0.9 }, { f: W("plug"), kind: "thud" },
  { f: L(1), to: L(2), kind: "lap", gain: 0.7 },
  { f: L(2), to: W("stuck"), kind: "drill", gain: 0.7 }, { f: W("stuck"), kind: "clunk" },
  { f: L(3), kind: "creak" }, { f: L(3) + 28, kind: "creak", gain: 0.8 },
  { f: L(4), to: W("turn"), kind: "steps" }, { f: W("watch"), kind: "creak", gain: 1.1 }, { f: W("vanish"), kind: "splash", gain: 1.2 }, { f: W("vanish") + 24, kind: "bubbles" },
  { f: L(5) - 6, to: L(8) + 8, kind: "roar", gain: 0.25, gainTo: 1.0 },
  { f: W("tugboat"), kind: "splash" }, { f: W("barges"), kind: "splash", gain: 1.1 }, { f: W("barges") + 9, kind: "thud", gain: 0.7 }, { f: W("included"), kind: "thud" }, { f: W("included") + 2, kind: "splash" },
  { f: W("backwards"), kind: "clunk", gain: 0.6 },
  { f: L(8), to: L(9), kind: "drone", gain: 0.8 }, { f: W("drilled") - 8, to: W("roof"), kind: "drill", gain: 0.8 }, { f: W("roof"), kind: "clunk" }, { f: W("roof") + 2, to: L(9), kind: "stream", gain: 0.8 },
  { f: L(9), to: L(10), kind: "steps", gain: 0.8 },
  { f: L(10), to: L(11), kind: "roar", gain: 0.85 },
  { f: L(11), to: L(12), kind: "stream", gain: 0.5 }, { f: L(11), to: L(12), kind: "drone", gain: 0.5 },
  { f: W("tap") - 4, to: L(13), kind: "stream", gain: 0.6 },
  { f: L(13), to: L(14), kind: "stream", gain: 0.5, gainTo: 1.1 }, { f: L(13) + 40, to: L(14), kind: "roar", gain: 0.05, gainTo: 0.7 }, { f: W("through", 3), kind: "thud", gain: 0.7 },
  { f: L(14), to: L(16), kind: "lap", gain: 0.7 }, { f: W("and", 8) - 2, kind: "splash", gain: 0.5 }, { f: W("salty"), kind: "boing" },
  { f: L(16), to: TOTAL, kind: "lap", gain: 0.6 },
  ...Array.from({ length: 9 }, (_, i): Sfx => ({ f: W("popped") - 6 + i * 6, kind: "pop", gain: 1 - i * 0.05 })),
  { f: W("who") + 14, kind: "tink" },
];
/** Music map: the mood from each frame on. */
export const MUSIC: { f: number; mood: "hook" | "calm" | "build" | "chaos" | "mystery" | "play" | "warm" }[] = [
  { f: 0, mood: "hook" }, { f: L(1), mood: "calm" }, { f: L(3), mood: "build" }, { f: L(5), mood: "chaos" }, { f: L(8), mood: "mystery" },
  { f: L(9), mood: "play" }, { f: L(10), mood: "mystery" }, { f: L(12), mood: "play" }, { f: L(13), mood: "build" }, { f: L(14), mood: "warm" },
];
