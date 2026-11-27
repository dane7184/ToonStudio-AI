import { getCharacter, getProp } from "@toonstudio/character-assets";
import {
  characterObjectSchema,
  newId,
  propObjectSchema,
  textObjectSchema,
  type AnimationId,
  type CharacterObject,
  type ExpressionId,
  type PropObject,
  type TextObject,
} from "@toonstudio/scene-schema";

export function makeCharacter(characterId: string, patch: Partial<CharacterObject> = {}): CharacterObject {
  const rig = getCharacter(characterId);
  return characterObjectSchema.parse({
    id: newId("obj"),
    type: "character",
    name: rig?.name ?? characterId,
    characterId,
    x: 0.5,
    y: 0.88,
    ...patch,
  });
}

export function makeProp(propId: string, patch: Partial<PropObject> = {}): PropObject {
  const prop = getProp(propId);
  return propObjectSchema.parse({
    id: newId("obj"),
    type: "prop",
    name: prop?.name ?? propId,
    propId,
    x: 0.5,
    y: 0.88,
    ...patch,
  });
}

export function makeImageProp(src: string, name: string): PropObject {
  return propObjectSchema.parse({ id: newId("obj"), type: "prop", name, propId: null, src, x: 0.5, y: 0.7 });
}

export const TEXT_PRESETS: Record<TextObject["style"], { label: string; patch: Partial<TextObject> }> = {
  title: { label: "Title", patch: { text: "Your title", fontSize: 92, color: "#ffffff", y: 0.14, animation: "pop", maxWidth: 0.86 } },
  subtitle: { label: "Subtitle", patch: { text: "Subtitle text goes here", fontSize: 46, color: "#ffffff", y: 0.93, maxWidth: 0.86, animation: "fade" } },
  plain: { label: "Text", patch: { text: "Text", fontSize: 54, color: "#ffffff", y: 0.3 } },
  speech: { label: "Speech bubble", patch: { text: "Hello!", fontSize: 44, y: 0.3, maxWidth: 0.6, animation: "pop" } },
  thought: { label: "Thought bubble", patch: { text: "Hmm...", fontSize: 44, y: 0.3, maxWidth: 0.6, animation: "fade" } },
};

export function makeText(style: TextObject["style"], patch: Partial<TextObject> = {}): TextObject {
  const preset = TEXT_PRESETS[style];
  return textObjectSchema.parse({
    id: newId("obj"),
    type: "text",
    name: preset.label,
    style,
    x: 0.5,
    y: 0.3,
    ...preset.patch,
    ...patch,
  });
}

export const anim = (clip: AnimationId, start: number, duration: number, speed = 1) => ({ id: newId("anim"), clip, start, duration, speed, loop: true });
export const expr = (expression: ExpressionId, start: number, duration: number) => ({ id: newId("expr"), expression, start, duration });
