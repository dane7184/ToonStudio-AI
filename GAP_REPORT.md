# Gap report: ToonStudio AI vs. claude-animated-shorts

Audit date: 2026-12-08. Reference: `github.com/mromidev/claude-animated-shorts` (MIT), cloned to `./_reference` (git-ignored).
No code was changed for this audit except the `.gitignore` entry.

## The main finding

This repository is not yet a three.js shorts pipeline. It is a **2D editor** (Next.js + PixiJS) with a FastAPI
backend and a Remotion export worker. There is no `three` dependency anywhere, no 3D world, no post-processing and
no script-to-MP4 command. The reference is the opposite shape: no editor, one three.js scene per short, driven by
a hand-timed `story.ts`, with Python sound and QA scripts around it.

So most items below are "missing" because the layer they live in does not exist, not because an existing feature
is weak. What can be reused as it is: Remotion 4.0.547 and its bundle cache, the FFmpeg mux, Piper text-to-speech,
the Ollama client with validation and retries, the job queue, and the monorepo layout.

Counts: **0 done, 7 partial, 5 missing.**

## Gap table

| # | Feature | Status | Where in my code | What's needed |
|---|---|---|---|---|
| 1 | Script generator (hook, setting, 3-4 beats, snap, Luckily/Unluckily, analogy, consequence, callback; ~3.7 words/s; sourced facts) | partial | `apps/api/app/services/story_service.py` (Ollama plan + strict validation + retries), `story_fallback.py` (goal/struggle/success templates), `apps/web/lib/story/plan.ts` | A generator exists but writes a different thing: 2-8 dialogue scenes with a moral, no narrator-led beat formula, no facts, no sources, no word-rate target. Needs a new prompt and schema for the 8-beat formula, a word-count check (55-70 s x 3.7 = 205-260 words), a `facts` list with source per fact, and a `SCRIPT.md` output. The default model (`qwen3:0.6b`) is too small for this and Ollama is not installed on this machine, so the script step needs a larger model or me writing it in-session. |
| 2 | Voice + word-level timestamps (`words.json`); reactions land 0-3 f before the word | partial | `apps/api/app/providers/tts.py` (Piper), `providers/lipsync.py` (Rhubarb mouth cues), `services/audio_service.py` | Voice works. There are no word timings: Rhubarb gives mouth shapes, not words, and each line is a separate clip. Needs one continuous `voice.wav`, a word aligner (faster-whisper word timestamps, CPU is fine) writing `words.json`, and a `w("word")` lookup that the shot plan uses. Piper at speed 1 speaks about 2.6-3 words/s, so speed must be raised to about 1.25-1.35 to reach 3.7. |
| 3 | Data-driven shot plan (shots, day/golden per shot, crossfades, hook flash, camera keys, kicks, DOF per beat, foreground props) | partial | `packages/scene-schema/src/index.ts` (scenes, `camera` keys x/y/zoom/ease, `transition` fade/slide), `apps/web/lib/story/build.ts`, `scripts/stories/rabbit-and-bananas.ts` | The project document is data-driven, but 2D only: camera is pan + zoom, no fov/roll/3D position. No light per shot, no flash, no kicks, no DOF table, no foreground list, and timing is in seconds per scene, not frames tied to words. Needs a `story.ts` in the reference's shape: `SHOTS`, `XFADE`, `FLASH_AT`, `CAMS`, `KICKS`, `DOF`, `FOREGROUND`. |
| 4 | Camera rules (cuts only on big jumps, smootherstep glides 18-40 f, creeping holds 0.15-0.35 %/f, 0.6 %/f on punch words, 4-5 degree rolls, 7 f flip-shakes, no float) | missing | `apps/web/lib/presets.ts` (`CAMERA_PRESETS`, sine ease), `lib/story/build.ts:128` (linear zoom 1 -> 1.08 over a scene) | The only match is by accident: the auto zoom is a creep, but at about 0.03-0.05 %/f, a third of the minimum. No smootherstep, no roll, no camera shake (the "shake" preset moves an object, eased, over 0.5 s), every scene change is a fade or slide. Needs a camera evaluator: keys -> smootherstep glide or cut, hold creep, punch creep, roll, sign-flipping kick with 7 f decay. |
| 5 | World (sky shader, fog = horizon colour, two-tone shading, painted Canvas2D textures, day + golden presets, sight-line culling) | missing | `packages/character-assets/backgrounds/*.svg` (13 flat SVG backdrops), `apps/web/lib/stage/stage-renderer.ts` | Nothing 3D exists. Needs three.js, `@remotion/three`, `@react-three/fiber`, and our own `world.ts` / `lights.ts` / `shade.ts` / `paint.ts` / `build.ts`. The reference's sky, fog, two-tone and light-preset code can be adapted; its town layout and bridge are story-specific and must not be copied, so our set is built new. |
| 6 | Characters (camera-facing billboard cards drawn in code, bean heads ~3.5 HH, stick limbs, plum outline #241726, expression library, blinks 0.5-2.3 s / 4 f, walk bob 3-7 %, lean 1-7 degrees, planted feet, contact shadows, lit by scene light) | partial | `packages/character-assets/scripts/character-builder.ts` (rigs generated in code as SVG), `packages/animation-engine/src/character.ts` (blink, breathing, foot planting), `expressions.ts` (9 expressions), `clips.ts` (19 clips) | Already there: code-drawn characters, 9 expressions, a 4 f blink (0.13 s), foot planting, 9 mouth shapes. Not matching: jointed 42-47 layer rigs with full limbs rather than bean + sticks; outline is #2b2440 at fixed 2.5-3 px, not plum with variable width; blinks come every 4-5.8 s, not 0.5-2.3 s; walk is in place with about 1 % bob and no lean; no contact shadow; no scene lighting; not billboards in a 3D scene. Needs a Canvas2D `toon.ts` drawing API and a `cast.ts` that puts the cards in the world on a no-ink layer, with a lit card material. |
| 7 | Post chain: ink (#030303, own pass, before blur, characters excluded) -> lens blur -> bloom (thr 1.0) -> neutral tone map -> grade; MSAA 4; pixel params scaled by height / 1920 | missing | none (`stage-renderer.ts:446` only sets Pixi `antialias: true`) | No post-processing of any kind. Needs `postprocessing` + `@react-three/postprocessing` and the composer in that exact order. The reference's `ink.ts`, `lensblur.ts`, `grade.ts` are generic and can be adapted with credit. Risk: the GPU here is a GTX 1650 Ti with 4 GB; MSAA 4 at 1440x2560 with a depth/normal ink pass is close to its limit, to be measured early. |
| 8 | Sound (synth SFX from an event table, original music ducked under voice, exact-length mix, music +3 dB, SFX -6 dB, loudness normalized) | partial | `apps/renderer/src/audio.ts` (FFmpeg `amix`, exact length via `apad,atrim`, limiter), `scene-schema` audio kinds `voice / music / sfx` | The mix is cut to the exact video length and has per-clip volume and fades. There is no SFX synthesis, no music generation, no ducking, no loudness target (no `loudnorm` / EBU R128 anywhere). Needs Python `sfx` / `music` / `mix` scripts driven by an event table exported from `story.ts`; needs `numpy` + `scipy` added to the venv. |
| 9 | Look-match loop (measured reference reports, side-by-side sheets, verifier scoring 7 areas out of 10 with fixes by frame) | missing | none (`scripts/dev/character-sheet.ts` draws a character sheet only) | The reference ships the seven measured reports and 38 frames, so step 1 is done for us. Needs a stills script, `sbs_sheet.py` (20 lines, adapt), and a verifier step. Note: the reference frames carry burned-in captions and come from a third-party channel; they are for comparison only and must never be redistributed with our output. |
| 10 | QA script (every frame: black, white, frozen >= 12 f, pops; loudness; contact sheet) | missing | `scripts/dev/e2e-export.ts` checks codec, size and frame count with ffprobe and a few sample frames | No per-frame checks and no loudness measurement. Needs `short_qa.py` adapted (80 lines; `numpy` + `Pillow`) plus a `shots.json` exported from the shot plan so planned flashes and crossfades are not reported as faults. |
| 11 | Final render (2K 1440x2560; ffmpeg mux `-map 0:v:0 -map 1:a:0`; temp folder on a large drive) | partial | `apps/renderer/src/render.ts` (renders `muted: true`, then muxes with `-map 0:v:0 -map [aout]`, `-c:v copy`), `packages/shared-types/src/index.ts` (`RESOLUTIONS` stops at 1080p) | The mux is already correct in principle (video from Remotion, audio from FFmpeg, video stream copied). Missing: a 1440x2560 option, and TEMP/TMP redirection. This matters here: **C: has 11 GB free (96 % full)**, D: has 91 GB. Renders must set `TEMP`/`TMP` to a folder on D:. |
| 12 | One-command pipeline (topic in -> MP4 out, script approval pause, one file per stage, re-runnable stages) | partial | `apps/web/features/ai/GenerateDialog.tsx` (idea -> story review -> create video), `scripts/stories/rabbit-and-bananas.ts`, `apps/api/app/services/render_service.py` (job queue) | The same flow exists as clicks in the editor, including a review step before building. It is not a command, needs two servers running, and stages are not files on disk that can be re-run alone. Needs a CLI (`npm run short -- "<topic>"`) with stages `script -> voice -> words -> plan -> stills -> sound -> render -> qa`, each reading and writing files in `data/shorts/<name>/`, a stop after `script` until approved, and `--from <stage>`. |

## The structural change this needs (explained before doing it)

Items 3-7 cannot be added to the PixiJS stage renderer: it has no depth buffer, no 3D camera and no pass chain.
I recommend **adding** a new workspace next to the editor and leaving the editor untouched:

```
apps/shorts/                 new workspace: three.js + Remotion compositions for shorts
  src/engine/                reusable: camera rules, ink, lens blur, grade, shade, lights, toon pen, cards
  src/videos/<name>/         one folder per short: story.ts, build.ts (set), cast.ts (roles)
scripts/shorts/              pipeline CLI, stills, QA, side-by-side sheets, sound (Python)
data/shorts/<name>/          stage files: SCRIPT.md, voice.wav, words.json, shots.json, mix.wav, out/
```

Nothing existing is moved or deleted. New dependencies: `three`, `@remotion/three`, `@react-three/fiber`,
`@react-three/postprocessing`, `postprocessing` (npm); `numpy`, `scipy`, `Pillow`, `faster-whisper` (venv).
The split into `engine/` and `videos/<name>/` differs from the reference on purpose: the reference keeps look code
and story code in one folder and copies it per short; separating them keeps our story fully our own.

## Top 5 by visual impact per hour

| Rank | Gap | Impact | Est. work | Why here |
|---|---|---|---|---|
| 1 | World + post chain (items 5, 7) | Very high | 6-8 h | This is the look: sky, fog, two-tone, ink, DOF, grade. Much of it adapts from MIT code. |
| 2 | Billboard characters (item 6) | Very high | 5-7 h | The other half of the look, and the part that must be most our own. |
| 3 | Camera rules + shot plan (items 3, 4) | High | 3-4 h | Small code, large effect on how "alive" every frame reads. |
| 4 | Voice words + stills, QA and comparison tools (items 2, 9, 10) | Medium (enabler) | 2-3 h | Cheap, and every later step is checked with them. |
| 5 | 2K render + temp on D: (item 11) | Medium | 1 h | Sharpness of the final file; also prevents filling C:. |

After these: sound (item 8, 4-6 h, no visual impact but large effect on the finished short), then the script
generator and the one-command pipeline (items 1, 12, 3-4 h).

### Plan for each

**1. World + post chain.** Create `apps/shorts`. Adapt `shade.ts`, `lights.ts`, `ink.ts`, `lensblur.ts`,
`grade.ts` and the sky/fog part of `world.ts` into `src/engine/`, with a credit header in each file and a README
section. Build a small set of our own (ground, a few painted buildings and props) in `src/videos/<name>/build.ts`.
Composer in the required order with MSAA 4 and all pixel values times height / 1920. First measurement: frame
time and VRAM at 1440x2560 on the 1650 Ti. Stills: day and golden, with ink on/off and DOF on/off.

**2. Billboard characters.** Write a Canvas2D pen with a 600x1000 design canvas: bean head, stick limbs, plum
#241726 variable-width outline, about 14 expressions. Our own cast designs, not the reference's. Cards face the
camera, sit on the no-ink layer, use a lit material, and get a contact shadow. Blink every 0.5-2.3 s for 4 f;
walk with 5 % bob, 1-7 degree lean and planted feet. Stills: expression sheet, walk-cycle strip, a card in day
and golden light.

**3. Camera rules + shot plan.** `engine/camera.ts`: keys with `cut` or a smootherstep glide of 18-40 f, hold
creep of 0.15-0.35 %/f, 0.6 %/f on punch words, rolls of 4-5 degrees, kicks that flip sign each frame and decay
over 7 f. `story.ts` with `SHOTS`, `XFADE`, `FLASH_AT`, `CAMS`, `KICKS`, `DOF`, `FOREGROUND`, all frames taken
from `words.json`. A unit test asserts no hold is static for 4 f or more and that glide lengths are in range.

**4. Words + tools.** Add faster-whisper to the venv and a script that writes `words.json` from `voice.wav`.
Add `scripts/shorts/stills.mjs` (bundle once, temp on D:), `sbs_sheet.py` and `short_qa.py`, and export
`shots.json` from `story.ts`. These produce the before/after stills in `out/compare/<feature>/`.

**5. 2K render.** Render at 1080x1920 with `--scale 1.3333`, H.264 CRF 16, then mux the mixed audio with
`-map 0:v:0 -map 1:a:0`. Set `TEMP`/`TMP` to `D:/remotion-tmp` in every render and stills script.

## Decisions I need from you

1. **Structure:** add `apps/shorts` beside the editor (recommended), or something else?
2. **Test short:** which topic should the first short be about? Phase 3 needs a full short to render and score.
   If you have none, I will propose three true-story topics with sources and you pick one.
3. **Script writing:** `qwen3:0.6b` cannot write a sourced 8-beat script and Ollama is not installed. For now I
   write the script in-session and you approve it; the generator (item 1) can call a larger local model or the
   Claude API later. Is that acceptable?

## Phase 3 result (2026-12-08)

Final: `data/shorts/lake/lake_2k.mp4`, 1440x2560, 30 fps, 1998 frames, 66.6 s. QA: PASS (no black, white, frozen or
pop frames; -15.0 LUFS, true peak -1.2 dBFS; audio as long as the picture). Side-by-side sheets against the
reference's frames: `out/compare/final/sbs_a.jpg`, `sbs_b.jpg` (local only; reference frames are not redistributed).

| Area | Ours / 10 | Why |
| --- | --- | --- |
| Colour | 6 | Clean day and golden palettes, but few hues per shot and the grass is a flat saturated green. |
| Lighting | 5 | Two-tone shading and sun shadows work; no practical lights, light shafts, night or interior mood. |
| Ink | 6 | Consistent outlines on world and characters; far objects are outline-only ghosts in the fog. |
| Textures | 4 | Painted dabs and ripples only; the reference has signs, wood grain, tiles, props with graphic detail. |
| Characters | 6 | Readable, expressive, lit by the scene; fewer costume details and less acting per shot. |
| Depth | 5 | Fog, depth of field and clouds; little foreground framing and thin mid-ground. |
| Composition | 5 | Subjects are framed and readable; several wides are half empty water or grass, and there are no captions. |
