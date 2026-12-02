import { beforeEach, describe, expect, it } from "vitest";
import { cameraAt, objectTransformAt, sampleProperty } from "@toonstudio/animation-engine";
import { ASSET_CATALOG } from "@toonstudio/character-assets";
import { createProject, createScene, parseProject, sceneSchema, validateReferences, type CharacterObject, type Project } from "@toonstudio/scene-schema";
import { audioChanged } from "@/lib/audio/audio-engine";
import { anim, expr, makeCharacter, makeProp, makeText } from "@/lib/factories";
import { applyCameraPreset, applyMotionPreset, CAMERA_PRESETS, currentOutfit, EXTRA_TEXT_PRESETS, MOTION_PRESETS, OUTFIT_PRESETS, SCENE_TEMPLATES, sceneCast } from "@/lib/presets";
import { clearClipboard, copySelection, fitClip, pasteClipboard, peekClipboard, prepareObjectPaste, snapEdge, snapMove, snapTargets } from "@/lib/timeline-edit";
import { useEditor } from "@/stores/editor-store";
import { playback } from "@/stores/playback";
import { useTimelineSelection } from "@/stores/timeline-selection";

describe("motion presets", () => {
  it("every preset leaves the object where it was and stays inside its time on stage", () => {
    for (const preset of MOTION_PRESETS) {
      const obj = makeCharacter("schoolboy", { x: 0.4, y: 0.88, scale: 1.1, rotation: 5, opacity: 0.9, start: 1, end: 6 });
      const at = applyMotionPreset(obj, preset.id, 10, 3);
      expect(at, preset.id).not.toBeNull();
      const times = obj.keyframes.map((k) => k.t);
      expect(Math.min(...times), preset.id).toBeGreaterThanOrEqual(1);
      expect(Math.max(...times), preset.id).toBeLessThanOrEqual(6);
      expect([...times].sort((a, b) => a - b), preset.id).toEqual(times);
      // Resting pose: after an entrance or an emphasis, before an exit.
      const restAt = preset.kind === "exit" ? at! : at! + preset.duration + 0.001;
      expect(objectTransformAt(obj, restAt), preset.id).toEqual({ x: 0.4, y: 0.88, scale: 1.1, rotation: 5, opacity: 0.9 });
      expect(obj.keyframes.every((k) => (k.scale ?? 1) > 0 && (k.opacity ?? 1) >= 0 && (k.opacity ?? 1) <= 1), preset.id).toBe(true);
    }
  });

  it("times entrances, exits and emphasis", () => {
    const text = makeText("title", { start: 2, end: 5 });
    expect(applyMotionPreset(text, "fade-in", 8, 0)).toBe(2);
    expect(text.keyframes).toEqual([
      { t: 2, opacity: 0 },
      { t: 2.5, opacity: 1, ease: "power1.inOut" },
    ]);
    expect(applyMotionPreset(text, "slide-out-right", 8, 0)).toBe(4.4);
    expect(sampleProperty(text, "x", 5)).toBe(1.3);
    expect(sampleProperty(text, "x", 3)).toBe(0.5);
    expect(sampleProperty(text, "opacity", 4.9)).toBe(1); // the earlier fade-in is untouched
    const prop = makeProp("tree", { scale: 0.8 });
    expect(applyMotionPreset(prop, "pulse", 6, 3.21)).toBe(3.21);
    expect(sampleProperty(prop, "scale", 3.41)).toBeCloseTo(0.92);
    expect(applyMotionPreset(prop, "pulse", 6, 99)).toBe(5.5); // clamped so it finishes inside the scene
    expect(applyMotionPreset(prop, "no-such-preset", 6, 1)).toBeNull();
  });

  it("compresses a move for a short-lived object and combines with existing keyframes", () => {
    const flash = makeText("plain", { start: 1, end: 1.4 });
    expect(applyMotionPreset(flash, "drop-in", 5, 0)).toBe(1);
    expect(flash.keyframes.map((k) => k.t)).toEqual([1, 1.4]);
    expect(applyMotionPreset(makeText("plain", { start: 1, end: 1.1 }), "fade-in", 5, 0)).toBeNull();

    const walker = makeCharacter("young-man", { x: 0.2, keyframes: [{ t: 0, x: 0.2 }, { t: 2, x: 0.8 }] });
    applyMotionPreset(walker, "fade-out", 4, 0);
    expect(walker.keyframes).toEqual([{ t: 0, x: 0.2 }, { t: 2, x: 0.8 }, { t: 3.5, opacity: 1 }, { t: 4, opacity: 0, ease: "power1.inOut" }]);
    expect(sampleProperty(walker, "x", 4)).toBe(0.8);
    // An exit from a keyframed position starts from where the object is at that time.
    applyMotionPreset(walker, "slide-out-left", 4, 0);
    expect(sampleProperty(walker, "x", 3.4)).toBe(0.8);
    expect(sampleProperty(walker, "x", 4)).toBe(-0.3);
  });
});

describe("camera presets and outfits", () => {
  it("every camera move keeps the view inside the stage", () => {
    const scene = createScene({ duration: 6, objects: [makeCharacter("teacher", { x: 0.1, y: 0.9 }), makeCharacter("schoolboy", { id: "kid", x: 0.9, y: 0.95, scale: 1.2 })] });
    for (const preset of CAMERA_PRESETS) {
      expect(applyCameraPreset(scene, preset.id, "kid")).toBe(true);
      const parsed = sceneSchema.parse(scene);
      for (const t of [0, 1.5, 3, 6]) {
        const cam = cameraAt(parsed, t);
        const half = 0.5 / cam.zoom;
        expect(cam.x - half, `${preset.id} left`).toBeGreaterThanOrEqual(-1e-6);
        expect(cam.x + half, `${preset.id} right`).toBeLessThanOrEqual(1 + 1e-6);
        expect(cam.y - half, `${preset.id} top`).toBeGreaterThanOrEqual(-1e-6);
        expect(cam.y + half, `${preset.id} bottom`).toBeLessThanOrEqual(1 + 1e-6);
      }
    }
    applyCameraPreset(scene, "push-in", "kid");
    expect(cameraAt(scene, 6).x).toBeGreaterThan(0.6); // towards the selected character on the right
    applyCameraPreset(scene, "push-in", null);
    expect(cameraAt(scene, 6).x).toBeLessThan(0.4); // otherwise the first character
    applyCameraPreset(scene, "static", null);
    expect(scene.camera).toEqual([]);
    expect(applyCameraPreset(scene, "nope", null)).toBe(false);
  });

  it("recognises the outfit a character wears", () => {
    expect(new Set(OUTFIT_PRESETS.map((p) => p.id)).size).toBe(OUTFIT_PRESETS.length);
    for (const preset of OUTFIT_PRESETS) {
      expect(Object.values(preset.colors).every((c) => /^#[0-9a-f]{6}$/.test(c)), preset.id).toBe(true);
      expect(currentOutfit({ ...preset.colors, hair: "#000000" })).toBe(preset.id);
    }
    expect(currentOutfit({})).toBeNull();
    expect(currentOutfit({ ...OUTFIT_PRESETS[0].colors, top: "#123456" })).toBeNull();
  });
});

describe("scene templates and text presets", () => {
  it("every template builds a valid scene for every format and keeps the cast", () => {
    for (const template of SCENE_TEMPLATES) {
      for (const portrait of [true, false]) {
        const scene = template.build({ portrait, cast: ["teacher", "schoolgirl"], backgroundId: "library", backgroundColor: "#bfe3ff" });
        const project: Project = { ...createProject("T", portrait ? "9:16" : "16:9"), scenes: [scene] };
        expect(parseProject(JSON.parse(JSON.stringify(project))).ok, template.id).toBe(true);
        expect(validateReferences(project, ASSET_CATALOG), template.id).toEqual([]);
        const texts = scene.objects.filter((o) => o.type === "text");
        expect(texts.every((t) => t.type === "text" && t.x - t.maxWidth / 2 >= 0 && t.x + t.maxWidth / 2 <= 1 && (t.end ?? scene.duration) <= scene.duration), template.id).toBe(true);
        const cast = sceneCast(scene);
        expect(cast.every((id) => ["teacher", "schoolgirl"].includes(id)), template.id).toBe(true);
      }
    }
    const dialogue = SCENE_TEMPLATES.find((t) => t.id === "dialogue")!.build({ portrait: true, cast: [], backgroundId: null, backgroundColor: "#1e1b2e" });
    expect(sceneCast(dialogue)).toEqual(["young-woman", "young-man"]);
    const solo = SCENE_TEMPLATES.find((t) => t.id === "dialogue")!.build({ portrait: true, cast: ["teacher", "no-such-rig"], backgroundId: null, backgroundColor: "#1e1b2e" });
    expect(sceneCast(solo)).toEqual(["teacher", "young-woman"]);
  });

  it("text presets are valid text objects", () => {
    for (const preset of EXTRA_TEXT_PRESETS) {
      const obj = makeText(preset.style, preset.patch);
      expect(obj.text.length, preset.id).toBeGreaterThan(0);
      expect(obj.style).toBe(preset.style);
    }
  });
});

describe("timeline snapping", () => {
  const boy = makeCharacter("schoolboy", { id: "boy", start: 1, end: 4, keyframes: [{ t: 2.5, x: 0.4 }], animations: [{ ...anim("waving", 1.2, 1), id: "wave" }], expressions: [{ ...expr("happy", 3, 0.5), id: "smile" }] });
  const scene = createScene({ duration: 8, objects: [boy, makeText("plain", { id: "txt", start: 5 })], camera: [{ t: 6.4, x: 0.5, y: 0.5, zoom: 1 }], audio: [] });

  it("collects the edges of everything else", () => {
    expect(snapTargets(scene, null, 0.33)).toEqual([0, 0.33, 1, 1.2, 2.2, 2.5, 3, 3.5, 4, 5, 6.4, 8]);
    expect(snapTargets(scene, "boy", 0)).toEqual([0, 1.2, 2.2, 3, 3.5, 5, 6.4, 8]); // its clips still count
    expect(snapTargets(scene, "wave", 0)).not.toContain(2.2);
  });

  it("snaps to the nearest target, else to the grid", () => {
    const targets = snapTargets(scene, "txt", 0.33);
    expect(snapEdge(3.93, targets, 0.1)).toEqual({ t: 4, guide: 4 });
    expect(snapEdge(0.3, targets, 0.1)).toEqual({ t: 0.33, guide: 0.33 });
    expect(snapEdge(4.43, targets, 0.1).guide).toBeNull();
    expect(snapEdge(4.43, targets, 0.1).t).toBeCloseTo(4.45);
    expect(snapEdge(1.1, targets, 0.11).t).toBe(1.2); // the nearer of two candidates... 1 and 1.2 are equally far; the first found is kept
  });

  it("a moved bar snaps by whichever edge is closer", () => {
    const targets = [0, 2, 5, 8];
    expect(snapMove(1.92, 1, targets, 0.1)).toEqual({ t: 2, guide: 2 });
    expect(snapMove(3.96, 1, targets, 0.1)).toEqual({ t: 4, guide: 5 }); // its end meets 5
    expect(snapMove(1.95, 3.02, targets, 0.1)).toEqual({ t: 1.98, guide: 5 }); // end is 0.03 away, start 0.05
    expect(snapMove(3.3, 0.4, targets, 0.1).guide).toBeNull();
  });
});

describe("copy and paste", () => {
  let boyId = "";
  beforeEach(() => {
    const project = createProject("Clipboard");
    const boy = makeCharacter("schoolboy", { x: 0.3, animations: [anim("waving", 1, 2)], expressions: [expr("happy", 0.5, 1)] });
    boyId = boy.id;
    project.scenes = [
      createScene({ id: "one", duration: 6, objects: [boy, makeText("speech", { id: "says", text: "Hi", targetId: boy.id, start: 4, end: 5.5 })] }),
      createScene({ id: "two", duration: 3 }),
    ];
    useEditor.getState().load(project);
    useTimelineSelection.getState().set(null);
    clearClipboard();
  });
  const e = useEditor.getState;
  const scene = (i: number) => e().project!.scenes[i];

  it("pastes an object into another scene with fresh ids, fitted to it", () => {
    expect(pasteClipboard().ok).toBe(false);
    e().select(boyId);
    expect(copySelection()).toBe("Schoolboy");
    e().setActiveScene("two");
    expect(pasteClipboard()).toEqual({ ok: true, message: "Pasted Schoolboy" });
    const pasted = scene(1).objects[0] as CharacterObject;
    expect(pasted.id).not.toBe(boyId);
    expect(e().selectedId).toBe(pasted.id);
    expect(pasted.x).toBe(0.3);
    expect(pasted.animations).toMatchObject([{ clip: "waving", start: 1, duration: 2 }]);
    expect(pasted.animations[0].id).not.toBe((scene(0).objects[0] as CharacterObject).animations[0].id);
    // Pasting again does not stack it exactly on top.
    pasteClipboard();
    expect(scene(1).objects.map((o) => o.x)).toEqual([0.3, 0.35]);
    expect(scene(1).objects[1].z).toBeGreaterThan(scene(1).objects[0].z);
    e().undo();
    expect(scene(1).objects).toHaveLength(1);

    // A bubble loses its speaker where that character is absent, and timing outside the scene is dropped.
    e().setActiveScene("one");
    e().select("says");
    copySelection();
    e().setActiveScene("two");
    pasteClipboard();
    const bubble = scene(1).objects.at(-1)!;
    expect(bubble).toMatchObject({ type: "text", targetId: null, start: 0, end: null });
    expect(validateReferences(e().project!, ASSET_CATALOG)).toEqual([]);
  });

  it("pastes a clip at the playhead onto the selected character", () => {
    const clipId = (scene(0).objects[0] as CharacterObject).animations[0].id;
    e().select(boyId);
    useTimelineSelection.getState().set({ kind: "anim", objectId: boyId, id: clipId });
    expect(copySelection()).toBe("animation clip");
    expect(peekClipboard()?.kind).toBe("anim");
    playback.seek(5);
    expect(pasteClipboard().ok).toBe(true);
    const anims = (scene(0).objects[0] as CharacterObject).animations;
    expect(anims).toHaveLength(2);
    expect(anims[1]).toMatchObject({ clip: "waving", start: 5, duration: 1 }); // shortened to the scene's end
    expect(useTimelineSelection.getState().segment?.id).toBe(anims[1].id);
    e().select("says");
    expect(pasteClipboard()).toMatchObject({ ok: false });
  });

  it("a clip selection never outlives its clip or its owner", () => {
    const clipId = (scene(0).objects[0] as CharacterObject).animations[0].id;
    const ref = { kind: "anim" as const, objectId: boyId, id: clipId };
    e().select(boyId);
    useTimelineSelection.getState().set(ref);
    e().select(boyId);
    expect(useTimelineSelection.getState().segment).toEqual(ref); // selecting the owner keeps it
    e().select(null);
    expect(useTimelineSelection.getState().segment).toEqual(ref); // so does clicking empty stage
    e().select("says");
    expect(useTimelineSelection.getState().segment).toBeNull(); // another object takes over
    expect(copySelection()).toBe("Speech bubble");

    e().select(boyId);
    useTimelineSelection.getState().set(ref);
    e().setActiveScene("two");
    expect(useTimelineSelection.getState().segment).toBeNull(); // and so does another scene

    // The clip was removed (an undo, say) while still selected: copy falls back to the object.
    e().setActiveScene("one");
    e().select(boyId);
    useTimelineSelection.getState().set({ ...ref, id: "gone" });
    expect(copySelection()).toBe("Schoolboy");
    expect(peekClipboard()?.kind).toBe("object");
  });

  it("fits clips and prepared objects to the scene", () => {
    expect(fitClip(2, 3, 10)).toEqual({ start: 2, duration: 3 });
    expect(fitClip(9.5, 3, 10)).toEqual({ start: 9.5, duration: 0.5 });
    expect(fitClip(99, 3, 10)).toEqual({ start: 9.9, duration: 0.1 });
    const long = makeCharacter("teacher", { start: 7, end: 9, keyframes: [{ t: 1, x: 0.2 }, { t: 8, x: 0.9 }], animations: [anim("waving", 1, 1), anim("talking", 2.5, 4), anim("idle", 7, 1)], locked: true });
    const copy = prepareObjectPaste(long, scene(1)) as CharacterObject; // a 3 s scene
    expect(copy).toMatchObject({ start: 0, end: null, locked: false });
    expect(copy.keyframes).toEqual([{ t: 1, x: 0.2 }]);
    expect(copy.animations.map((a) => [a.clip, a.start, a.duration])).toEqual([["waving", 1, 1], ["talking", 2.5, 0.5]]);
  });
});

describe("soundtrack change detection", () => {
  it("ignores edits that leave the sound alone and notices the ones that do not", () => {
    const project = createProject("Sound");
    project.scenes = [createScene({ id: "a", duration: 4, objects: [makeCharacter("schoolboy", { id: "boy" })] }), createScene({ id: "b", duration: 4 })];
    useEditor.getState().load(project);
    const e = useEditor.getState;
    const before = e().project!;
    expect(audioChanged(before, before)).toBe(false);
    e().mutateObject("boy", (o) => void (o.x = 0.1));
    expect(audioChanged(before, e().project)).toBe(false);
    e().mutate((d) => void (d.name = "Renamed"));
    expect(audioChanged(before, e().project)).toBe(false);

    const moved = e().project!;
    e().mutateScene((s) => void (s.duration = 5));
    expect(audioChanged(moved, e().project)).toBe(true);
    const longer = e().project!;
    e().addAudioClip({ kind: "sfx", name: "x", src: "audio/x.wav", start: 0, duration: 1 });
    expect(audioChanged(longer, e().project)).toBe(true);
    const withClip = e().project!;
    e().moveScene("a", 1);
    expect(audioChanged(withClip, e().project)).toBe(true);
    expect(audioChanged(null, e().project)).toBe(true);
  });
});
