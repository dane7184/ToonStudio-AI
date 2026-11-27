import type { RigPalette } from "./rig";

function parseHex(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function toHex(r: number, g: number, b: number): string {
  const c = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** amount > 0 lightens towards white, < 0 darkens towards black. */
export function shade(hex: string, amount: number): string {
  const [r, g, b] = parseHex(hex);
  const target = amount > 0 ? 255 : 0;
  const k = Math.abs(amount);
  return toHex(r + (target - r) * k, g + (target - g) * k, b + (target - b) * k);
}

export const OUTLINE = "#2b2440";

/**
 * Replace {{token}} placeholders in rig SVG markup.
 * Tokens: skin, hair, top, bottom, shoes, accent, each with optional
 * "-dark" / "-light" suffix, plus {{outline}}.
 */
export function resolveSvg(svg: string, palette: RigPalette): string {
  return svg.replace(/\{\{([a-z]+)(-dark|-light)?\}\}/g, (match, name: string, mod?: string) => {
    if (name === "outline") return OUTLINE;
    const base = (palette as unknown as Record<string, string>)[name];
    if (!base) return match;
    if (mod === "-dark") return shade(base, -0.16);
    if (mod === "-light") return shade(base, 0.22);
    return base;
  });
}

export function mergePalette(base: RigPalette, overrides: Partial<Record<keyof RigPalette, string | undefined>>): RigPalette {
  const out = { ...base };
  for (const k of Object.keys(base) as (keyof RigPalette)[]) {
    const v = overrides[k];
    if (v) out[k] = v;
  }
  return out;
}

export const SKIN_TONES = ["#ffdbc4", "#f6c7a1", "#e8b088", "#d19a6b", "#b07a4f", "#8a5a3a", "#5e3b26"];
export const HAIR_COLORS = ["#2a2330", "#4a3226", "#7a4a2a", "#b5763a", "#e0b25a", "#c9483b", "#8d8d99", "#f2f0ea", "#5a4fc4"];
export const CLOTHING_COLORS = [
  "#7c5cff",
  "#3d8bfd",
  "#22b8a6",
  "#4caf50",
  "#f5b93a",
  "#f2793a",
  "#e5484d",
  "#e667a8",
  "#ffffff",
  "#c9ced6",
  "#59607a",
  "#2e3350",
];
