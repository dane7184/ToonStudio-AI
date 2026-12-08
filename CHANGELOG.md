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

## Voice and word timings (2026-12-08)
- `scripts/shorts/voice.py <short>` speaks the approved `SCRIPT.md` in one Piper take, aligns every script word with
  faster-whisper and writes `data/shorts/<short>/voice.wav` and `words.json`, plus a compact
  `[word, first frame, last frame, line]` copy beside the story. The lake take is 66.46 s at 3.72 words/s.
- Tune: `--voice` (Piper voice), `--wps` (target words per second; the speed is searched for), `--speed` (fixed).

## Camera rules and the data-driven shot plan (2026-12-08)
- `engine/camera.ts` turns a short list of camera keys into motion: a key either cuts or glides in 18-40 frames
  (smootherstep), holds creep forward 0.25 % per frame, punch windows push at 0.6 %, kicks shake for 7 frames.
  `videos/lake/story.ts` is the whole plan as data: 19 shots cut on words (`W("word", nth)`), crossfades, flash,
  cameras, focus, kicks, the story clock, plus the sound and music tables. Tests: `npx vitest run apps/shorts`.
- Tune: per key `dur`, `creep`, `roll`, `fov`; `PUSH` and `KICK` constants at the top of `camera.ts`; move a cut by
  changing the word it hangs on.

## World, part 2: the lake set (2026-12-08)
- `engine/paint.ts` paints canvas textures in code (brush dabs, seams, ripples); `videos/lake/build.ts` builds the
  lake, shore, whirlpool water mesh, canal and waterfall, rig, boats, salt mine and kitchen; `show.ts` poses them
  from the story clock. Fixed after the first stills: water faced down (grey lake), fisherman's boat read as a
  dock, rope and rail crossed the lens, waterfall and crab were out of frame, near trees blocked two wides.
- Tune: texture colours in `TEX` (`build.ts`); whirlpool depth and spin in `stateAt` (`story.ts`); cloud tint in
  `show.ts`; how near a tree may stand to a camera in the sight-line cull (`show.ts`, 34 m).
- Before/after stills: `out/compare/lake-set/` (frames 60, 250, 730, 990, 1775; 1600 after only).

## Sound (2026-12-08)
- `scripts/shorts/sound.py <short>` synthesizes every effect (15 kinds) from the `SFX` table in `story.ts`, adds a
  whoosh on each camera glide, writes an original score that follows the `MUSIC` mood map, ducks the music 3 dB
  under spoken words, and mixes to exactly the video's length at -15 LUFS, true peak under -1 dBFS.
  Output: `mix.wav`, three stems and `cues.md` in `data/shorts/<short>/`.
- Tune: `gain` per event in `SFX`; moods and chords in `MOODS` (`sound.py`); music bed level (`v_i - 10.0`),
  effects trim (`db(-6.0)`), duck depth (`db(-3.0)`); `--lufs` for the target.

## QA, final render and the one-command pipeline (2026-12-08)
- `scripts/shorts/qa.py` checks every frame (black, unplanned white, frozen 12 frames or more, pops), the specs,
  loudness and audio length, prints PASS or FAIL with a problem list, and writes 2-second contact sheets.
  `scripts/shorts/render.mjs` renders the silent picture (1440x2560 by default, H.264 CRF 16) and muxes the mix with
  `-map 0:v:0 -map 1:a:0`; Remotion's temp files go to `SHORTS_TMP` (default `D:/remotion-tmp`).
- `node scripts/shorts/make.mjs <short> [--topic "..."] [--preview] [--from stage] [--only stage] [--force]` runs
  script -> voice -> scene -> shots -> sound -> render -> qa. It stops until `SCRIPT.md` says `Status: **approved**`
  and skips stages whose files are up to date. The script and the scene files are written in a Claude Code session
  (the pipeline pauses and says what to ask for); everything else is automatic.
- Tune: script rules in `scripts/shorts/SCRIPT_RULES.md`; `--scale`, `--crf`, `--concurrency` on `render.mjs`;
  `SHORTS_LUFS` for the QA loudness target.
