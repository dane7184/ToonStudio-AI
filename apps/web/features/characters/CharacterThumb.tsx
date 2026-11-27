"use client";

import { memo, useMemo } from "react";
import { renderCharacterSvg, type CharacterInput, type CharacterRig, type RigPalette } from "@toonstudio/animation-engine";

interface Props {
  rig: CharacterRig;
  height?: number;
  palette?: Partial<RigPalette>;
  input?: Partial<CharacterInput>;
  className?: string;
}

/** Static character preview drawn with the engine's SVG reference renderer. */
export const CharacterThumb = memo(function CharacterThumb({ rig, height = 120, palette, input, className }: Props) {
  // Callers pass fresh object literals; key on their contents so drags do not re-render every thumbnail.
  const inputKey = JSON.stringify(input ?? null);
  const paletteKey = JSON.stringify(palette ?? null);
  const src = useMemo(() => {
    const svg = renderCharacterSvg(rig, { height, palette, input, padding: input ? 32 : 10 });
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rig, height, paletteKey, inputKey]);
  // Decorative: every use sits next to a visible label, so a repeated name would only add noise for screen readers.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" height={height} draggable={false} className={className} style={{ height }} />;
});

const urlCache = new Map<string, string>();
/** Data URL for static SVG markup (cached: library art never changes at runtime). */
export function svgDataUrl(svg: string): string {
  let url = urlCache.get(svg);
  if (!url) {
    url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    urlCache.set(svg, url);
  }
  return url;
}
