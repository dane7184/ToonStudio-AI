# Changelog: shorts pipeline

## World + post chain, part 1: engine (2026-12-08)
- New workspace `apps/shorts`: a three.js stage for story shorts with sky dome, fog in the horizon colour, two-tone
  shading, day and golden-hour presets, and the post chain ink -> lens blur -> bloom -> neutral tone map -> grade
  with MSAA 4. `videos/lookdev` is a neutral test street. Stills: `node scripts/shorts/stills.mjs Lookdev out/x_ 10,70,150`.
- Tune: light and sky colours in `engine/lights.ts`; ink width and colour in `engine/ink.ts` (`DEF`); blur amount
  per beat through a show's `dofAt` (`cInf`, px at 1080 wide); grade curves in `engine/grade.ts`; shadow map size
  in `engine/rig.ts` (`SHADOW_MAP`). Switch passes off for A/B stills with `'{"post":{"ink":false}}'`.
- Before/after stills: `out/compare/world-post/` (frames 10 day, 70 golden, 150 close-up with depth of field).

## Billboard characters (2026-12-08)
- `engine/toon.ts` draws our people in code (bean head, stick limbs, plum #241726 outline, 14 expressions, 7 hair
  and hat types); `engine/cast.ts` places them as camera-facing cards with scene lighting, a sun shadow and a
  contact shadow, off the world ink layer. Blinks last 4 frames every 0.5-2.3 s (`lidAt`); `walk()` gives the
  5 % bob, 1-7 degree lean and cycle phase for a 0.8 m planted stride.
- Tune: proportions and line weights at the top of `toon.ts` (`HEAD_W`, `LIMB`, `blob` width); faces in `FACES`;
  card light response in `engine/cardshade.ts` (`GRAD_K`, `TINT_K`) and the `char*` fields of `engine/lights.ts`;
  contact shadow darkness in `blobTex` (`cast.ts`).
- Stills: `out/compare/characters/` (10 day, 70 golden, 150 close-up, 181 expression sheet, 184 walk cycle).
