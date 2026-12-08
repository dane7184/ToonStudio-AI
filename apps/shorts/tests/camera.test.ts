import { describe, expect, it } from "vitest";
import { camTrack, pushRate, smootherstep, type CamKey } from "../src/engine/camera";

const keys: CamKey[] = [
  { f: 0, pos: [0, 2, 10], look: [0, 1, 0] },
  { f: 60, pos: [4, 2, 6], look: [1, 1, 0], dur: 5, roll: 4.5 },
  { f: 140, pos: [0, 30, 40], look: [0, 0, 0], cut: true },
];
const same = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);

describe("camera rules", () => {
  it("never holds still: every hold pushes in 0.15-0.35 % per frame", () => {
    for (const f of [5, 30, 58, 100, 138, 150, 400]) {
      const r = pushRate(camTrack(keys, f), camTrack(keys, f + 1));
      expect(r).toBeGreaterThanOrEqual(0.15);
      expect(r).toBeLessThanOrEqual(0.35);
    }
  });
  it("pushes 0.6 % per frame on punch words", () => {
    expect(pushRate(camTrack(keys, 20, [[10, 40]]), camTrack(keys, 21, [[10, 40]]))).toBeCloseTo(0.6, 1);
  });
  it("glides last at least 18 frames and ease in and out", () => {
    expect(same(camTrack(keys, 60 + 17).pos, camTrack(keys, 60 + 18).pos)).toBe(false); // dur 5 was clamped to 18
    const step = (f: number) => Math.abs(camTrack(keys, f + 1).pos[0] - camTrack(keys, f).pos[0]);
    expect(step(60)).toBeLessThan(step(68));
    expect(step(76)).toBeLessThan(step(68));
    expect(smootherstep(0.5)).toBeCloseTo(0.5);
  });
  it("cuts in one frame", () => {
    expect(camTrack(keys, 139).pos[1]).toBeLessThan(3);
    expect(camTrack(keys, 140).pos[1]).toBeCloseTo(30);
  });
  it("kicks flip sign every frame and are gone after 7 frames", () => {
    const y = (f: number) => camTrack(keys, f, [], [{ f: 100, amp: 0.2 }]).look[1] - camTrack(keys, f).look[1];
    expect(y(100)).toBeCloseTo(0.2);
    for (let n = 0; n < 6; n++) { expect(Math.sign(y(100 + n))).toBe(-Math.sign(y(101 + n)) || 0); expect(Math.abs(y(101 + n))).toBeLessThan(Math.abs(y(100 + n))); }
    expect(y(107)).toBe(0);
  });
});
