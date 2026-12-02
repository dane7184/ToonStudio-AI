import { describe, expect, it } from "vitest";
import { characterInputFor, visemeFor } from "@toonstudio/animation-engine";
import { ASSET_CATALOG } from "@toonstudio/character-assets";
import { parseProject, validateReferences, type CharacterObject, type TextObject } from "@toonstudio/scene-schema";
import { buildStoryProject, buildStoryScenes, estimateSpeech, speechItems, speechKey, type StoryAudio } from "@/lib/story/build";
import { storySchema, type Story } from "@/lib/story/plan";
import { voiceSummary } from "@/services/ai-service";

const STORY: Story = storySchema.parse({
  title: "The Brave Reader",
  characters: [
    { id: "schoolgirl", name: "Mia" },
    { id: "teacher", name: "Ms. Lee" },
  ],
  scenes: [
    {
      title: "A hard book",
      background: "classroom",
      narration: "Mia was afraid to read aloud.",
      lines: [
        { speaker: "teacher", text: "Mia, will you read for us?", emotion: "happy", action: "pointing" },
        { speaker: "schoolgirl", text: "I am too scared.", emotion: "sad", action: "talking" },
      ],
    },
    { title: "Practice", background: "bedroom", narration: "", lines: [{ speaker: "schoolgirl", text: "One page every night.", emotion: "neutral", action: "idle" }] },
    { title: "The big day", background: "library", narration: "A week later she stood up.", lines: [] },
  ],
});

const fixed = { aspectRatio: "9:16" as const, id: "proj-story", now: "2026-01-01T00:00:00.000Z" };
const characters = (objects: unknown[]) => objects.filter((o): o is CharacterObject => (o as CharacterObject).type === "character");
const texts = (objects: unknown[]) => objects.filter((o): o is TextObject => (o as TextObject).type === "text");

describe("story plan", () => {
  it("rejects plans the builder could not place", () => {
    const bad = (patch: (s: Story) => void) => {
      const copy = structuredClone(STORY);
      patch(copy);
      return storySchema.safeParse(copy).success;
    };
    expect(bad(() => {})).toBe(true);
    expect(bad((s) => void (s.scenes[0].background = "moon"))).toBe(false);
    expect(bad((s) => void (s.scenes[0].lines[0].speaker = "young-man"))).toBe(false);
    expect(bad((s) => void (s.scenes[0].lines[0].speaker = "robot"))).toBe(false);
    expect(bad((s) => void ((s.scenes[0].lines[0] as { emotion: string }).emotion = "joyful"))).toBe(false);
    expect(bad((s) => void s.characters.push({ id: "teacher", name: "Twin" }))).toBe(false);
    expect(bad((s) => void (s.scenes[2].narration = ""))).toBe(false);
    expect(bad((s) => void (s.scenes[0].lines[0].text = "x".repeat(161)))).toBe(false);
  });

  it("lists what is spoken, with the voice of each speaker", () => {
    expect(speechItems(STORY).map((i) => [i.key, i.speaker, i.gender])).toEqual([
      ["0:narration", null, null],
      ["0:0", "teacher", "female"],
      ["0:1", "schoolgirl", "child"],
      ["1:0", "schoolgirl", "child"],
      ["2:narration", null, null],
    ]);
  });
});

describe("story to project", () => {
  it("builds a valid project and is deterministic", () => {
    const project = buildStoryProject(STORY, fixed);
    expect(buildStoryProject(STORY, fixed)).toEqual(project);
    const parsed = parseProject(JSON.parse(JSON.stringify(project)));
    expect(parsed.ok).toBe(true);
    expect(validateReferences(project, ASSET_CATALOG)).toEqual([]);
    expect(project.name).toBe("The Brave Reader");
    expect(project.scenes.map((s) => [s.id, s.name, s.backgroundId, s.transition.type])).toEqual([
      ["story-1", "A hard book", "classroom", "none"],
      ["story-2", "Practice", "bedroom", "fade"],
      ["story-3", "The big day", "library", "slide-left"],
    ]);
  });

  it("stages the speakers, and the main character when nobody speaks", () => {
    const [one, two, three] = buildStoryProject(STORY, fixed).scenes;
    expect(characters(one.objects).map((c) => [c.name, c.characterId, c.x, c.flipX])).toEqual([
      ["Ms. Lee", "teacher", 0.3, false],
      ["Mia", "schoolgirl", 0.7, true],
    ]);
    expect(characters(two.objects).map((c) => [c.name, c.x])).toEqual([["Mia", 0.5]]);
    expect(characters(three.objects).map((c) => c.name)).toEqual(["Mia"]);
    expect(texts(one.objects).find((t) => t.style === "title")?.text).toBe("The Brave Reader");
    expect(texts(two.objects).some((t) => t.style === "title")).toBe(false);
    expect(three.narration).toBe("A week later she stood up.");
  });

  it("puts lines one after another, each with a bubble, a gesture and an expression", () => {
    const scene = buildStoryProject(STORY, fixed).scenes[0];
    const narration = texts(scene.objects).find((t) => t.style === "subtitle")!;
    const bubbles = texts(scene.objects).filter((t) => t.style === "speech");
    const [teacher, mia] = characters(scene.objects);
    expect(bubbles.map((b) => [b.text, b.targetId])).toEqual([
      ["Mia, will you read for us?", teacher.id],
      ["I am too scared.", mia.id],
    ]);
    expect(narration.start).toBe(0.5);
    expect(bubbles[0].start).toBeGreaterThanOrEqual(narration.start + estimateSpeech(STORY.scenes[0].narration));
    expect(bubbles[1].start).toBeGreaterThanOrEqual(bubbles[0].end!);
    expect(scene.duration).toBeGreaterThan(bubbles[1].end!);
    expect(bubbles.every((b) => b.x - b.maxWidth / 2 >= 0 && b.x + b.maxWidth / 2 <= 1)).toBe(true);

    expect(teacher.animations).toMatchObject([{ clip: "pointing", start: bubbles[0].start }]);
    expect(teacher.expressions).toMatchObject([{ expression: "happy", start: bubbles[0].start }]);
    expect(mia.animations).toMatchObject([{ clip: "talking", start: bubbles[1].start }]);
    // Without audio the bubble moves the speaker's mouth, and only the speaker's.
    const mid = bubbles[1].start + 0.3;
    expect(visemeFor(scene, mia, mid)).not.toBeNull();
    expect(visemeFor(scene, teacher, mid)).toBeNull();
    expect(characterInputFor(scene, mia, mid).baseExpression).toBe("neutral");
    // "idle" as a speaking gesture becomes talking; a neutral line adds no expression clip.
    const alone = characters(buildStoryProject(STORY, fixed).scenes[1].objects)[0];
    expect(alone.animations[0].clip).toBe("talking");
    expect(alone.expressions).toEqual([]);
  });

  it("retimes the scene around the measured voice clips", () => {
    const cues = [{ start: 0, end: 4, value: "D" as const }];
    const audio: StoryAudio = {
      [speechKey(0, "narration")]: { ref: "audio/tts-n.wav", duration: 5, cues },
      [speechKey(0, 0)]: { ref: "audio/tts-0.wav", duration: 4, cues },
      // 0:1 failed: it keeps its bubble and estimated length
    };
    const estimated = buildStoryProject(STORY, fixed).scenes[0];
    const scene = buildStoryProject(STORY, { ...fixed, audio }).scenes[0];
    const [teacher, mia] = characters(scene.objects);
    const bubbles = texts(scene.objects).filter((t) => t.style === "speech");

    expect(scene.audio.map((a) => [a.src, a.start, a.duration, a.characterObjectId, a.mouthCues?.length ?? null, a.text])).toEqual([
      ["audio/tts-n.wav", 0.5, 5, null, null, "Mia was afraid to read aloud."],
      ["audio/tts-0.wav", bubbles[0].start, 4, teacher.id, 1, "Mia, will you read for us?"],
    ]);
    expect(bubbles[0].start).toBeGreaterThanOrEqual(5.5);
    expect(teacher.animations[0].duration).toBe(4);
    expect(bubbles[1].start).toBeGreaterThanOrEqual(bubbles[0].start + 4);
    expect(scene.duration).toBeGreaterThan(estimated.duration);
    expect(scene.audio.every((a) => a.start + a.duration <= scene.duration)).toBe(true);
    expect(visemeFor(scene, teacher, bubbles[0].start + 1)).toBe("D");
    expect(visemeFor(scene, mia, bubbles[1].start + 0.3)).not.toBeNull();
    expect(validateReferences(buildStoryProject(STORY, { ...fixed, audio }), ASSET_CATALOG)).toEqual([]);
  });

  it("fits every aspect ratio and three speakers, and can prefix scene ids", () => {
    const crowd: Story = storySchema.parse({
      ...STORY,
      characters: [...STORY.characters, { id: "schoolboy", name: "Sam" }],
      scenes: [
        { title: "All", background: "park", narration: "", lines: ["teacher", "schoolgirl", "schoolboy"].map((speaker) => ({ speaker, text: "Hello there, friends.", emotion: "happy", action: "waving" })) },
        STORY.scenes[1],
      ],
    });
    for (const aspectRatio of ["9:16", "16:9", "1:1"] as const) {
      const scenes = buildStoryScenes(crowd, { aspectRatio, idPrefix: "more", showTitle: false });
      expect(scenes.map((s) => s.id)).toEqual(["more-1", "more-2"]);
      expect(characters(scenes[0].objects).map((c) => c.x)).toEqual([0.2, 0.5, 0.8]);
      expect(texts(scenes[0].objects).every((t) => t.style !== "title" && t.x - t.maxWidth / 2 >= 0 && t.x + t.maxWidth / 2 <= 1)).toBe(true);
      expect(new Set(scenes[0].objects.map((o) => o.id)).size).toBe(scenes[0].objects.length);
    }
  });

  it("summarises how the voices went", () => {
    const base = { audio: {}, urls: {}, total: 4, missing: 0, amplitude: 0, warning: null };
    expect(voiceSummary(null)).toBeNull();
    expect(voiceSummary(base)).toMatchObject({ level: "success" });
    expect(voiceSummary({ ...base, amplitude: 2 })?.text).toContain("Rhubarb");
    expect(voiceSummary({ ...base, missing: 1, warning: "Voice failed" })?.text).toContain("1 of 4");
    expect(voiceSummary({ ...base, missing: 4, warning: "No text-to-speech voice is installed." })).toMatchObject({ level: "warning" });
  });
});
