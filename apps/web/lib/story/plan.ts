/**
 * The story plan returned by POST /ai/story. The API validates it before
 * answering; it is checked again here because the editor only ever builds
 * scenes from data it has verified itself.
 */
import { z } from "zod";
import { ASSET_CATALOG } from "@toonstudio/character-assets";
import { animationIdSchema, expressionIdSchema } from "@toonstudio/scene-schema";

const characterId = z.string().refine((v) => ASSET_CATALOG.characterIds.includes(v), "unknown character");
const backgroundId = z.string().refine((v) => ASSET_CATALOG.backgroundIds.includes(v), "unknown background");

export const storyLineSchema = z.object({
  speaker: characterId,
  text: z.string().min(1).max(160),
  emotion: expressionIdSchema,
  action: animationIdSchema,
});
export type StoryLine = z.infer<typeof storyLineSchema>;

export const storySceneSchema = z.object({
  title: z.string().min(1).max(60),
  background: backgroundId,
  narration: z.string().max(240),
  lines: z.array(storyLineSchema).max(4),
});
export type StoryScene = z.infer<typeof storySceneSchema>;

export const storySchema = z
  .object({
    title: z.string().min(1).max(80),
    characters: z.array(z.object({ id: characterId, name: z.string().min(1).max(24) })).min(1).max(4),
    scenes: z.array(storySceneSchema).min(2).max(8),
  })
  .superRefine((story, ctx) => {
    const cast = new Set(story.characters.map((c) => c.id));
    if (cast.size !== story.characters.length) ctx.addIssue({ code: "custom", path: ["characters"], message: "duplicate character" });
    story.scenes.forEach((scene, i) => {
      if (!scene.narration && scene.lines.length === 0) ctx.addIssue({ code: "custom", path: ["scenes", i], message: "empty scene" });
      scene.lines.forEach((line, j) => {
        if (!cast.has(line.speaker)) ctx.addIssue({ code: "custom", path: ["scenes", i, "lines", j, "speaker"], message: "speaker is not in the cast" });
      });
    });
  });
export type Story = z.infer<typeof storySchema>;

export interface StoryAttempt {
  attempt: number;
  ok: boolean;
  errors: string[];
  seconds: number;
}

export interface StoryResult {
  story: Story;
  /** Who wrote it: the local model, or the built-in templates. */
  source: "ollama" | "template";
  model: string | null;
  attempts: StoryAttempt[];
  /** Why the templates were used although a model was asked; null otherwise. */
  fallbackReason: string | null;
  seconds: number;
}
