/**
 * Presets: ready-made motion (keyframes), camera moves, outfits, scene
 * templates and text styles. Everything here only writes ordinary document
 * data (keyframes, camera keyframes, colours, objects), so a preset can be
 * adjusted afterwards with the normal tools and needs nothing from the
 * renderer or the exporter.
 */
import { objectEnd, sampleProperty } from "@toonstudio/animation-engine";
import { getCharacter } from "@toonstudio/character-assets";
import { createScene, KEYFRAME_PROPS, type CameraKeyframe, type Customization, type Keyframe, type KeyframeProp, type Scene, type SceneObject, type TextObject } from "@toonstudio/scene-schema";
import { anim, makeCharacter, makeText } from "@/lib/factories";

const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

// ------------------------------------------------------------------ motion ----

type Rest = Record<KeyframeProp, number>;
interface Step {
  /** Seconds from the start of the move. */
  at: number;
  /** Values at this step, from the object's resting values. */
  set(rest: Rest): Partial<Rest>;
  ease?: string;
}

export interface MotionPreset {
  id: string;
  name: string;
  /** enter: plays when the object appears. exit: ends when it hides. emphasis: plays at the playhead. */
  kind: "enter" | "exit" | "emphasis";
  duration: number;
  steps: Step[];
}

const OFF_LEFT = -0.3;
const OFF_RIGHT = 1.3;

export const MOTION_PRESETS: MotionPreset[] = [
  { id: "fade-in", name: "Fade in", kind: "enter", duration: 0.5, steps: [{ at: 0, set: () => ({ opacity: 0 }) }, { at: 0.5, set: (r) => ({ opacity: r.opacity }), ease: "power1.inOut" }] },
  { id: "slide-in-left", name: "Slide in from the left", kind: "enter", duration: 0.6, steps: [{ at: 0, set: () => ({ x: OFF_LEFT }) }, { at: 0.6, set: (r) => ({ x: r.x }), ease: "power2.out" }] },
  { id: "slide-in-right", name: "Slide in from the right", kind: "enter", duration: 0.6, steps: [{ at: 0, set: () => ({ x: OFF_RIGHT }) }, { at: 0.6, set: (r) => ({ x: r.x }), ease: "power2.out" }] },
  { id: "rise-in", name: "Rise in", kind: "enter", duration: 0.6, steps: [{ at: 0, set: (r) => ({ y: r.y + 0.12, opacity: 0 }) }, { at: 0.6, set: (r) => ({ y: r.y, opacity: r.opacity }), ease: "power2.out" }] },
  { id: "drop-in", name: "Drop in", kind: "enter", duration: 0.8, steps: [{ at: 0, set: () => ({ y: -0.2 }) }, { at: 0.8, set: (r) => ({ y: r.y }), ease: "bounce.out" }] },
  { id: "pop-in", name: "Pop in", kind: "enter", duration: 0.45, steps: [{ at: 0, set: (r) => ({ scale: r.scale * 0.05 }) }, { at: 0.45, set: (r) => ({ scale: r.scale }), ease: "back.out(1.7)" }] },
  { id: "zoom-in", name: "Zoom in", kind: "enter", duration: 0.5, steps: [{ at: 0, set: (r) => ({ scale: r.scale * 1.6, opacity: 0 }) }, { at: 0.5, set: (r) => ({ scale: r.scale, opacity: r.opacity }), ease: "power2.out" }] },

  { id: "fade-out", name: "Fade out", kind: "exit", duration: 0.5, steps: [{ at: 0, set: (r) => ({ opacity: r.opacity }) }, { at: 0.5, set: () => ({ opacity: 0 }), ease: "power1.inOut" }] },
  { id: "slide-out-left", name: "Slide out to the left", kind: "exit", duration: 0.6, steps: [{ at: 0, set: (r) => ({ x: r.x }) }, { at: 0.6, set: () => ({ x: OFF_LEFT }), ease: "power2.in" }] },
  { id: "slide-out-right", name: "Slide out to the right", kind: "exit", duration: 0.6, steps: [{ at: 0, set: (r) => ({ x: r.x }) }, { at: 0.6, set: () => ({ x: OFF_RIGHT }), ease: "power2.in" }] },
  { id: "sink-out", name: "Sink out", kind: "exit", duration: 0.5, steps: [{ at: 0, set: (r) => ({ y: r.y, opacity: r.opacity }) }, { at: 0.5, set: (r) => ({ y: r.y + 0.12, opacity: 0 }), ease: "power2.in" }] },
  { id: "pop-out", name: "Pop out", kind: "exit", duration: 0.35, steps: [{ at: 0, set: (r) => ({ scale: r.scale }) }, { at: 0.35, set: (r) => ({ scale: r.scale * 0.05 }), ease: "power2.in" }] },

  { id: "pulse", name: "Pulse", kind: "emphasis", duration: 0.5, steps: [{ at: 0, set: (r) => ({ scale: r.scale }) }, { at: 0.2, set: (r) => ({ scale: r.scale * 1.15 }), ease: "power2.out" }, { at: 0.5, set: (r) => ({ scale: r.scale }), ease: "power2.inOut" }] },
  {
    id: "shake",
    name: "Shake",
    kind: "emphasis",
    duration: 0.5,
    steps: [0, 1, 2, 3, 4, 5].map((i) => ({ at: i * 0.1, set: (r: Rest) => ({ x: r.x + (i === 0 || i === 5 ? 0 : i % 2 ? 0.014 : -0.014) }), ease: "sine.inOut" })),
  },
  { id: "hop", name: "Hop", kind: "emphasis", duration: 0.7, steps: [{ at: 0, set: (r) => ({ y: r.y }) }, { at: 0.25, set: (r) => ({ y: r.y - 0.06 }), ease: "power2.out" }, { at: 0.7, set: (r) => ({ y: r.y }), ease: "bounce.out" }] },
  {
    id: "wiggle",
    name: "Wiggle",
    kind: "emphasis",
    duration: 0.6,
    steps: [0, 1, 2, 3, 4].map((i) => ({ at: i * 0.15, set: (r: Rest) => ({ rotation: r.rotation + (i === 0 || i === 4 ? 0 : i % 2 ? 7 : -7) }), ease: "sine.inOut" })),
  },
  { id: "float", name: "Float", kind: "emphasis", duration: 1.6, steps: [{ at: 0, set: (r) => ({ y: r.y }) }, { at: 0.8, set: (r) => ({ y: r.y - 0.02 }), ease: "sine.inOut" }, { at: 1.6, set: (r) => ({ y: r.y }), ease: "sine.inOut" }] },
];

export const motionPreset = (id: string) => MOTION_PRESETS.find((p) => p.id === id);

function upsertKeyframe(obj: SceneObject, t: number, values: Partial<Rest>, ease?: string): void {
  let key = obj.keyframes.find((k) => Math.abs(k.t - t) < 0.02);
  if (!key) {
    key = { t } as Keyframe;
    obj.keyframes.push(key);
  }
  for (const prop of KEYFRAME_PROPS) {
    const value = values[prop];
    if (value === undefined) continue;
    key[prop] = prop === "opacity" ? clamp(r4(value), 0, 1) : prop === "scale" ? Math.max(0.01, r4(value)) : r4(value);
  }
  if (ease) key.ease = ease;
  obj.keyframes.sort((a, b) => a.t - b.t);
}

/**
 * Add a motion preset to an object as keyframes (mutates `obj`; call inside a
 * store mutation). Returns the time the move starts at, or null when it does
 * not fit. Only the properties the preset moves get keyframes.
 */
export function applyMotionPreset(obj: SceneObject, presetId: string, sceneDuration: number, playhead: number): number | null {
  const preset = motionPreset(presetId);
  if (!preset) return null;
  const end = objectEnd(obj, sceneDuration);
  const visible = end - obj.start;
  if (visible < 0.2) return null;
  // A move never runs past the object's time on stage: it is compressed instead.
  const k = Math.min(1, visible / preset.duration);
  const start = r2(preset.kind === "enter" ? obj.start : preset.kind === "exit" ? end - preset.duration * k : clamp(playhead, obj.start, end - preset.duration * k));
  // Resting values: what the object would show once the move is over (or before an exit starts).
  const at = preset.kind === "exit" ? start : start + preset.duration * k;
  const resting = Object.fromEntries(KEYFRAME_PROPS.map((prop) => [prop, sampleProperty(obj, prop, at)])) as Rest;
  for (const step of preset.steps) upsertKeyframe(obj, r2(start + step.at * k), step.set(resting), step.at === 0 ? undefined : step.ease);
  return start;
}

// ------------------------------------------------------------------ camera ----

export interface CameraPreset {
  id: string;
  name: string;
  /** Uses the focus point (the selected or first character). */
  focus?: boolean;
  build(duration: number, focus: { x: number; y: number }): CameraKeyframe[];
}

/** Camera centre that keeps the view inside the stage at `zoom`. */
const inside = (v: number, zoom: number) => {
  // Round towards the centre, so rounding can never push the view over the edge.
  const lo = Math.ceil((0.5 / zoom) * 10000) / 10000;
  return clamp(r4(v), lo, r4(1 - lo));
};
const move = (duration: number, from: Omit<CameraKeyframe, "t">, to: Omit<CameraKeyframe, "t">, ease = "sine.inOut"): CameraKeyframe[] => [
  { t: 0, ...from },
  { t: r2(duration), ...to, ease },
];

export const CAMERA_PRESETS: CameraPreset[] = [
  { id: "static", name: "Static", build: () => [] },
  { id: "zoom-in", name: "Slow zoom in", build: (d) => move(d, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.52, zoom: 1.15 }) },
  { id: "zoom-out", name: "Slow zoom out", build: (d) => move(d, { x: 0.5, y: 0.52, zoom: 1.15 }, { x: 0.5, y: 0.5, zoom: 1 }) },
  { id: "pan-right", name: "Pan left to right", build: (d) => move(d, { x: inside(0, 1.2), y: 0.5, zoom: 1.2 }, { x: inside(1, 1.2), y: 0.5, zoom: 1.2 }) },
  { id: "pan-left", name: "Pan right to left", build: (d) => move(d, { x: inside(1, 1.2), y: 0.5, zoom: 1.2 }, { x: inside(0, 1.2), y: 0.5, zoom: 1.2 }) },
  { id: "push-in", name: "Push in on the character", focus: true, build: (d, f) => move(d, { x: 0.5, y: 0.5, zoom: 1 }, { x: inside(f.x, 1.6), y: inside(f.y, 1.6), zoom: 1.6 }, "power2.inOut") },
  {
    id: "close-up",
    name: "Close-up on the character",
    focus: true,
    build: (_d, f) => [{ t: 0, x: inside(f.x, 1.8), y: inside(f.y, 1.8), zoom: 1.8 }],
  },
  {
    id: "reveal",
    name: "Pull back to reveal",
    focus: true,
    build: (d, f) => move(d, { x: inside(f.x, 1.7), y: inside(f.y, 1.7), zoom: 1.7 }, { x: 0.5, y: 0.5, zoom: 1 }, "power2.inOut"),
  },
];

/** Where a camera preset should look: the upper body of the selected character, else the first character, else the centre. */
export function cameraFocus(scene: Scene, selectedId: string | null): { x: number; y: number } {
  const target = scene.objects.find((o) => o.id === selectedId && o.type === "character") ?? scene.objects.find((o) => o.type === "character");
  return target ? { x: target.x, y: target.y - 0.26 * target.scale } : { x: 0.5, y: 0.5 };
}

export function applyCameraPreset(scene: Scene, presetId: string, selectedId: string | null): boolean {
  const preset = CAMERA_PRESETS.find((p) => p.id === presetId);
  if (!preset) return false;
  scene.camera = preset.build(scene.duration, cameraFocus(scene, selectedId));
  return true;
}

// ----------------------------------------------------------------- outfits ----

export interface OutfitPreset {
  id: string;
  name: string;
  colors: Required<Pick<Customization, "top" | "bottom" | "shoes" | "accent">>;
}

export const OUTFIT_PRESETS: OutfitPreset[] = [
  { id: "school", name: "School uniform", colors: { top: "#f4f6fb", bottom: "#2f3e63", shoes: "#2a2330", accent: "#c9483b" } },
  { id: "casual", name: "Casual", colors: { top: "#3d8bfd", bottom: "#3a4a6b", shoes: "#f2f0ea", accent: "#f5b93a" } },
  { id: "formal", name: "Formal", colors: { top: "#2b2f3d", bottom: "#23262f", shoes: "#16161a", accent: "#8d8d99" } },
  { id: "sporty", name: "Sporty", colors: { top: "#e5484d", bottom: "#23262f", shoes: "#f2f0ea", accent: "#f2f0ea" } },
  { id: "pastel", name: "Pastel", colors: { top: "#f7c6d9", bottom: "#bfe3ff", shoes: "#f2f0ea", accent: "#cdebc5" } },
  { id: "autumn", name: "Autumn", colors: { top: "#b5763a", bottom: "#4a3226", shoes: "#2a2330", accent: "#f2793a" } },
  { id: "garden", name: "Garden", colors: { top: "#4caf50", bottom: "#7a4a2a", shoes: "#4a3226", accent: "#f5b93a" } },
  { id: "night", name: "Night out", colors: { top: "#5a4fc4", bottom: "#16161a", shoes: "#16161a", accent: "#ffd166" } },
];

/** Which outfit preset (if any) a character is wearing. */
export function currentOutfit(c: Customization): string | null {
  return OUTFIT_PRESETS.find((p) => (Object.keys(p.colors) as (keyof OutfitPreset["colors"])[]).every((k) => c[k]?.toLowerCase() === p.colors[k]))?.id ?? null;
}

// ---------------------------------------------------------- scene templates ----

export interface TemplateContext {
  portrait: boolean;
  /** Character ids to use, most important first (the cast of the scene the template is added after). */
  cast: string[];
  backgroundId: string | null;
  backgroundColor: string;
}

export interface SceneTemplate {
  id: string;
  name: string;
  description: string;
  build(ctx: TemplateContext): Scene;
}

const FALLBACK_CAST = ["young-woman", "young-man"];
function castOf(ctx: TemplateContext, count: number): string[] {
  const ids = [...new Set([...ctx.cast, ...FALLBACK_CAST])].filter((id) => getCharacter(id));
  return ids.slice(0, count);
}
const bubble = (ctx: TemplateContext) => ({ y: ctx.portrait ? 0.4 : 0.36, maxWidth: ctx.portrait ? 0.6 : 0.36 });
const bubbleX = (x: number, width: number) => clamp(x, width / 2 + 0.04, 1 - width / 2 - 0.04);
const base = (ctx: TemplateContext) => ({ backgroundId: ctx.backgroundId, backgroundColor: ctx.backgroundColor, transition: { type: "fade" as const, duration: 0.5 } });

export const SCENE_TEMPLATES: SceneTemplate[] = [
  { id: "blank", name: "Blank scene", description: "Same background, nothing on stage.", build: (ctx) => createScene({ name: "Scene", duration: 5, ...base(ctx) }) },
  {
    id: "title-card",
    name: "Title card",
    description: "A title and a line under it on a plain backdrop.",
    build: (ctx) =>
      createScene({
        name: "Title",
        duration: 3,
        ...base(ctx),
        backgroundId: null,
        backgroundColor: "#1e1b2e",
        objects: [
          makeText("title", { text: "Your title", y: 0.42, fontSize: ctx.portrait ? 96 : 84 }),
          makeText("plain", { text: "A short line about the story", y: 0.56, fontSize: 44, animation: "fade", start: 0.5, color: "#ffd166" }),
        ],
      }),
  },
  {
    id: "dialogue",
    name: "Dialogue",
    description: "Two characters facing each other, taking turns to speak.",
    build: (ctx) => {
      const [a, b] = castOf(ctx, 2);
      const left = makeCharacter(a, { x: 0.3, y: 0.9, scale: 1.05, z: 1, animations: [anim("talking", 0.5, 2.3)] });
      const right = makeCharacter(b, { x: 0.7, y: 0.9, scale: 1.05, z: 2, flipX: true, animations: [anim("talking", 3.2, 2.3)] });
      const bb = bubble(ctx);
      return createScene({
        name: "Dialogue",
        duration: 6,
        ...base(ctx),
        objects: [
          left,
          right,
          makeText("speech", { text: "What do you think?", ...bb, x: bubbleX(left.x, bb.maxWidth), targetId: left.id, start: 0.5, end: 2.9, z: 10 }),
          makeText("speech", { text: "I think it is a great idea!", ...bb, x: bubbleX(right.x, bb.maxWidth), targetId: right.id, start: 3.2, end: 5.6, z: 11 }),
        ],
      });
    },
  },
  {
    id: "monologue",
    name: "Monologue",
    description: "One character speaks to the viewer while the camera moves in.",
    build: (ctx) => {
      const [a] = castOf(ctx, 1);
      const speaker = makeCharacter(a, { x: 0.5, y: 0.9, scale: 1.15, z: 1, animations: [anim("waving", 0.2, 1.4), anim("talking", 1.6, 3)] });
      const bb = bubble(ctx);
      return createScene({
        name: "Monologue",
        duration: 5,
        ...base(ctx),
        camera: [
          { t: 0, x: 0.5, y: 0.5, zoom: 1 },
          { t: 5, x: 0.5, y: 0.54, zoom: 1.15, ease: "sine.inOut" },
        ],
        objects: [speaker, makeText("speech", { text: "Let me tell you something.", ...bb, x: 0.5, targetId: speaker.id, start: 1.6, end: 4.6, z: 10 })],
      });
    },
  },
  {
    id: "narration",
    name: "Narration",
    description: "The background with a caption that types itself.",
    build: (ctx) => createScene({ name: "Narration", duration: 4, ...base(ctx), objects: [makeText("subtitle", { text: "Meanwhile, somewhere else...", animation: "typewriter", start: 0.4 })] }),
  },
  {
    id: "end-card",
    name: "End card",
    description: "\"The End\" with a closing line.",
    build: (ctx) =>
      createScene({
        name: "The end",
        duration: 3.5,
        ...base(ctx),
        backgroundId: null,
        backgroundColor: "#1e1b2e",
        objects: [makeText("title", { text: "The End", y: 0.44, fontSize: ctx.portrait ? 110 : 96 }), makeText("plain", { text: "Thanks for watching", y: 0.58, fontSize: 44, animation: "fade", start: 0.8 })],
      }),
  },
];

/** Character ids on stage in a scene, in drawing order of appearance. */
export function sceneCast(scene: Scene | undefined): string[] {
  return scene ? [...new Set(scene.objects.flatMap((o) => (o.type === "character" ? [o.characterId] : [])))] : [];
}

// ------------------------------------------------------------- text presets ----

export interface TextPreset {
  id: string;
  label: string;
  style: TextObject["style"];
  patch: Partial<TextObject>;
}

/** Ready-made text looks, built from the five text styles. */
export const EXTRA_TEXT_PRESETS: TextPreset[] = [
  { id: "caption", label: "Typed caption", style: "subtitle", patch: { text: "A caption that types itself", animation: "typewriter", y: 0.9 } },
  { id: "chapter", label: "Chapter heading", style: "plain", patch: { text: "Chapter one", fontSize: 64, y: 0.1, color: "#ffd166", animation: "slide-up", name: "Chapter heading" } },
  { id: "name-tag", label: "Name tag", style: "plain", patch: { text: "Name", fontSize: 40, x: 0.3, y: 0.8, maxWidth: 0.5, background: "#7c5cff", animation: "slide-up", name: "Name tag" } },
  { id: "shout", label: "Shout", style: "speech", patch: { text: "WOW!", fontSize: 72, maxWidth: 0.5, animation: "pop", name: "Shout" } },
  { id: "note", label: "Sticky note", style: "plain", patch: { text: "Remember this", fontSize: 42, y: 0.25, maxWidth: 0.5, color: "#2b2440", background: "#ffd166", animation: "pop", name: "Note" } },
  { id: "big-number", label: "Big number", style: "title", patch: { text: "3", fontSize: 220, y: 0.45, animation: "pop", name: "Big number" } },
];
