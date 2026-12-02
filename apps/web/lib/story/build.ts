/**
 * Story plan -> scenes. Pure and deterministic: the same story, options and
 * measured audio always give the same scenes, so the flow can build once with
 * estimated timing, generate the voices, and build again around the real
 * clip lengths.
 */
import { getCharacter } from "@toonstudio/character-assets";
import { audioClipSchema, createScene, newId, projectSchema, SCHEMA_VERSION, type AudioClip, type Project, type Scene, type SceneObject } from "@toonstudio/scene-schema";
import type { AspectRatio, MouthCue } from "@toonstudio/shared-types";
import { makeCharacter, makeText } from "@/lib/factories";
import type { Story } from "./plan";

/** A generated voice clip for one narration or line. */
export interface SpokenAudio {
  ref: string;
  duration: number;
  cues: MouthCue[] | null;
}
/** Keyed by `speechKey`. Missing entries fall back to estimated timing and a speech bubble only. */
export type StoryAudio = Record<string, SpokenAudio>;

export const speechKey = (sceneIndex: number, line: number | "narration") => `${sceneIndex}:${line}`;

export interface SpeechItem {
  key: string;
  text: string;
  /** Character id of the speaker; null for the narrator. */
  speaker: string | null;
  gender: "male" | "female" | "child" | null;
}

/** Everything that is spoken, in story order. */
export function speechItems(story: Story): SpeechItem[] {
  const items: SpeechItem[] = [];
  story.scenes.forEach((scene, i) => {
    if (scene.narration) items.push({ key: speechKey(i, "narration"), text: scene.narration, speaker: null, gender: null });
    scene.lines.forEach((line, j) => items.push({ key: speechKey(i, j), text: line.text, speaker: line.speaker, gender: getCharacter(line.speaker)?.voice ?? null }));
  });
  return items;
}

/** Seconds a sentence takes to say when there is no audio to measure. */
export function estimateSpeech(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.min(14, Math.max(1.2, round(0.5 + words * 0.38)));
}

const round = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

const SLOTS: Record<number, number[]> = { 1: [0.5], 2: [0.3, 0.7], 3: [0.2, 0.5, 0.8] };
const LEAD_IN = 0.5;
const GAP = 0.35;
const TAIL = 0.8;
const TITLE_SECONDS = 2.4;
const TRANSITIONS = ["fade", "slide-left"] as const;

export interface BuildOptions {
  aspectRatio: AspectRatio;
  audio?: StoryAudio;
  /** Prefix of the scene ids; must be unique within the project the scenes go into. */
  idPrefix?: string;
  /** Show the story title over the first scene. */
  showTitle?: boolean;
}

export function buildStoryScenes(story: Story, options: BuildOptions): Scene[] {
  const { aspectRatio, audio = {}, idPrefix = "story", showTitle = true } = options;
  const portrait = aspectRatio === "9:16";
  const bubbleWidth = portrait ? 0.6 : 0.36;
  const bubbleY = portrait ? 0.4 : 0.36;
  const names = new Map(story.characters.map((c) => [c.id, c.name]));

  return story.scenes.map((plan, si) => {
    // On stage: whoever speaks in this scene, in order of appearance; the main character when nobody does.
    const present = [...new Set(plan.lines.map((l) => l.speaker))].slice(0, 3);
    if (present.length === 0) present.push(story.characters[0].id);
    const slots = SLOTS[present.length];
    const characters = present.map((id, i) =>
      makeCharacter(id, { id: `c-${id}`, name: names.get(id) ?? id, x: slots[i], y: 0.9, scale: present.length === 3 && portrait ? 0.92 : 1.05, flipX: slots[i] > 0.5, z: i + 1 }),
    );
    const byId = new Map(characters.map((c) => [c.characterId, c]));
    const texts: SceneObject[] = [];
    const clips: AudioClip[] = [];
    const voice = (key: string, name: string, start: number, speakerObjectId: string | null): number | null => {
      const spoken = audio[key];
      if (!spoken) return null;
      clips.push(
        audioClipSchema.parse({ id: `a-${key.split(":")[1]}`, kind: "voice", name: name.slice(0, 60), src: spoken.ref, track: 0, start, duration: spoken.duration, sourceDuration: spoken.duration, characterObjectId: speakerObjectId, text: name, mouthCues: speakerObjectId ? spoken.cues : null }),
      );
      return spoken.duration;
    };

    const transition = si === 0 ? { type: "none" as const, duration: 0.5 } : { type: TRANSITIONS[(si - 1) % TRANSITIONS.length], duration: 0.5 };
    // Nobody speaks while the scene is still sliding in.
    let t = LEAD_IN + (si === 0 ? 0 : transition.duration);
    if (si === 0 && showTitle) texts.push(makeText("title", { id: "t-title", name: "Title", text: story.title, fontSize: portrait ? 84 : 76, y: 0.12, z: 20, end: TITLE_SECONDS }));

    if (plan.narration) {
      const length = voice(speechKey(si, "narration"), plan.narration, t, null) ?? estimateSpeech(plan.narration);
      texts.push(makeText("subtitle", { id: "t-narration", name: "Narration", text: plan.narration, z: 19, start: round(t), end: round(t + length + 0.3) }));
      t = round(t + length + GAP + 0.1);
    }

    plan.lines.forEach((line, li) => {
      const speaker = byId.get(line.speaker);
      if (!speaker) return; // a fourth speaker does not fit on stage; the server rejects such stories
      const length = voice(speechKey(si, li), line.text, t, speaker.id) ?? estimateSpeech(line.text);
      const start = round(t);
      speaker.animations.push({ id: `an-${li}`, clip: line.action === "idle" ? "talking" : line.action, start, duration: round(length), speed: 1, loop: true });
      if (line.emotion !== "neutral") speaker.expressions.push({ id: `ex-${li}`, expression: line.emotion, start, duration: round(length + 0.4) });
      texts.push(
        makeText("speech", { id: `b-${li}`, name: `${speaker.name} says`, text: line.text, x: clamp(speaker.x, bubbleWidth / 2 + 0.04, 1 - bubbleWidth / 2 - 0.04), y: bubbleY, maxWidth: bubbleWidth, targetId: speaker.id, z: 10 + li, start, end: round(t + length + 0.25) }),
      );
      t = round(t + length + GAP);
    });

    const duration = Math.max(3, Math.ceil((t - GAP + TAIL) * 10) / 10, si === 0 && showTitle ? TITLE_SECONDS + 0.6 : 0);
    const zoomIn = si % 2 === 0;
    return createScene({
      id: `${idPrefix}-${si + 1}`,
      name: plan.title,
      description: plan.narration || plan.lines[0]?.text || "",
      narration: plan.narration,
      duration,
      backgroundId: plan.background,
      transition,
      camera: [
        { t: 0, x: 0.5, y: 0.5, zoom: zoomIn ? 1 : 1.08 },
        { t: duration, x: 0.5, y: 0.52, zoom: zoomIn ? 1.08 : 1, ease: "none" },
      ],
      objects: [...characters, ...texts],
      audio: clips,
    });
  });
}

export function buildStoryProject(story: Story, options: BuildOptions & { id?: string; createdAt?: string; now?: string }): Project {
  const now = options.now ?? new Date().toISOString();
  return projectSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    id: options.id ?? newId("proj"),
    name: story.title,
    aspectRatio: options.aspectRatio,
    fps: 30,
    scenes: buildStoryScenes(story, options),
    audio: [],
    createdAt: options.createdAt ?? now,
    updatedAt: now,
  });
}
