import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { projectDuration } from "@toonstudio/animation-engine";
import { ASSET_CATALOG } from "@toonstudio/character-assets";
import { createProject, createScene, parseProject, validateReferences } from "@toonstudio/scene-schema";
import { createSampleStory } from "@/features/editor/sample-story";
import { makeCharacter, makeProp, makeText } from "@/lib/factories";
import { prepareObjectPaste } from "@/lib/timeline-edit";
import { addKeyframe, removeKeyframe, setAnimatable } from "@/lib/keyframes";
import { browserProjectService as projectService, ProjectValidationError } from "@/services/project-service";
import { useEditor } from "@/stores/editor-store";
import { formatTime, PlaybackClock } from "@/stores/playback";

// The stores use requestAnimationFrame only while playing; give Node a manual one.
let rafQueue: ((t: number) => void)[] = [];
let now = 0;
vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => rafQueue.push(cb));
vi.stubGlobal("cancelAnimationFrame", () => {
  rafQueue = [];
});
vi.spyOn(performance, "now").mockImplementation(() => now);
function advance(ms: number, step = 16) {
  for (let elapsed = 0; elapsed < ms; elapsed += step) {
    now += step;
    const queue = rafQueue;
    rafQueue = [];
    for (const cb of queue) cb(now);
  }
}

describe("playback clock", () => {
  beforeEach(() => {
    rafQueue = [];
    now = 1000;
  });

  it("plays, reports frames, and stops at the end", () => {
    const clock = new PlaybackClock();
    clock.setDuration(1);
    const frames: number[] = [];
    clock.onFrame((t) => frames.push(t));
    const states: boolean[] = [];
    clock.onState(() => states.push(clock.isPlaying()));
    clock.play();
    advance(480);
    expect(clock.getTime()).toBeCloseTo(0.48, 2);
    expect(clock.isPlaying()).toBe(true);
    advance(800);
    expect(clock.getTime()).toBe(1);
    expect(clock.isPlaying()).toBe(false);
    expect(states).toEqual([true, false]);
    expect(frames.every((t, i) => i === 0 || t >= frames[i - 1])).toBe(true);
  });

  it("seeks, clamps, pauses and loops", () => {
    const clock = new PlaybackClock();
    clock.setDuration(2);
    clock.seek(5);
    expect(clock.getTime()).toBe(2);
    clock.seek(-1);
    expect(clock.getTime()).toBe(0);
    clock.play();
    advance(320);
    clock.pause();
    const t = clock.getTime();
    advance(500);
    expect(clock.getTime()).toBe(t);
    clock.loop = true;
    clock.seek(1.9);
    clock.play();
    advance(320);
    expect(clock.getTime()).toBeLessThan(0.5);
    expect(clock.isPlaying()).toBe(true);
    clock.pause();
  });

  it("restarts from zero when played at the end and never plays an empty timeline", () => {
    const clock = new PlaybackClock();
    clock.play();
    expect(clock.isPlaying()).toBe(false);
    clock.setDuration(1);
    clock.seek(1);
    clock.play();
    expect(clock.getTime()).toBe(0);
    clock.pause();
    expect(formatTime(75.5)).toBe("1:15.50");
  });
});

describe("editor store", () => {
  beforeEach(() => {
    useEditor.getState().load(createProject("Store test"));
  });

  it("adds, edits, duplicates and removes objects with undo / redo", () => {
    const e = useEditor.getState;
    const boy = makeCharacter("schoolboy");
    e().addObject(boy);
    expect(e().selectedId).toBe(boy.id);
    e().mutateObject(boy.id, (o) => void (o.x = 0.2));
    e().duplicateObject(boy.id);
    expect(e().project!.scenes[0].objects).toHaveLength(2);
    expect(e().project!.scenes[0].objects[1].id).not.toBe(boy.id);

    e().undo();
    expect(e().project!.scenes[0].objects).toHaveLength(1);
    e().undo();
    expect(e().project!.scenes[0].objects[0].x).toBe(0.5);
    e().redo();
    expect(e().project!.scenes[0].objects[0].x).toBe(0.2);
    e().removeObject(boy.id);
    expect(e().project!.scenes[0].objects).toHaveLength(0);
    expect(e().selectedId).toBeNull();
  });

  it("groups a drag into one undo step", () => {
    const e = useEditor.getState;
    const boy = makeCharacter("schoolboy");
    e().addObject(boy);
    const undoDepth = e().past.length;
    e().checkpoint();
    for (const x of [0.51, 0.55, 0.6]) e().mutateObject(boy.id, (o) => void (o.x = x), { history: false });
    expect(e().past.length).toBe(undoDepth + 1);
    e().undo();
    expect(e().project!.scenes[0].objects[0].x).toBe(0.5);
  });

  it("clears bubble targets when the speaker is deleted", () => {
    const e = useEditor.getState;
    const boy = makeCharacter("schoolboy");
    e().addObject(boy);
    e().addObject(makeText("speech", { targetId: boy.id }));
    e().removeObject(boy.id);
    const text = e().project!.scenes[0].objects[0];
    expect(text.type === "text" && text.targetId).toBeNull();
    expect(validateReferences(e().project!, ASSET_CATALOG)).toEqual([]);
  });

  it("keeps held props with their holder: copied scenes remap it, deleting the holder frees the prop", () => {
    const e = useEditor.getState;
    const boy = makeCharacter("schoolboy");
    e().addObject(boy);
    const cup = makeProp("cup", { holderId: boy.id });
    e().addObject(cup);
    e().duplicateScene(e().project!.scenes[0].id);
    const copy = e().project!.scenes[1];
    const copiedCup = copy.objects.find((o) => o.type === "prop")!;
    expect(copiedCup.type === "prop" && copiedCup.holderId).toBe(copy.objects.find((o) => o.type === "character")!.id);
    // Pasted into a scene without the holder, it stands on its own.
    const pasted = prepareObjectPaste(cup, createScene({ duration: 5 }));
    expect(pasted.type === "prop" && pasted.holderId).toBeNull();
    e().removeObject(copiedCup.type === "prop" ? copiedCup.holderId! : "");
    const freed = e().project!.scenes[1].objects.find((o) => o.type === "prop")!;
    expect(freed.type === "prop" && freed.holderId).toBeNull();
    expect(validateReferences(e().project!, ASSET_CATALOG)).toEqual([]);
  });

  it("manages scenes: add, duplicate with remapped ids, reorder, delete", () => {
    const e = useEditor.getState;
    const boy = makeCharacter("schoolboy");
    e().addObject(boy);
    e().addObject(makeText("speech", { targetId: boy.id }));
    const first = e().project!.scenes[0].id;
    e().duplicateScene(first);
    const copy = e().project!.scenes[1];
    expect(e().activeSceneId).toBe(copy.id);
    const copiedBoy = copy.objects.find((o) => o.type === "character")!;
    const copiedText = copy.objects.find((o) => o.type === "text")!;
    expect(copiedBoy.id).not.toBe(boy.id);
    expect(copiedText.type === "text" && copiedText.targetId).toBe(copiedBoy.id);
    expect(validateReferences(e().project!, ASSET_CATALOG)).toEqual([]);

    e().addScene();
    expect(e().project!.scenes).toHaveLength(3);
    e().moveScene(first, 2);
    expect(e().project!.scenes[2].id).toBe(first);
    e().removeScene(first);
    expect(e().project!.scenes).toHaveLength(2);
    e().removeScene(e().project!.scenes[0].id);
    e().removeScene(e().project!.scenes[0].id);
    expect(e().project!.scenes).toHaveLength(1);
  });

  it("reorders layers", () => {
    const e = useEditor.getState;
    const a = makeCharacter("schoolboy");
    const b = makeCharacter("teacher");
    const c = makeCharacter("young-man");
    [a, b, c].forEach((o) => e().addObject(o));
    const order = () => [...e().project!.scenes[0].objects].sort((x, y) => x.z - y.z).map((o) => o.id);
    expect(order()).toEqual([a.id, b.id, c.id]);
    e().reorderObject(a.id, "front");
    expect(order()).toEqual([b.id, c.id, a.id]);
    e().reorderObject(a.id, "backward");
    expect(order()).toEqual([b.id, a.id, c.id]);
    e().reorderObject(c.id, "back");
    expect(order()).toEqual([c.id, b.id, a.id]);
  });
});

describe("keyframe editing", () => {
  it("edits base values until a property is animated, then auto-keys", () => {
    const boy = makeCharacter("schoolboy");
    setAnimatable(boy, "x", 0.3, 2);
    expect(boy.x).toBe(0.3);
    expect(boy.keyframes).toHaveLength(0);
    addKeyframe(boy, 0);
    setAnimatable(boy, "x", 0.8, 2);
    expect(boy.keyframes.map((k) => [k.t, k.x])).toEqual([[0, 0.3], [2, 0.8]]);
    setAnimatable(boy, "x", 0.9, 2.01);
    expect(boy.keyframes).toHaveLength(2);
    removeKeyframe(boy, 0);
    removeKeyframe(boy, 2);
    expect(boy.keyframes).toHaveLength(0);
    expect(boy.x).toBe(0.9);
  });
});

describe("project save and load", () => {
  it("ships a valid sample story", () => {
    const sample = createSampleStory();
    expect(parseProject(JSON.parse(JSON.stringify(sample))).ok).toBe(true);
    expect(validateReferences(sample, ASSET_CATALOG)).toEqual([]);
    expect(sample.scenes).toHaveLength(3);
    expect(projectDuration(sample)).toBe(22);
  });

  it("round-trips a project through local storage", async () => {
    const sample = createSampleStory();
    await projectService.save(sample, "data:image/png;base64,AAAA");
    const loaded = await projectService.get(sample.id);
    expect(loaded).toEqual(sample);
    const list = await projectService.list();
    const row = list.find((p) => p.id === sample.id)!;
    expect(row).toMatchObject({ name: sample.name, sceneCount: 3, duration: 22, aspectRatio: "9:16", thumbnail: "data:image/png;base64,AAAA" });

    // Saving without a thumbnail keeps the old one.
    await projectService.save({ ...sample, name: "Renamed in editor" });
    expect((await projectService.list()).find((p) => p.id === sample.id)).toMatchObject({ name: "Renamed in editor", thumbnail: "data:image/png;base64,AAAA" });
  });

  it("renames, duplicates and deletes", async () => {
    const p = createProject("Original");
    await projectService.save(p, null);
    await projectService.rename(p.id, "  New name  ");
    expect((await projectService.get(p.id)).name).toBe("New name");
    await expect(projectService.rename(p.id, "   ")).rejects.toThrow();
    const copy = await projectService.duplicate(p.id);
    expect(copy.id).not.toBe(p.id);
    expect(copy.name).toBe("New name (copy)");
    await projectService.remove(p.id);
    await expect(projectService.get(p.id)).rejects.toThrow("Project not found");
    expect((await projectService.get(copy.id)).name).toBe("New name (copy)");
  });

  it("exports and re-imports a project file with its assets", async () => {
    const sample = createSampleStory();
    await projectService.save(sample, null);
    const png = new File([new Uint8Array([137, 80, 78, 71])], "pic.png", { type: "image/png" });
    const ref = await projectService.saveAsset(sample.id, png);
    expect(ref).toMatch(/^assets\/img-[a-z0-9]+\.png$/);

    const { blob, extension } = await projectService.exportFile(sample.id);
    expect(extension).toBe("toonstudio.json");
    const imported = await projectService.importFile(new File([await blob.text()], "story.json", { type: "application/json" }));
    expect(imported.id).not.toBe(sample.id);
    expect(imported.scenes).toEqual(sample.scenes);
    const assets = await projectService.loadAssets(imported.id);
    expect(Object.keys(assets)).toEqual([ref]);
    expect(assets[ref]).toMatch(/^data:image\/png;base64,/);
  });

  it("refuses invalid files, unknown assets and unsafe uploads", async () => {
    const file = (text: string) => new File([text], "x.json", { type: "application/json" });
    await expect(projectService.importFile(file("not json"))).rejects.toThrow("not valid JSON");
    await expect(projectService.importFile(file("{}"))).rejects.toBeInstanceOf(ProjectValidationError);
    const bad = createProject("Bad");
    bad.scenes[0].backgroundId = "volcano-lair";
    await expect(projectService.importFile(file(JSON.stringify(bad)))).rejects.toThrow("references assets that do not exist");
    await expect(projectService.save(bad)).rejects.toBeInstanceOf(ProjectValidationError);

    const exe = new File(["MZ"], "evil.exe", { type: "application/x-msdownload" });
    await expect(projectService.saveAsset("p", exe)).rejects.toThrow("Only SVG, PNG and JPEG");

    // Asset entries with path traversal or non-image payloads are dropped on import.
    const good = createProject("Good");
    const bundle = { format: "toonstudio-project", version: 1, project: good, thumbnail: "javascript:alert(1)", assets: { "../../evil.png": "data:image/png;base64,AAAA", "assets/ok-1.png": "data:text/html;base64,AAAA" } };
    const imported = await projectService.importFile(file(JSON.stringify(bundle)));
    expect(await projectService.loadAssets(imported.id)).toEqual({});
    expect((await projectService.list()).find((p) => p.id === imported.id)!.thumbnail).toBeNull();
  });
});
