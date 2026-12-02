import { describe, expect, it } from "vitest";
import { CHARACTERS, getCharacter } from "@toonstudio/character-assets";
import {
  apply,
  blendPoses,
  CLIPS,
  CLIP_BLEND_SECONDS,
  compose,
  computeWorld,
  cuesFromAmplitude,
  evaluateCharacter,
  EXPRESSIONS,
  getEase,
  invert,
  isBlinking,
  MOUTH_VARIANTS,
  EYE_VARIANTS,
  multiply,
  proceduralViseme,
  renderCharacterSvg,
  resolveSvg,
  sampleClip,
  sampleTrack,
  STANDARD_BONES,
  validateRig,
  visemeAt,
  visibleParts,
  type CharacterInput,
  type CharacterRig,
} from "../src";

const rig = getCharacter("young-man") as CharacterRig;
const input = (patch: Partial<CharacterInput> = {}): CharacterInput => ({
  time: 0,
  baseClip: "idle",
  segments: [],
  baseExpression: "neutral",
  expressionSegments: [],
  viseme: null,
  seed: 42,
  ...patch,
});
const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe("matrix math", () => {
  it("composes translate * rotate * scale", () => {
    const m = compose({ x: 10, y: 20, rotation: 90, scaleX: 2, scaleY: 1 });
    const p = apply(m, 1, 0);
    close(p.x, 10);
    close(p.y, 22);
  });

  it("inverts", () => {
    const m = compose({ x: 5, y: -3, rotation: 37, scaleX: 1.5, scaleY: 0.5 });
    const p = apply(multiply(invert(m), m), 7, 9);
    close(p.x, 7);
    close(p.y, 9);
  });
});

describe("character rig transformations", () => {
  it("ships fifteen valid rigs with all required layers", () => {
    expect(CHARACTERS.map((c) => c.id).sort()).toEqual(["bird", "cat", "dog", "elephant", "grandma", "lion", "monkey", "office-worker", "rabbit", "schoolboy", "schoolgirl", "teacher", "turtle", "young-man", "young-woman"]);
    for (const c of CHARACTERS) {
      expect(validateRig(c)).toEqual([]);
      const bones = new Set(c.bones.map((b) => b.id));
      for (const b of STANDARD_BONES) expect(bones.has(b)).toBe(true);
      const mouths = c.parts.filter((p) => p.slot === "mouth").map((p) => p.variant);
      for (const m of MOUTH_VARIANTS) expect(mouths).toContain(m);
      const eyes = c.parts.filter((p) => p.slot === "eyes").map((p) => p.variant);
      for (const e of EYE_VARIANTS) expect(eyes).toContain(e);
      for (const part of ["head", "torso", "neck", "hips", "armUpperL", "armLowerL", "handL", "armUpperR", "armLowerR", "handR", "legUpperL", "legLowerL", "footL", "legUpperR", "legLowerR", "footR", "browL", "browR"])
        expect(c.parts.some((p) => p.id === part)).toBe(true);
      expect(c.hairStyles.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("animal rigs run every clip and expression, and wag their tails", () => {
    const animals = ["rabbit", "dog", "cat", "turtle", "lion", "elephant", "monkey", "bird"].map((id) => getCharacter(id)!);
    const labels: Record<string, string> = { turtle: "Headwear", lion: "Mane", monkey: "Head", bird: "Head feathers" };
    const base = { segments: [], baseExpression: "neutral", expressionSegments: [], viseme: null, seed: 3 };
    for (const animal of animals) {
      expect(animal.bones.some((b) => b.id === "tail")).toBe(true);
      expect(animal.parts.some((p) => p.id === "tail" && p.bone === "tail")).toBe(true);
      expect(animal.hairLabel).toBe(labels[animal.id] ?? "Ears");
      // Every style of the "hair" slot (ears / headwear) has art, and every clip gives finite matrices.
      for (const style of animal.hairStyles) expect(animal.parts.some((p) => p.slot === "hair" && p.variant === style.id)).toBe(true);
      for (const clip of Object.keys(CLIPS)) {
        for (const expression of Object.keys(EXPRESSIONS)) {
          const frame = evaluateCharacter(animal, { ...base, time: 0.37, baseClip: clip, baseExpression: expression });
          expect(Object.values(frame.world).every((m) => m.every(Number.isFinite)), `${animal.id} ${clip}`).toBe(true);
          expect(visibleParts(animal, frame.slots).length, `${animal.id} ${expression}`).toBeGreaterThan(20);
        }
      }
      // The tail sways over time, deterministically; the same instant gives the same pose.
      const at = (time: number) => evaluateCharacter(animal, { ...base, time, baseClip: "idle" }).pose.tail.rotation;
      expect(at(0.5)).toBe(at(0.5));
      expect(at(0.5)).not.toBe(at(1.1));
      expect(Math.abs(at(0.5))).toBeLessThanOrEqual(7);
      // Feet stay on the ground like everyone else's.
      const frame = evaluateCharacter(animal, { ...base, time: 0.2, baseClip: "jumping" });
      expect(Number.isFinite(apply(frame.world.footL, 0, 0).y)).toBe(true);
    }
    // People have no tail bone and are untouched by the wag.
    expect(evaluateCharacter(getCharacter("teacher")!, { ...base, time: 0.5, baseClip: "idle" }).pose.tail).toBeUndefined();
    // Thumbnails leave room for tall ears.
    const rabbit = getCharacter("rabbit")!;
    expect(rabbit.headroom).toBeGreaterThan(80);
    const viewBox = /viewBox="([^"]+)"/.exec(renderCharacterSvg(rabbit, { padding: 10 }))![1].split(" ").map(Number);
    expect(viewBox[1]).toBe(-(rabbit.height + rabbit.headroom! + 10));
    expect(viewBox[3]).toBe(rabbit.height + rabbit.headroom! + 20);
    expect(getCharacter("teacher")!.headroom).toBeUndefined();
  });

  it("the bird speaks with its beak and the elephant's mouth is beside its trunk", () => {
    const mouth = (id: string, variant: string) => getCharacter(id)!.parts.find((p) => p.slot === "mouth" && p.variant === variant)!;
    // Beak: drawn in the accent colour, with a dark opening only when the mouth shape is open.
    expect(mouth("bird", "A").svg).toContain("{{accent}}");
    expect(mouth("bird", "A").svg).not.toContain("<ellipse");
    expect(mouth("bird", "D").svg).toContain("<ellipse");
    expect(mouth("bird", "D").svg).not.toBe(mouth("bird", "C").svg);
    expect(mouth("cat", "A").svg).not.toContain("{{accent}}");
    // Elephant: the mouth image sits left of the head's centre line; everyone else's is centred on it.
    const centre = (id: string) => {
      const p = mouth(id, "smile");
      return p.width / 2 - p.pivotX;
    };
    expect(centre("elephant")).toBeLessThan(-12);
    for (const id of ["lion", "monkey", "bird", "teacher"]) expect(centre(id)).toBe(0);
  });

  it("propagates parent rotation to children (hierarchy + pivots)", () => {
    const rest = computeWorld(rig, {});
    const shoulder = apply(rest.armUpperR, 0, 0);
    const handRest = apply(rest.handR, 0, 0);
    const armLength = Math.hypot(handRest.x - shoulder.x, handRest.y - shoulder.y);
    // Arm hangs straight down at rest.
    close(handRest.x, shoulder.x);
    expect(handRest.y).toBeGreaterThan(shoulder.y);

    // Raise the upper arm 90 degrees: the R arm swings outward with negative rotation.
    const raised = computeWorld(rig, { armUpperR: { x: 0, y: 0, rotation: -90, scaleX: 1, scaleY: 1 } });
    const s2 = apply(raised.armUpperR, 0, 0);
    const h2 = apply(raised.handR, 0, 0);
    close(s2.x, shoulder.x);
    close(s2.y, shoulder.y);
    close(h2.y, shoulder.y, 1e-6);
    close(h2.x - shoulder.x, armLength, 1e-6);
    // The other arm is untouched.
    expect(raised.handL).toEqual(rest.handL);
  });

  it("applies a root matrix to every bone", () => {
    const a = computeWorld(rig, {});
    const b = computeWorld(rig, {}, compose({ x: 100, y: 50, rotation: 0, scaleX: 2, scaleY: 2 }));
    const pa = apply(a.head, 0, 0);
    const pb = apply(b.head, 0, 0);
    close(pb.x, pa.x * 2 + 100);
    close(pb.y, pa.y * 2 + 50);
  });

  it("keeps the feet planted while sitting and lifts them when jumping", () => {
    const sole = (frame: ReturnType<typeof evaluateCharacter>) =>
      Math.max(apply(frame.world.footL, 0, rig.height * 0.045).y, apply(frame.world.footR, 0, rig.height * 0.045).y);
    const standing = evaluateCharacter(rig, input({ baseClip: "standing", breathing: false, headSway: false }));
    const sitting = evaluateCharacter(rig, input({ baseClip: "sitting", time: 1, breathing: false, headSway: false }));
    close(sole(sitting), sole(standing), 1e-6);
    // Sitting lowers the hips.
    expect(apply(sitting.world.hips, 0, 0).y).toBeGreaterThan(apply(standing.world.hips, 0, 0).y + 20);
    const jumping = evaluateCharacter(rig, input({ baseClip: "jumping", time: 0.7, breathing: false, headSway: false }));
    expect(sole(jumping)).toBeLessThan(sole(standing) - 60);
  });

  it("draws parts back to front and only the active slot variant", () => {
    const parts = visibleParts(rig, { hair: "spiky", eyes: "closed", mouth: "D", faceFx: "none" });
    expect(parts.filter((p) => p.slot === "mouth").map((p) => p.variant)).toEqual(["D"]);
    expect(parts.filter((p) => p.slot === "eyes").map((p) => p.variant)).toEqual(["closed"]);
    expect(parts.every((p) => p.slot !== "hair" || p.variant === "spiky")).toBe(true);
    for (let i = 1; i < parts.length; i++) expect(parts[i].z).toBeGreaterThanOrEqual(parts[i - 1].z);
  });
});

describe("animation interpolation", () => {
  it("interpolates keyframe tracks with easing and clamps at the ends", () => {
    const track = [
      { t: 0, v: 0 },
      { t: 1, v: 10, ease: "none" },
      { t: 2, v: 20, ease: "power2.in" },
    ];
    expect(sampleTrack(track, -1)).toBe(0);
    close(sampleTrack(track, 0.25), 2.5);
    // GSAP power2 is cubic: 0.5^3 = 0.125.
    close(sampleTrack(track, 1.5), 10 + 10 * 0.125);
    expect(sampleTrack(track, 5)).toBe(20);
  });

  it("resolves GSAP ease names", () => {
    close(getEase("none")(0.3), 0.3);
    close(getEase("power1.in")(0.5), 0.25);
    close(getEase("power2.in")(0.5), 0.125);
    close(getEase("power2.out")(0.5), 0.875);
    expect(getEase("not-a-real-ease")(0.4)).toBeCloseTo(0.4);
  });

  it("provides every required clip and loops seamlessly", () => {
    const required = ["idle", "walking", "running", "talking", "sitting", "standing", "jumping", "waving", "thinking", "crying", "laughing", "dancing", "pointing", "clapping", "sleeping", "surprised", "angry", "eating", "drinking"];
    expect(Object.keys(CLIPS).sort()).toEqual([...required].sort());
    for (const c of Object.values(CLIPS)) {
      if (!c.loop) continue;
      const a = sampleClip(c, 0);
      const b = sampleClip(c, c.duration);
      for (const bone of Object.keys(a)) {
        close(a[bone].rotation, b[bone].rotation, 1e-6);
        close(a[bone].y, b[bone].y, 1e-6);
        close(a[bone].scaleY, b[bone].scaleY, 1e-6);
      }
    }
  });

  it("blends poses", () => {
    const a = { arm: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 } };
    const b = { arm: { x: 10, y: 0, rotation: 90, scaleX: 1, scaleY: 2 }, leg: { x: 0, y: 4, rotation: 0, scaleX: 1, scaleY: 1 } };
    const m = blendPoses(a, b, 0.5);
    expect(m.arm.rotation).toBe(45);
    expect(m.arm.scaleY).toBe(1.5);
    expect(m.leg.y).toBe(2);
  });

  it("is deterministic: same input, same frame", () => {
    const i = input({ time: 3.21, segments: [{ clip: "waving", start: 1, duration: 4 }], viseme: "C" });
    expect(evaluateCharacter(rig, i)).toEqual(evaluateCharacter(rig, { ...i }));
  });

  it("cross-fades between clips instead of popping", () => {
    const seg = [{ clip: "waving", start: 2, duration: 3 }];
    const off = { breathing: false, headSway: false } as const;
    const before = evaluateCharacter(rig, input({ time: 1.999, segments: seg, ...off })).pose.armUpperR.rotation;
    const justAfter = evaluateCharacter(rig, input({ time: 2.001, segments: seg, ...off })).pose.armUpperR.rotation;
    const mid = evaluateCharacter(rig, input({ time: 2 + CLIP_BLEND_SECONDS / 2, segments: seg, ...off })).pose.armUpperR.rotation;
    const after = evaluateCharacter(rig, input({ time: 2 + CLIP_BLEND_SECONDS + 0.01, segments: seg, ...off })).pose.armUpperR.rotation;
    expect(Math.abs(justAfter - before)).toBeLessThan(2);
    expect(after).toBeLessThan(-140);
    expect(mid).toBeLessThan(before);
    expect(mid).toBeGreaterThan(after);
  });

  it("applies animation speed and looping", () => {
    const off = { breathing: false, headSway: false } as const;
    const normal = evaluateCharacter(rig, input({ time: 1.6, segments: [{ clip: "walking", start: 1, duration: 5 }], ...off }));
    const fast = evaluateCharacter(rig, input({ time: 1.3, segments: [{ clip: "walking", start: 1, duration: 5, speed: 2 }], ...off }));
    close(normal.pose.armUpperL.rotation, fast.pose.armUpperL.rotation, 1e-6);
    const looped = evaluateCharacter(rig, input({ time: 1.6 + CLIPS.walking.duration * 2, segments: [{ clip: "walking", start: 1, duration: 9 }], ...off }));
    close(normal.pose.armUpperL.rotation, looped.pose.armUpperL.rotation, 1e-6);
  });
});

describe("face", () => {
  it("picks expression, blink and viseme slots", () => {
    const f = evaluateCharacter(rig, input({ baseExpression: "sad" }));
    expect(f.slots.eyes).toBe(EXPRESSIONS.sad.eyes);
    expect(f.slots.mouth).toBe(EXPRESSIONS.sad.mouth);
    const speaking = evaluateCharacter(rig, input({ baseExpression: "sad", viseme: "D" }));
    expect(speaking.slots.mouth).toBe("D");
    const rest = evaluateCharacter(rig, input({ baseExpression: "sad", viseme: "X" }));
    expect(rest.slots.mouth).toBe(EXPRESSIONS.sad.mouth);
    expect(evaluateCharacter(rig, input({ baseExpression: "crying" })).slots.faceFx).toBe("tears");
  });

  it("uses timed expression segments and clip expressions", () => {
    const seg = [{ expression: "angry", start: 2, duration: 1 }];
    expect(evaluateCharacter(rig, input({ time: 2.5, expressionSegments: seg })).expression).toBe("angry");
    expect(evaluateCharacter(rig, input({ time: 3.5, expressionSegments: seg })).expression).toBe("neutral");
    expect(evaluateCharacter(rig, input({ time: 1, baseClip: "laughing" })).expression).toBe("laughing");
  });

  it("blinks deterministically, a few times per 20 seconds", () => {
    let blinks = 0;
    let prev = false;
    for (let t = 0; t < 20; t += 1 / 60) {
      const b = isBlinking(t, 7);
      if (b && !prev) blinks++;
      prev = b;
      expect(isBlinking(t, 7)).toBe(b);
    }
    expect(blinks).toBeGreaterThanOrEqual(4);
    expect(blinks).toBeLessThanOrEqual(8);
  });
});

describe("lip-sync", () => {
  const cues = [
    { start: 0, end: 0.15, value: "X" as const },
    { start: 0.15, end: 0.32, value: "A" as const },
    { start: 0.32, end: 0.48, value: "B" as const },
  ];

  it("maps Rhubarb cues to the audio clock", () => {
    expect(visemeAt(cues, 0)).toBe("X");
    expect(visemeAt(cues, 0.15)).toBe("A");
    expect(visemeAt(cues, 0.3199)).toBe("A");
    expect(visemeAt(cues, 0.4)).toBe("B");
    expect(visemeAt(cues, 0.48)).toBe("X");
    expect(visemeAt([], 1)).toBe("X");
  });

  it("derives cues from an amplitude envelope", () => {
    const out = cuesFromAmplitude([0, 0, 0.1, 0.5, 1, 1, 0.3, 0, 0], 0.05);
    expect(out[0]).toEqual({ start: 0, end: 0.1, value: "X" });
    expect(out.some((c) => c.value === "D")).toBe(true);
    expect(out[out.length - 1].value).toBe("X");
    for (let i = 1; i < out.length; i++) expect(out[i].start).toBe(out[i - 1].end);
    expect(cuesFromAmplitude([0, 0], 0.05)).toEqual([{ start: 0, end: 0.1, value: "X" }]);
  });

  it("procedural talking is deterministic and mostly open", () => {
    let open = 0;
    for (let i = 0; i < 100; i++) {
      const v = proceduralViseme(i * 0.05, 3);
      expect(proceduralViseme(i * 0.05, 3)).toBe(v);
      if (v !== "X") open++;
    }
    expect(open).toBeGreaterThan(70);
  });
});

describe("palette and SVG output", () => {
  it("resolves colour tokens", () => {
    const out = resolveSvg('<path fill="{{skin}}" stroke="{{outline}}"/><path fill="{{top-dark}}"/>', rig.palette);
    expect(out).toContain(`fill="${rig.palette.skin}"`);
    expect(out).not.toContain("{{");
  });

  it("renders a standalone SVG with customised colours", () => {
    const svg = renderCharacterSvg(rig, { palette: { top: "#ff0000" } });
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("#ff0000");
    expect(svg).not.toContain("{{");
  });
});
