/**
 * Static SVG renderer for a character frame. Uses exactly the same world
 * matrices as the PixiJS renderer, so it doubles as a reference renderer
 * (library thumbnails, tests, visual checks).
 */
import { evaluateCharacter, type CharacterFrame, type CharacterInput } from "./character";
import { IDENTITY, type Matrix } from "./math";
import { mergePalette, resolveSvg } from "./palette";
import { visibleParts, type CharacterRig, type RigPalette } from "./rig";

const f = (n: number) => (Math.round(n * 1000) / 1000).toString();

export function characterFrameSvg(rig: CharacterRig, frame: CharacterFrame, palette: RigPalette): string {
  let out = "";
  for (const part of visibleParts(rig, frame.slots)) {
    const m: Matrix = frame.world[part.bone] ?? IDENTITY;
    const inner = resolveSvg(part.svg, palette).replace(
      "<svg ",
      `<svg x="${f(-part.pivotX)}" y="${f(-part.pivotY)}" overflow="visible" `,
    );
    out += `<g transform="matrix(${m.map(f).join(" ")})">${inner}</g>`;
  }
  return out;
}

export interface CharacterSvgOptions {
  input?: Partial<CharacterInput>;
  palette?: Partial<RigPalette>;
  /** Extra space around the rest-pose bounds, in rig units. */
  padding?: number;
  /** Output pixel height (width follows the aspect). */
  height?: number;
}

/** Standalone SVG document of a character (rest pose unless `input` says otherwise). */
export function renderCharacterSvg(rig: CharacterRig, options: CharacterSvgOptions = {}): string {
  const input: CharacterInput = {
    time: 0,
    baseClip: "standing",
    segments: [],
    baseExpression: "neutral",
    expressionSegments: [],
    viseme: null,
    seed: 1,
    blink: false,
    breathing: false,
    headSway: false,
    ...options.input,
  };
  const frame = evaluateCharacter(rig, input);
  const pad = options.padding ?? 12;
  const top = rig.height + (rig.headroom ?? 0);
  const w = rig.width + pad * 2;
  const h = top + pad * 2;
  const outH = options.height ?? h;
  const outW = (outH * w) / h;
  const palette = mergePalette(rig.palette, options.palette ?? {});
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f(outW)}" height="${f(outH)}" ` +
    `viewBox="${f(-w / 2)} ${f(-top - pad)} ${f(w)} ${f(h)}">` +
    characterFrameSvg(rig, frame, palette) +
    `</svg>`
  );
}
