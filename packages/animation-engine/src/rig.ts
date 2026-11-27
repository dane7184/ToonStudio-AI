/**
 * JSON character rig format. A new character is a new JSON file: the engine
 * only relies on the conventions below, never on a specific character.
 *
 * Coordinate system: the rig origin is the ground point between the feet,
 * x right, y down (so the head is at negative y). Each bone's (x, y) is the
 * position of its joint in the parent bone's local space. Parts are images
 * (SVG markup) attached to a bone; the pixel (pivotX, pivotY) of the image is
 * pinned to the bone's joint.
 */
import { compose, IDENTITY, multiply, REST, type Matrix, type Transform } from "./math";

/** Bone ids every rig must provide so animation clips are portable. */
export const STANDARD_BONES = [
  "root",
  "hips",
  "torso",
  "neck",
  "head",
  "armUpperL",
  "armLowerL",
  "handL",
  "armUpperR",
  "armLowerR",
  "handR",
  "legUpperL",
  "legLowerL",
  "footL",
  "legUpperR",
  "legLowerR",
  "footR",
  "browL",
  "browR",
] as const;
export type StandardBone = (typeof STANDARD_BONES)[number];

export interface RigBone {
  id: string;
  parent: string | null;
  x: number;
  y: number;
  rotation?: number;
}

export interface RigPart {
  id: string;
  bone: string;
  /** Draw order across the whole character (higher = in front). */
  z: number;
  width: number;
  height: number;
  pivotX: number;
  pivotY: number;
  /** SVG markup; may contain {{colour}} tokens, see palette.ts. */
  svg: string;
  /** Parts sharing a slot are alternatives; only the active variant is shown. */
  slot?: string;
  variant?: string;
}

export interface RigPalette {
  skin: string;
  hair: string;
  top: string;
  bottom: string;
  shoes: string;
  accent: string;
}

export interface CharacterRig {
  format: "toonstudio-rig";
  version: 1;
  id: string;
  name: string;
  description?: string;
  /** Bounding size of the rest pose in rig units. */
  width: number;
  height: number;
  palette: RigPalette;
  /** Default variant per slot, e.g. { hair: "short", eyes: "open", mouth: "smile" }. */
  slots: Record<string, string>;
  /** Selectable hairstyles (variants of the "hair" slot). */
  hairStyles: { id: string; name: string }[];
  /** What the "hair" slot is called for this character when it is not hair (e.g. "Ears"). */
  hairLabel?: string;
  /** Rig units by which parts rise above `height` in the rest pose (tall ears); only used to frame thumbnails. */
  headroom?: number;
  /** Suggested voice gender for TTS defaults. */
  voice?: "male" | "female" | "child";
  bones: RigBone[];
  parts: RigPart[];
}

export type Pose = Record<string, Transform>;

export function validateRig(rig: CharacterRig): string[] {
  const errors: string[] = [];
  if (rig.format !== "toonstudio-rig") errors.push("format must be 'toonstudio-rig'");
  const ids = new Set<string>();
  for (const b of rig.bones) {
    if (ids.has(b.id)) errors.push(`duplicate bone "${b.id}"`);
    if (b.parent !== null && !ids.has(b.parent)) errors.push(`bone "${b.id}" must come after its parent "${b.parent}"`);
    ids.add(b.id);
  }
  for (const s of STANDARD_BONES) if (!ids.has(s)) errors.push(`missing standard bone "${s}"`);
  const partIds = new Set<string>();
  for (const p of rig.parts) {
    if (partIds.has(p.id)) errors.push(`duplicate part "${p.id}"`);
    partIds.add(p.id);
    if (!ids.has(p.bone)) errors.push(`part "${p.id}" references unknown bone "${p.bone}"`);
    if (p.slot && !p.variant) errors.push(`part "${p.id}" has a slot but no variant`);
  }
  for (const [slot, variant] of Object.entries(rig.slots)) {
    if (variant !== "none" && !rig.parts.some((p) => p.slot === slot && p.variant === variant))
      errors.push(`default variant "${variant}" of slot "${slot}" has no part`);
  }
  return errors;
}

/**
 * Hierarchical transform: world(bone) = world(parent) * T(joint) * R(rest + pose) * S(pose).
 * Bones are stored parents-first, so one pass is enough.
 */
export function computeWorld(rig: CharacterRig, pose: Pose, rootMatrix: Matrix = IDENTITY): Record<string, Matrix> {
  const world: Record<string, Matrix> = {};
  for (const bone of rig.bones) {
    const p = pose[bone.id] ?? REST;
    const local = compose({
      x: bone.x + p.x,
      y: bone.y + p.y,
      rotation: (bone.rotation ?? 0) + p.rotation,
      scaleX: p.scaleX,
      scaleY: p.scaleY,
    });
    const parent = bone.parent === null ? rootMatrix : world[bone.parent];
    world[bone.id] = multiply(parent, local);
  }
  return world;
}

/** Parts visible for the given slot selection, sorted back to front. */
export function visibleParts(rig: CharacterRig, slots: Record<string, string>): RigPart[] {
  return rig.parts
    .filter((p) => !p.slot || slots[p.slot] === p.variant)
    .sort((a, b) => a.z - b.z);
}
