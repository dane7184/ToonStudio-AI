import { describe, expect, it } from "vitest";
import { createProject, createScene, parseProject, projectSchema, sceneSchema, validateReferences, type Project } from "../src";

const catalog = { characterIds: ["schoolboy"], backgroundIds: ["classroom"], propIds: ["chair"] };

function withObjects(objects: unknown[], audio: unknown[] = []): unknown {
  const p = createProject("Test");
  return { ...p, scenes: [{ ...p.scenes[0], backgroundId: "classroom", objects, audio }] };
}

describe("scene schema validation", () => {
  it("creates a valid empty project with defaults", () => {
    const p = createProject("My story", "16:9");
    expect(projectSchema.safeParse(p).success).toBe(true);
    expect(p.fps).toBe(30);
    expect(p.scenes).toHaveLength(1);
    expect(p.scenes[0].transition).toEqual({ type: "none", duration: 0.5 });
  });

  it("fills object defaults", () => {
    const res = parseProject(withObjects([{ id: "c1", type: "character", name: "Boy", characterId: "schoolboy", x: 0.5, y: 0.8 }]));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const c = res.project.scenes[0].objects[0];
    expect(c).toMatchObject({ scale: 1, rotation: 0, opacity: 1, start: 0, end: null, keyframes: [], animation: "idle", expression: "neutral", flipX: false });
  });

  it("rejects malformed documents with readable paths", () => {
    const bad = withObjects([{ id: "c1", type: "character", name: "Boy", characterId: "schoolboy", x: 0.5, y: 0.8, animation: "moonwalk" }]);
    const res = parseProject(bad);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.issues[0].path).toBe("scenes.0.objects.0.animation");

    expect(parseProject({}).ok).toBe(false);
    expect(parseProject(null).ok).toBe(false);
    expect(parseProject({ ...createProject("x"), scenes: [] }).ok).toBe(false);
    expect(parseProject({ ...createProject("x"), aspectRatio: "4:3" }).ok).toBe(false);
    expect(parseProject({ ...createProject("x"), schemaVersion: 99 }).ok).toBe(false);
    expect(sceneSchema.safeParse({ id: "s", name: "S", duration: 0 }).success).toBe(false);
    expect(sceneSchema.safeParse({ id: "s", name: "S", duration: 5, backgroundColor: "red" }).success).toBe(false);
  });

  it("only allows references to existing assets and objects", () => {
    const res = parseProject(
      withObjects(
        [
          { id: "c1", type: "character", name: "A", characterId: "dragon", x: 0.5, y: 0.8 },
          { id: "p1", type: "prop", name: "P", propId: "spaceship", x: 0.5, y: 0.8 },
          { id: "t1", type: "text", name: "T", text: "hi", x: 0.5, y: 0.2, targetId: "nobody" },
          { id: "t1", type: "text", name: "T2", text: "dup", x: 0.5, y: 0.2 },
          { id: "p2", type: "prop", name: "Held", propId: "chair", x: 0.5, y: 0.8, holderId: "p1" },
        ],
        [{ id: "a1", kind: "voice", name: "line", src: "../../etc/passwd", start: 0, duration: 1, characterObjectId: "ghost" }],
      ),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const issues = validateReferences(res.project, catalog).map((i) => i.message);
    expect(issues).toContain('unknown character "dragon"');
    expect(issues).toContain('unknown prop "spaceship"');
    expect(issues).toContain('unknown target object "nobody"');
    // A prop can only be held by a character.
    expect(issues).toContain('unknown holder character "p1"');
    expect(issues).toContain('duplicate object id "t1"');
    expect(issues).toContain('unknown object "ghost"');
    expect(issues).toContain("asset references must be relative");
  });

  it("accepts a clean project", () => {
    const res = parseProject(withObjects([{ id: "c1", type: "character", name: "A", characterId: "schoolboy", x: 0.5, y: 0.8 }]));
    expect(res.ok && validateReferences(res.project, catalog)).toEqual([]);
  });

  it("flags unknown backgrounds", () => {
    const p: Project = { ...createProject("x"), scenes: [createScene({ backgroundId: "moon" })] };
    expect(validateReferences(p, catalog)[0].message).toBe('unknown background "moon"');
  });
});
