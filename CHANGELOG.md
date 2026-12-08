# Changelog: shorts pipeline

## World + post chain, part 1: engine (2026-12-08)
- New workspace `apps/shorts`: a three.js stage for story shorts with sky dome, fog in the horizon colour, two-tone
  shading, day and golden-hour presets, and the post chain ink -> lens blur -> bloom -> neutral tone map -> grade
  with MSAA 4. `videos/lookdev` is a neutral test street. Stills: `node scripts/shorts/stills.mjs Lookdev out/x_ 10,70,150`.
- Tune: light and sky colours in `engine/lights.ts`; ink width and colour in `engine/ink.ts` (`DEF`); blur amount
  per beat through a show's `dofAt` (`cInf`, px at 1080 wide); grade curves in `engine/grade.ts`; shadow map size
  in `engine/rig.ts` (`SHADOW_MAP`). Switch passes off for A/B stills with `'{"post":{"ink":false}}'`.
- Before/after stills: `out/compare/world-post/` (frames 10 day, 70 golden, 150 close-up with depth of field).
