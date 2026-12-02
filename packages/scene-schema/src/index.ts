/**
 * Project / scene document schema. The project JSON document is the source of
 * truth for everything editable; the editor, the preview and the exporter all
 * read this shape.
 *
 * Conventions
 * - Positions are normalised to the stage: x,y in 0..1 (may go slightly outside).
 * - `scale` 1 means "natural size" for the object type (see animation-engine/scene.ts).
 * - Times are seconds, local to the owning scene.
 * - Rotation is degrees, clockwise.
 */
import { z } from "zod";

export const SCHEMA_VERSION = 1;

export const aspectRatioSchema = z.enum(["9:16", "16:9", "1:1"]);

export const ANIMATION_IDS = [
  "idle",
  "walking",
  "running",
  "talking",
  "sitting",
  "standing",
  "jumping",
  "waving",
  "thinking",
  "crying",
  "laughing",
  "dancing",
  "pointing",
  "clapping",
  "sleeping",
  "surprised",
  "angry",
  "eating",
  "drinking",
] as const;
export const animationIdSchema = z.enum(ANIMATION_IDS);
export type AnimationId = z.infer<typeof animationIdSchema>;

export const EXPRESSION_IDS = [
  "neutral",
  "happy",
  "sad",
  "angry",
  "surprised",
  "thinking",
  "laughing",
  "crying",
  "sleepy",
] as const;
export const expressionIdSchema = z.enum(EXPRESSION_IDS);
export type ExpressionId = z.infer<typeof expressionIdSchema>;

export const TRANSITION_TYPES = ["none", "fade", "slide-left", "slide-right", "slide-up", "slide-down"] as const;
export const transitionSchema = z.object({
  type: z.enum(TRANSITION_TYPES).default("none"),
  duration: z.number().min(0).max(5).default(0.5),
});
export type Transition = z.infer<typeof transitionSchema>;

const id = z.string().min(1).max(80);
const time = z.number().min(0).max(3600);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const keyframeSchema = z.object({
  t: time,
  x: z.number().optional(),
  y: z.number().optional(),
  scale: z.number().positive().optional(),
  rotation: z.number().optional(),
  opacity: z.number().min(0).max(1).optional(),
  ease: z.string().max(40).optional(),
});
export type Keyframe = z.infer<typeof keyframeSchema>;
export const KEYFRAME_PROPS = ["x", "y", "scale", "rotation", "opacity"] as const;
export type KeyframeProp = (typeof KEYFRAME_PROPS)[number];

const baseObject = {
  id,
  name: z.string().max(120),
  x: z.number().min(-2).max(3),
  y: z.number().min(-2).max(3),
  scale: z.number().positive().max(20).default(1),
  rotation: z.number().default(0),
  opacity: z.number().min(0).max(1).default(1),
  z: z.number().int().default(0),
  /** Visibility window inside the scene. `end: null` = until the scene ends. */
  start: time.default(0),
  end: time.nullable().default(null),
  keyframes: z.array(keyframeSchema).default([]),
  hidden: z.boolean().default(false),
  locked: z.boolean().default(false),
};

export const customizationSchema = z.object({
  skin: color.optional(),
  hair: color.optional(),
  top: color.optional(),
  bottom: color.optional(),
  shoes: color.optional(),
  accent: color.optional(),
  hairStyle: z.string().max(40).optional(),
});
export type Customization = z.infer<typeof customizationSchema>;

export const animationSegmentSchema = z.object({
  id,
  clip: animationIdSchema,
  start: time,
  duration: z.number().positive().max(3600),
  speed: z.number().positive().max(8).default(1),
  loop: z.boolean().default(true),
});
export type AnimationSegment = z.infer<typeof animationSegmentSchema>;

export const expressionSegmentSchema = z.object({
  id,
  expression: expressionIdSchema,
  start: time,
  duration: z.number().positive().max(3600),
});
export type ExpressionSegment = z.infer<typeof expressionSegmentSchema>;

export const characterObjectSchema = z.object({
  ...baseObject,
  type: z.literal("character"),
  characterId: id,
  flipX: z.boolean().default(false),
  customization: customizationSchema.default({}),
  /** Expression used when no expression segment is active. */
  expression: expressionIdSchema.default("neutral"),
  /** Clip used when no animation segment is active. */
  animation: animationIdSchema.default("idle"),
  animations: z.array(animationSegmentSchema).default([]),
  expressions: z.array(expressionSegmentSchema).default([]),
  voiceId: z.string().max(80).nullable().default(null),
  voiceSpeed: z.number().min(0.5).max(2).default(1),
});
export type CharacterObject = z.infer<typeof characterObjectSchema>;

export const HOLDER_HANDS = ["right", "left"] as const;
export type HolderHand = (typeof HOLDER_HANDS)[number];

export const propObjectSchema = z.object({
  ...baseObject,
  type: z.literal("prop"),
  /** Built-in prop id, or null when `src` points at an imported asset. */
  propId: id.nullable().default(null),
  /** Relative asset reference for imported SVG/PNG/JPEG. */
  src: z.string().max(400).nullable().default(null),
  flipX: z.boolean().default(false),
  /**
   * Character object holding this prop. While set, the prop follows that
   * character's hand: x / y are ignored, scale and rotation are relative to
   * the holder (see animation-engine heldPropTransform).
   */
  holderId: id.nullable().default(null),
  /** Which hand holds it: screen right / left of the unflipped character. */
  holderHand: z.enum(HOLDER_HANDS).default("right"),
});
export type PropObject = z.infer<typeof propObjectSchema>;

export const TEXT_STYLES = ["plain", "title", "subtitle", "speech", "thought"] as const;
export const TEXT_ANIMATIONS = ["none", "fade", "pop", "slide-up", "typewriter"] as const;
export const textObjectSchema = z.object({
  ...baseObject,
  type: z.literal("text"),
  text: z.string().max(2000),
  style: z.enum(TEXT_STYLES).default("plain"),
  fontSize: z.number().min(8).max(400).default(48),
  color: color.default("#ffffff"),
  background: color.nullable().default(null),
  align: z.enum(["left", "center", "right"]).default("center"),
  /** Wrap width as a fraction of the stage width. */
  maxWidth: z.number().min(0.05).max(1).default(0.7),
  animation: z.enum(TEXT_ANIMATIONS).default("none"),
  /** For speech / thought bubbles: the character object the tail points at. */
  targetId: id.nullable().default(null),
});
export type TextObject = z.infer<typeof textObjectSchema>;

export const sceneObjectSchema = z.discriminatedUnion("type", [
  characterObjectSchema,
  propObjectSchema,
  textObjectSchema,
]);
export type SceneObject = z.infer<typeof sceneObjectSchema>;

export const mouthCueSchema = z.object({
  start: z.number().min(0),
  end: z.number().min(0),
  value: z.enum(["A", "B", "C", "D", "E", "F", "G", "H", "X"]),
});

export const audioClipSchema = z.object({
  id,
  kind: z.enum(["voice", "music", "sfx"]),
  name: z.string().max(200),
  /** Relative asset reference, e.g. "audio/line-01.wav". */
  src: z.string().max(400),
  track: z.number().int().min(0).max(16).default(0),
  start: time,
  /** Played length on the timeline. */
  duration: z.number().positive().max(3600),
  /** Trim-in: seconds skipped at the start of the source file. */
  offset: z.number().min(0).default(0),
  sourceDuration: z.number().positive().nullable().default(null),
  volume: z.number().min(0).max(2).default(1),
  muted: z.boolean().default(false),
  fadeIn: z.number().min(0).default(0),
  fadeOut: z.number().min(0).default(0),
  /** Character object that speaks this clip (drives lip-sync). */
  characterObjectId: id.nullable().default(null),
  text: z.string().max(2000).nullable().default(null),
  mouthCues: z.array(mouthCueSchema).nullable().default(null),
});
export type AudioClip = z.infer<typeof audioClipSchema>;

export const cameraKeyframeSchema = z.object({
  t: time,
  /** Stage point (normalised) at the centre of the view. */
  x: z.number().min(-1).max(2).default(0.5),
  y: z.number().min(-1).max(2).default(0.5),
  zoom: z.number().min(0.2).max(8).default(1),
  ease: z.string().max(40).optional(),
});
export type CameraKeyframe = z.infer<typeof cameraKeyframeSchema>;

export const sceneSchema = z.object({
  id,
  name: z.string().max(120),
  description: z.string().max(2000).default(""),
  narration: z.string().max(4000).default(""),
  duration: z.number().min(0.5).max(600),
  backgroundId: id.nullable().default(null),
  backgroundSrc: z.string().max(400).nullable().default(null),
  backgroundColor: color.default("#1e1b2e"),
  transition: transitionSchema.default({ type: "none", duration: 0.5 }),
  camera: z.array(cameraKeyframeSchema).default([]),
  objects: z.array(sceneObjectSchema).default([]),
  audio: z.array(audioClipSchema).default([]),
});
export type Scene = z.infer<typeof sceneSchema>;

export const projectSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id,
  name: z.string().min(1).max(160),
  aspectRatio: aspectRatioSchema.default("9:16"),
  fps: z.union([z.literal(24), z.literal(30)]).default(30),
  scenes: z.array(sceneSchema).min(1).max(200),
  /** Project-level audio (background music) on the global timeline. */
  audio: z.array(audioClipSchema).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Project = z.infer<typeof projectSchema>;

export interface AssetCatalog {
  characterIds: readonly string[];
  backgroundIds: readonly string[];
  propIds: readonly string[];
}

export interface ValidationIssue {
  path: string;
  message: string;
}

/** Parse + structurally validate a project document. Never throws. */
export function parseProject(input: unknown): { ok: true; project: Project } | { ok: false; issues: ValidationIssue[] } {
  const res = projectSchema.safeParse(input);
  if (res.success) return { ok: true, project: res.data };
  return {
    ok: false,
    issues: res.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
  };
}

/** Cross-reference checks the structural schema cannot express. */
export function validateReferences(project: Project, catalog: AssetCatalog): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const seenScene = new Set<string>();
  project.scenes.forEach((scene, si) => {
    const p = `scenes.${si}`;
    if (seenScene.has(scene.id)) issues.push({ path: `${p}.id`, message: `duplicate scene id "${scene.id}"` });
    seenScene.add(scene.id);
    if (scene.backgroundId && !catalog.backgroundIds.includes(scene.backgroundId))
      issues.push({ path: `${p}.backgroundId`, message: `unknown background "${scene.backgroundId}"` });
    const ids = new Set<string>();
    scene.objects.forEach((o, oi) => {
      const op = `${p}.objects.${oi}`;
      if (ids.has(o.id)) issues.push({ path: `${op}.id`, message: `duplicate object id "${o.id}"` });
      ids.add(o.id);
      if (o.type === "character" && !catalog.characterIds.includes(o.characterId))
        issues.push({ path: `${op}.characterId`, message: `unknown character "${o.characterId}"` });
      if (o.type === "prop" && o.propId && !catalog.propIds.includes(o.propId))
        issues.push({ path: `${op}.propId`, message: `unknown prop "${o.propId}"` });
      if (o.type === "prop" && !o.propId && !o.src)
        issues.push({ path: op, message: "prop needs either propId or src" });
      if (o.end !== null && o.end <= o.start)
        issues.push({ path: `${op}.end`, message: "end must be after start" });
    });
    scene.objects.forEach((o, oi) => {
      if (o.type === "text" && o.targetId && !ids.has(o.targetId))
        issues.push({ path: `${p}.objects.${oi}.targetId`, message: `unknown target object "${o.targetId}"` });
      if (o.type === "prop" && o.holderId && !scene.objects.some((c) => c.id === o.holderId && c.type === "character"))
        issues.push({ path: `${p}.objects.${oi}.holderId`, message: `unknown holder character "${o.holderId}"` });
    });
    scene.audio.forEach((a, ai) => {
      if (a.characterObjectId && !ids.has(a.characterObjectId))
        issues.push({ path: `${p}.audio.${ai}.characterObjectId`, message: `unknown object "${a.characterObjectId}"` });
      if (a.src.includes("..") || /^([a-zA-Z]:|[\\/])/.test(a.src))
        issues.push({ path: `${p}.audio.${ai}.src`, message: "asset references must be relative" });
    });
  });
  return issues;
}

let counter = 0;
/** Short unique id; `rand` can be injected for deterministic tests. */
export function newId(prefix: string, rand: () => number = Math.random): string {
  counter = (counter + 1) % 1679616;
  const r = Math.floor(rand() * 2176782336)
    .toString(36)
    .padStart(6, "0");
  return `${prefix}-${Date.now().toString(36)}${counter.toString(36)}${r}`;
}

export function createScene(partial: Partial<Scene> = {}): Scene {
  return sceneSchema.parse({
    id: newId("scene"),
    name: "Scene",
    duration: 5,
    ...partial,
  });
}

export function createProject(name: string, aspectRatio: z.infer<typeof aspectRatioSchema> = "9:16"): Project {
  const now = new Date().toISOString();
  return projectSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    id: newId("proj"),
    name,
    aspectRatio,
    fps: 30,
    scenes: [createScene({ name: "Scene 1" })],
    audio: [],
    createdAt: now,
    updatedAt: now,
  });
}
