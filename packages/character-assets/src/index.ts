/** Built-in asset library: character rigs, backgrounds and props. */
import type { CharacterRig } from "@toonstudio/animation-engine";
import type { BackgroundManifestEntry, PropManifestEntry } from "@toonstudio/shared-types";
import { BACKGROUND_ASSETS } from "./generated/backgrounds";
import { CHARACTER_RIGS } from "./generated/characters";
import { PROP_ASSETS } from "./generated/props";

export type BackgroundAsset = BackgroundManifestEntry & { svg: string };
export type PropAsset = PropManifestEntry & { svg: string };

export const CHARACTERS: readonly CharacterRig[] = CHARACTER_RIGS;
export const BACKGROUNDS: readonly BackgroundAsset[] = BACKGROUND_ASSETS;
export const PROPS: readonly PropAsset[] = PROP_ASSETS;

const characterById = new Map(CHARACTERS.map((c) => [c.id, c]));
const backgroundById = new Map(BACKGROUNDS.map((b) => [b.id, b]));
const propById = new Map(PROPS.map((p) => [p.id, p]));

export const getCharacter = (id: string): CharacterRig | undefined => characterById.get(id);
export const getBackground = (id: string): BackgroundAsset | undefined => backgroundById.get(id);
export const getProp = (id: string): PropAsset | undefined => propById.get(id);

/** Ids the AI generator and the reference validator are allowed to use. */
export const ASSET_CATALOG = {
  characterIds: CHARACTERS.map((c) => c.id),
  backgroundIds: BACKGROUNDS.map((b) => b.id),
  propIds: PROPS.map((p) => p.id),
};
