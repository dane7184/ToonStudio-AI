/** Story generation and the story-to-video flow (story plan -> voices -> scenes). */
import type { Project, Scene } from "@toonstudio/scene-schema";
import type { AspectRatio } from "@toonstudio/shared-types";
import { buildStoryProject, buildStoryScenes, speechItems, type StoryAudio } from "@/lib/story/build";
import { storySchema, type Story, type StoryResult } from "@/lib/story/plan";
import { api, ApiError } from "./api";
import { textToSpeech } from "./audio-service";
import { projectService } from "./project-service";

export interface AiStatus {
  provider: string;
  baseUrl: string;
  model: string;
  reachable: boolean;
  modelInstalled: boolean;
  models: string[];
  detail: string;
}

export function aiStatus(): Promise<AiStatus> {
  return api<AiStatus>("/ai/status", { timeoutMs: 5000 });
}

/** Ask the local server for a story. It always answers with a valid one; `source` says who wrote it. */
export async function generateStory(input: { prompt: string; sceneCount: number; mode?: "auto" | "template" }, signal?: AbortSignal): Promise<StoryResult> {
  const result = await api<StoryResult>("/ai/story", { method: "POST", json: { prompt: input.prompt, sceneCount: input.sceneCount, mode: input.mode ?? "auto" }, signal });
  const parsed = storySchema.safeParse(result.story);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`The server returned a story the editor cannot use (${issue.path.join(".")}: ${issue.message}).`);
  }
  return { ...result, story: parsed.data };
}

export interface VoiceProgress {
  done: number;
  total: number;
}

export interface VoiceOutcome {
  audio: StoryAudio;
  /** Media URLs of the generated files, keyed by asset reference. */
  urls: Record<string, string>;
  total: number;
  /** Lines that have no voice; they keep their speech bubble and estimated timing. */
  missing: number;
  /** Lines whose mouth movement follows the volume because Rhubarb was unavailable. */
  amplitude: number;
  warning: string | null;
}

/**
 * Speak every narration and line of a story into a project's audio folder,
 * one at a time (the voice model and Rhubarb run on the CPU). A line that
 * fails is skipped; when speech is unavailable altogether the loop stops early.
 */
export async function synthesizeStory(projectId: string, story: Story, onProgress?: (p: VoiceProgress) => void, signal?: AbortSignal): Promise<VoiceOutcome> {
  const items = speechItems(story);
  const out: VoiceOutcome = { audio: {}, urls: {}, total: items.length, missing: 0, amplitude: 0, warning: null };
  for (let i = 0; i < items.length; i++) {
    signal?.throwIfAborted();
    onProgress?.({ done: i, total: items.length });
    const item = items[i];
    try {
      const speech = await textToSpeech({ projectId, text: item.text, gender: item.gender });
      out.audio[item.key] = { ref: speech.ref, duration: speech.duration, cues: item.speaker ? (speech.lipSync?.cues ?? null) : null };
      out.urls[speech.ref] = speech.url;
      if (item.speaker && speech.lipSync && speech.lipSync.provider !== "rhubarb") out.amplitude++;
    } catch (e) {
      out.warning = e instanceof Error ? e.message : "Speech could not be generated.";
      // Nothing can speak (no voices, server gone): do not repeat the same failure for every line.
      if (e instanceof ApiError && (e.status === 0 || e.status === 503 || e.status === 404)) break;
    }
  }
  out.missing = items.length - Object.keys(out.audio).length;
  onProgress?.({ done: items.length, total: items.length });
  return out;
}

export type FlowStep = { step: "project" } | ({ step: "voices" } & VoiceProgress) | { step: "saving" };

/**
 * Story -> saved project. The project is stored first (speech files live in
 * its folder), the voices are generated, and the scenes are rebuilt around the
 * measured clip lengths. Aborting removes the half-made project.
 */
export async function createStoryProject(input: { story: Story; aspectRatio: AspectRatio; voices: boolean; onStep?: (s: FlowStep) => void; signal?: AbortSignal }): Promise<{ project: Project; voices: VoiceOutcome | null }> {
  const { story, aspectRatio, onStep, signal } = input;
  onStep?.({ step: "project" });
  const draft = buildStoryProject(story, { aspectRatio });
  await projectService.save(draft, null);
  if (!input.voices) return { project: draft, voices: null };
  try {
    const voices = await synthesizeStory(draft.id, story, (p) => onStep?.({ step: "voices", ...p }), signal);
    signal?.throwIfAborted();
    onStep?.({ step: "saving" });
    const project = buildStoryProject(story, { aspectRatio, audio: voices.audio, id: draft.id, createdAt: draft.createdAt });
    await projectService.save(project, null);
    return { project, voices };
  } catch (e) {
    if (signal?.aborted) await projectService.remove(draft.id).catch(() => {});
    throw e;
  }
}

/** Story -> scenes with voices, for adding to a project that is already open and saved. */
export async function createStoryScenes(input: { projectId: string; story: Story; aspectRatio: AspectRatio; voices: boolean; idPrefix: string; onProgress?: (p: VoiceProgress) => void; signal?: AbortSignal }): Promise<{ scenes: Scene[]; voices: VoiceOutcome | null }> {
  const voices = input.voices ? await synthesizeStory(input.projectId, input.story, input.onProgress, input.signal) : null;
  input.signal?.throwIfAborted();
  return { scenes: buildStoryScenes(input.story, { aspectRatio: input.aspectRatio, audio: voices?.audio, idPrefix: input.idPrefix, showTitle: false }), voices };
}

/** One sentence about how the voices went, or null when there is nothing to say. */
export function voiceSummary(v: VoiceOutcome | null): { level: "success" | "warning"; text: string } | null {
  if (!v || v.total === 0) return null;
  if (v.missing === v.total) return { level: "warning", text: `No voices were generated (${v.warning ?? "speech is unavailable"}). The story uses speech bubbles; add voices later from the Audio panel.` };
  if (v.missing > 0) return { level: "warning", text: `${v.missing} of ${v.total} lines have no voice (${v.warning ?? "speech failed"}).` };
  if (v.amplitude > 0) return { level: "warning", text: `Voices added. Lip-sync follows the volume for ${v.amplitude} line${v.amplitude === 1 ? "" : "s"} because Rhubarb was unavailable.` };
  return { level: "success", text: `${v.total} voice line${v.total === 1 ? "" : "s"} added with lip-sync.` };
}
