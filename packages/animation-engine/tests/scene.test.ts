import { describe, expect, it } from "vitest";
import { getCharacter } from "@toonstudio/character-assets";
import { characterObjectSchema, createProject, createScene, propObjectSchema, textObjectSchema, type Project } from "@toonstudio/scene-schema";
import {
  apply,
  cameraAt,
  cameraMatrix,
  characterRootMatrix,
  characterInputFor,
  drawOrder,
  evaluateCharacter,
  heldPropTransform,
  isObjectVisible,
  isSceneObjectVisible,
  locate,
  objectTransformAt,
  projectDuration,
  sceneStartTimes,
  stageSize,
  textAnimationAt,
  transitionLayers,
  visemeFor,
} from "../src";

function threeScenes(): Project {
  const p = createProject("T", "9:16");
  p.scenes = [
    createScene({ id: "a", duration: 4 }),
    createScene({ id: "b", duration: 6, transition: { type: "fade", duration: 1 } }),
    createScene({ id: "c", duration: 2, transition: { type: "slide-left", duration: 0.5 } }),
  ];
  return p;
}

const boy = (patch: Record<string, unknown> = {}) =>
  characterObjectSchema.parse({ id: "boy", type: "character", name: "Boy", characterId: "schoolboy", x: 0.5, y: 0.8, ...patch });

describe("timeline playback", () => {
  it("maps global time to scenes", () => {
    const p = threeScenes();
    expect(projectDuration(p)).toBe(12);
    expect(sceneStartTimes(p)).toEqual([0, 4, 10]);
    expect(locate(p, 0)).toMatchObject({ sceneIndex: 0, localTime: 0, transition: null });
    expect(locate(p, 3.99).sceneIndex).toBe(0);
    expect(locate(p, 4)).toMatchObject({ sceneIndex: 1, localTime: 0 });
    expect(locate(p, 10.25)).toMatchObject({ sceneIndex: 2, localTime: 0.25 });
    // Past the end clamps to the last frame; negative clamps to the start.
    expect(locate(p, 99)).toMatchObject({ sceneIndex: 2, localTime: 2 });
    expect(locate(p, -5)).toMatchObject({ sceneIndex: 0, localTime: 0 });
  });

  it("reports intro transitions with progress", () => {
    const p = threeScenes();
    expect(locate(p, 4.5).transition).toEqual({ type: "fade", progress: 0.5, fromSceneIndex: 0 });
    expect(locate(p, 5.01).transition).toBeNull();
    expect(locate(p, 10.25).transition).toMatchObject({ type: "slide-left", progress: 0.5, fromSceneIndex: 1 });
    // The first scene never transitions.
    p.scenes[0].transition = { type: "fade", duration: 1 };
    expect(locate(p, 0.2).transition).toBeNull();
  });

  it("computes transition layers", () => {
    const stage = { width: 1080, height: 1920 };
    expect(transitionLayers("fade", 0, stage).incoming.alpha).toBe(0);
    expect(transitionLayers("fade", 1, stage).incoming.alpha).toBe(1);
    const slide = transitionLayers("slide-left", 0, stage);
    expect(slide.incoming.x).toBe(1080);
    expect(slide.outgoing.x).toBeCloseTo(0);
    expect(transitionLayers("slide-left", 1, stage).incoming.x).toBe(0);
    expect(transitionLayers("slide-up", 1, stage).outgoing.y).toBe(-1920);
  });
});

describe("object keyframes", () => {
  it("uses base values without keyframes", () => {
    expect(objectTransformAt(boy({ scale: 1.5 }), 3)).toEqual({ x: 0.5, y: 0.8, scale: 1.5, rotation: 0, opacity: 1 });
  });

  it("interpolates movement paths per property and holds outside the range", () => {
    const o = boy({
      keyframes: [
        { t: 1, x: 0.1 },
        { t: 3, x: 0.9, ease: "none" },
        { t: 2, opacity: 0, ease: "none" },
        { t: 4, opacity: 1, ease: "none" },
      ],
    });
    expect(objectTransformAt(o, 0).x).toBe(0.1);
    expect(objectTransformAt(o, 2).x).toBeCloseTo(0.5);
    expect(objectTransformAt(o, 10).x).toBe(0.9);
    expect(objectTransformAt(o, 3).opacity).toBeCloseTo(0.5);
    // y has no keyframes: base value.
    expect(objectTransformAt(o, 2).y).toBe(0.8);
  });

  it("respects visibility windows", () => {
    const o = boy({ start: 1, end: 3 });
    expect(isObjectVisible(o, 0.5, 5)).toBe(false);
    expect(isObjectVisible(o, 1, 5)).toBe(true);
    expect(isObjectVisible(o, 3, 5)).toBe(false);
    const toEnd = boy({ start: 1 });
    expect(isObjectVisible(toEnd, 5, 5)).toBe(true);
    expect(isObjectVisible(boy({ hidden: true }), 1, 5)).toBe(false);
  });

  it("orders by z then insertion", () => {
    const scene = createScene({ objects: [boy({ id: "a", z: 2 }), boy({ id: "b", z: 1 }), boy({ id: "c", z: 2 })] });
    expect(drawOrder(scene).map((o) => o.id)).toEqual(["b", "a", "c"]);
  });
});

describe("camera", () => {
  it("defaults to the full stage and interpolates zoom / pan", () => {
    const scene = createScene({ duration: 4 });
    expect(cameraAt(scene, 1)).toEqual({ x: 0.5, y: 0.5, zoom: 1 });
    scene.camera = [
      { t: 0, x: 0.5, y: 0.5, zoom: 1 },
      { t: 2, x: 0.7, y: 0.5, zoom: 2, ease: "none" },
    ];
    expect(cameraAt(scene, 1)).toEqual({ x: 0.6, y: 0.5, zoom: 1.5 });
    expect(cameraAt(scene, 9).zoom).toBe(2);
  });

  it("keeps the camera target in the centre of the view", () => {
    const stage = { width: 1080, height: 1920 };
    const m = cameraMatrix({ x: 0.7, y: 0.25, zoom: 2 }, stage);
    const p = apply(m, 0.7 * 1080, 0.25 * 1920);
    expect(p.x).toBeCloseTo(540);
    expect(p.y).toBeCloseTo(960);
  });
});

describe("characters on stage", () => {
  it("places the rig origin at the object position and flips horizontally", () => {
    const p = createProject("T", "9:16");
    const stage = stageSize(p);
    const rig = getCharacter("schoolboy")!;
    const o = boy({ x: 0.25, y: 0.75 });
    const m = characterRootMatrix(o, objectTransformAt(o, 0), rig, stage);
    expect(apply(m, 0, 0)).toEqual({ x: 270, y: 1440 });
    const flipped = characterRootMatrix({ ...o, flipX: true }, objectTransformAt(o, 0), rig, stage);
    expect(apply(flipped, 10, 0).x).toBeLessThan(270);
    expect(apply(m, 10, 0).x).toBeGreaterThan(270);
  });
});

describe("held props", () => {
  const stage = { width: 1080, height: 1920 };
  const cup = (patch: Record<string, unknown> = {}) =>
    propObjectSchema.parse({ id: "cup", type: "prop", name: "Cup", propId: "cup", x: 0.1, y: 0.1, holderId: "boy", ...patch });
  const held = (scene: ReturnType<typeof createScene>, t: number) => heldPropTransform(scene, scene.objects[1] as ReturnType<typeof cup>, t, stage, getCharacter)!;
  const px = (tr: { x: number; y: number }) => ({ x: tr.x * stage.width, y: tr.y * stage.height });

  it("is free-standing without a holder, or when the holder is gone", () => {
    const free = createScene({ duration: 6, objects: [boy(), cup({ holderId: null })] });
    expect(heldPropTransform(free, free.objects[1] as never, 1, stage, getCharacter)).toBeNull();
    const orphan = createScene({ duration: 6, objects: [cup({ holderId: "nobody" })] });
    expect(heldPropTransform(orphan, orphan.objects[0] as never, 1, stage, getCharacter)).toBeNull();
  });

  it("sits in the chosen hand and follows it through a clip", () => {
    const rig = getCharacter("schoolboy")!;
    const scene = createScene({ duration: 6, objects: [boy({ animation: "drinking" }), cup()] });
    const b = scene.objects[0] as ReturnType<typeof boy>;
    const frameAt = (t: number) => evaluateCharacter(rig, characterInputFor(scene, b, t), characterRootMatrix(b, objectTransformAt(b, t), rig, stage));
    const low = px(held(scene, 0));
    const sip = px(held(scene, 1.5));
    // In the palm: just beyond the wrist joint, nowhere near the prop's own (unused) position.
    const wrist = apply(frameAt(0).world.handR, 0, 0);
    expect(Math.hypot(low.x - wrist.x, low.y - wrist.y)).toBeLessThan(20);
    expect(low.x).toBeGreaterThan(300);
    // The sip lifts it to the face: well above where it rests, and above the neck joint.
    expect(sip.y).toBeLessThan(low.y - 40);
    expect(sip.y).toBeLessThan(apply(frameAt(1.5).world.neck, 0, 0).y + 5);
    // It tips with the wrist while drinking, and is level again afterwards.
    expect(held(scene, 1.9).rotation).toBeGreaterThan(20);
    expect(held(scene, 2.8).rotation).toBeCloseTo(0, 5);
    // The other hand is somewhere else.
    const left = createScene({ duration: 6, objects: [boy({ animation: "drinking" }), cup({ holderHand: "left" })] });
    expect(Math.abs(px(held(left, 1.5)).y - sip.y)).toBeGreaterThan(40);
    // Deterministic.
    expect(held(scene, 1.234)).toEqual(held(scene, 1.234));
  });

  it("moves, scales, flips and fades with its holder", () => {
    const at = (boyPatch: Record<string, unknown>, cupPatch: Record<string, unknown> = {}) =>
      held(createScene({ duration: 6, objects: [boy({ animation: "drinking", ...boyPatch }), cup(cupPatch)] }), 1.9);
    const base = at({});
    expect(at({ x: 0.7 }).x).toBeCloseTo(base.x + 0.2);
    expect(at({ scale: 2, opacity: 0.5 }, { scale: 0.6, opacity: 0.5 })).toMatchObject({ scale: 1.2, opacity: 0.25 });
    expect(at({ rotation: 10 }, { rotation: 5 }).rotation).toBeCloseTo(base.rotation + 15);
    const flipped = at({ flipX: true });
    expect(flipped.x - 0.5).toBeCloseTo(0.5 - base.x);
    expect(flipped.rotation).toBeCloseTo(-base.rotation);
    // A walking holder carries it along a keyframed path.
    const walk = createScene({ duration: 6, objects: [boy({ keyframes: [{ t: 0, x: 0.2 }, { t: 4, x: 0.8 }] }), cup()] });
    expect(held(walk, 4).x - held(walk, 0).x).toBeCloseTo(0.6, 1);
  });

  it("is hidden whenever its holder is", () => {
    const scene = createScene({ duration: 6, objects: [boy({ start: 2, end: 4 }), cup()] });
    const c = scene.objects[1];
    expect(isSceneObjectVisible(scene, c, 1)).toBe(false);
    expect(isSceneObjectVisible(scene, c, 3)).toBe(true);
    expect(isSceneObjectVisible(scene, c, 5)).toBe(false);
    expect(isSceneObjectVisible(scene, scene.objects[0], 3)).toBe(true);
    const own = createScene({ duration: 6, objects: [boy(), cup({ start: 2 })] });
    expect(isSceneObjectVisible(own, own.objects[1], 1)).toBe(false);
  });
});

describe("audio / speech synchronisation", () => {
  const cues = [
    { start: 0, end: 0.5, value: "X" as const },
    { start: 0.5, end: 1, value: "D" as const },
  ];
  const voice = (patch: Record<string, unknown> = {}) => ({
    id: "v1", kind: "voice" as const, name: "line", src: "audio/line.wav", track: 0, start: 2, duration: 1, offset: 0, sourceDuration: 1,
    volume: 1, muted: false, fadeIn: 0, fadeOut: 0, characterObjectId: "boy", text: null, mouthCues: cues, ...patch,
  });

  it("reads mouth cues on the audio clip's clock", () => {
    const scene = createScene({ duration: 6, objects: [boy()], audio: [voice()] });
    const o = scene.objects[0] as ReturnType<typeof boy>;
    expect(visemeFor(scene, o, 1.9)).toBeNull();
    expect(visemeFor(scene, o, 2.2)).toBe("X");
    expect(visemeFor(scene, o, 2.7)).toBe("D");
    expect(visemeFor(scene, o, 3.0)).toBeNull();
  });

  it("honours trim offsets and ignores muted or other characters' clips", () => {
    const trimmed = createScene({ duration: 6, objects: [boy()], audio: [voice({ offset: 0.5, duration: 0.5 })] });
    expect(visemeFor(trimmed, trimmed.objects[0] as never, 2.1)).toBe("D");
    const muted = createScene({ duration: 6, objects: [boy()], audio: [voice({ muted: true })] });
    expect(visemeFor(muted, muted.objects[0] as never, 2.7)).toBeNull();
    const other = createScene({ duration: 6, objects: [boy(), boy({ id: "girl" })], audio: [voice()] });
    expect(visemeFor(other, other.objects[1] as never, 2.7)).toBeNull();
  });

  it("speech bubbles make their target talk, then stop", () => {
    const bubble = textObjectSchema.parse({ id: "t", type: "text", name: "B", text: "Hello there!", style: "speech", x: 0.5, y: 0.3, targetId: "boy", start: 1, end: 5 });
    const scene = createScene({ duration: 6, objects: [boy(), bubble] });
    const o = scene.objects[0] as never;
    expect(visemeFor(scene, o, 0.5)).toBeNull();
    const during = [1.05, 1.15, 1.25, 1.35, 1.45].map((t) => visemeFor(scene, o, t));
    expect(during.some((v) => v !== "X" && v !== null)).toBe(true);
    expect(visemeFor(scene, o, 4.5)).toBe("X");
    expect(visemeFor(scene, o, 5.5)).toBeNull();
  });
});

describe("text animation", () => {
  const text = (animation: string) => textObjectSchema.parse({ id: "t", type: "text", name: "T", text: "Hello world", x: 0.5, y: 0.5, start: 2, animation });
  it("evaluates entrances from the object's start time", () => {
    expect(textAnimationAt(text("fade"), 2).opacity).toBe(0);
    expect(textAnimationAt(text("fade"), 3).opacity).toBe(1);
    expect(textAnimationAt(text("typewriter"), 2).visibleChars).toBe(0);
    expect(textAnimationAt(text("typewriter"), 2.25).visibleChars).toBe(7);
    expect(textAnimationAt(text("slide-up"), 2).dy).toBe(60);
    expect(textAnimationAt(text("none"), 2)).toEqual({ opacity: 1, scale: 1, dy: 0, visibleChars: Infinity });
  });
});
