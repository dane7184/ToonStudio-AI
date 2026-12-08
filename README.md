# ToonStudio AI

A local 2D cartoon animation studio for making short storytelling videos (Reels, TikTok, Shorts).
Everything runs on your own computer: no login, no cloud, no paid APIs.

**Status: all five planned phases are complete** (animation engine, editor, local backend, audio,
text-to-speech, lip-sync, AI story generation, the story-to-video flow, MP4 / WebM export, and the
editing, preset, backup and performance work of Phase 5). See [Roadmap](#roadmap) and
[Known limitations](#known-limitations).

## Quick start

Requirements: Node.js 20+, Python 3.10+ and FFmpeg on PATH (tested with Node 24, Python 3.10 and
FFmpeg 9 on Windows 11). Setup downloads the rest: Python packages into `.venv`, Rhubarb Lip Sync
1.14 into `data/tools/`, two English Piper voices (about 60 MB each) into `data/models/voices/`, and
the headless browser used for video export (about 130 MB) into `node_modules/.remotion/`.
After setup the app needs no internet connection.

Optional, for AI-written stories: install [Ollama](https://ollama.com) and run
`ollama pull qwen3:0.6b`. Without it, "Generate video with AI" still works and uses the built-in
story templates.

```powershell
# Windows (PowerShell)
./scripts/setup.ps1     # Node + Python dependencies, Rhubarb, Piper voices, asset bundle
./scripts/start.ps1     # API on 127.0.0.1:8000 and the editor on http://localhost:3000
```

```bash
# WSL2 / Linux
./scripts/setup.sh
./scripts/start.sh
```

By hand: `npm run dev:api` in one terminal and `npm run dev` in another, then open
http://localhost:3000. The dashboard opens directly. Click **Sample story** for a three-scene
animated example, **Generate video with AI** to turn a story idea into a voiced video, or
**Animate from audio** to make a character speak.

If only the editor is running (no API), it still works: projects are then kept in the browser and
the audio features are disabled, with a notice on the dashboard.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the editor (Next.js dev server, localhost only) |
| `npm run dev:api` | Start the local API (FastAPI on 127.0.0.1:8000) |
| `npm run build` / `npm start` | Production build / serve |
| `npm run assets` | Regenerate character rigs and re-bundle background / prop SVGs |
| `npm test` | Front-end, engine and export unit tests (Vitest, 92 tests) |
| `npm run test:api` | API tests (pytest, 64 tests, including a real Piper + Rhubarb run when installed) |
| `npm run e2e` | Browser run of the editing workflow against the running app (uses installed Edge) |
| `npm run e2e:audio` | Browser run of the audio workflow: speech, upload, fake microphone, playback |
| `npm run e2e:story` | Browser run of prompt -> story -> voiced video, and the studio's AI panel |
| `npm run e2e:edit` | Browser run of presets, clip inspector, copy / paste, snapping, version history, backup and restore |
| `npm run perf` / `npm run bench` | Main-thread time per frame and per drag step in the browser / micro-benchmarks of the hot paths |
| `npm run e2e:export` | Browser run of export: MP4 checked with ffprobe, cancel, retry, history |
| `npm run render:setup` | Download the headless browser for export now instead of on the first export |
| `npm run typecheck`, `npm run lint` | Static checks (the web app and the render worker) |

## What works today

### Phase 5: editing, presets, backup and performance

**Timeline editing**
- **Clip inspector.** Selecting an animation, expression or audio clip on the timeline shows its
  properties at the top of the right panel: clip or expression, start, length, speed and repeat
  for animations; volume, fades and mute for audio.
- **Copy, cut, paste** (Ctrl+C / X / V). Objects are pasted into the open scene, including another
  scene than the one they came from, with new ids and timing fitted to that scene; a bubble keeps
  its speaker only if that character is there. Clips are pasted at the playhead onto the selected
  character. Audio clips paste inside their own project only.
- **Snapping.** Dragged edges, bars and keyframes snap to the playhead, the scene's ends and the
  edges and keyframes of everything else (within 8 px), with a guide line. Hold Alt, or use the
  magnet button, to switch it off.
- **Scene strip.** The whole video as a row of scenes above the tracks, each as wide as it is
  long: click to open a scene, drag its right edge to change its length.
- `,` and `.` step one frame, End jumps to the end, and shortcuts keep working after a slider or
  checkbox was used.

**Presets** (all of them write ordinary keyframes, colours and objects, so they can be adjusted
afterwards and need nothing from the exporter)
- **Motion**, for any object: 7 entrances (fade, slide from either side, rise, drop, pop, zoom),
  5 exits and 5 emphasis moves (pulse, shake, hop, wiggle, float). An entrance starts when the
  object appears, an exit ends when it hides, an emphasis plays at the playhead.
- **Camera moves**: slow zoom in / out, pans, push in on a character, close-up, pull back to reveal.
  They never show past the edge of the stage.
- **Outfits**: eight colour sets for a character's clothes, and "Use this look for every ..." to
  give the same character the same look in every scene.
- **Scene templates** in the Add scene menu: blank, title card, dialogue, monologue, narration,
  end card. A template reuses the cast and background of the scene it is added after.
- **Text presets**: typed caption, chapter heading, name tag, shout, sticky note, big number; and a
  background colour for plain text.

**Backup and restore**
- **Version history** (clock button in the studio header). The versions the server keeps while you
  edit (at most one every five minutes, the last 20) can be listed and restored, and the current
  state can be kept as a version on request. Restoring first keeps what you had, so a restore can
  be undone. If a restored version uses media that has since been deleted, the editor says so.
  If the editor stops with an error on a project, the error screen offers the same versions, so a
  project the editor can no longer open can be taken back to one that it can.
- **Back up everything** (Settings): one .zip with every project (document, audio, images,
  versions) and the settings, optionally with the exported videos. **Restore** reads such a file:
  projects that already exist are kept or replaced, as chosen; a replaced project keeps its
  previous state in its version history. Settings from a backup pass the same validation as the
  Settings page, so a tool path that does not exist on this computer is left out.
- Restore only writes whitelisted file names inside project folders. A project in the archive that
  is damaged is reported and skipped without leaving anything behind.
- API: `GET /api/v1/projects/{id}/versions`, `POST /projects/{id}/versions/restore`,
  `GET /maintenance/backup?exports=`, `POST /maintenance/restore`.

**Performance**
- The time per edit was in React, not in drawing: every edit re-rendered the whole studio. The
  studio shell, the stage chrome, the timeline rows and the static parts of the properties panel
  now only re-render when what they show changes. Measured with `npm run perf` on a six-scene
  voiced story (development build, main-thread script time per drag step): moving a bar on the
  timeline 21.3 ms -> 7.8 ms, dragging a character on the stage 26.1 ms -> 10.9 ms. Playback was
  already cheap (about 4 ms of script per frame) and is unchanged.
- The editor no longer serialises the soundtrack after every edit to see whether it changed
  (0.46 ms per edit on a 113 KB document, growing with lip-sync data); it compares references.
- The animation engine itself costs about 0.04 ms per frame for two characters (`npm run bench`),
  so it was left alone.

### Phase 4: video export

- **Export video** (studio). Choose MP4 (H.264 + AAC) or WebM (VP8 + Opus) and 480p, 720p or
  1080p; the size follows the project's aspect ratio and the frame rate is the project's. The
  window shows the stage of the render, the frame being drawn and a progress bar. It can be closed:
  rendering continues on the server while you keep editing.
- **The export is the preview.** Remotion steps a headless browser through the video frame by
  frame, and each frame is drawn by the editor's own stage renderer at `frame / fps`. A frame is
  only captured once every texture it needs has loaded. The soundtrack is built by FFmpeg from the
  same clip list the editor plays (scene clips cut at the end of their scene, trims, volume, linear
  fades), then added to the video without re-encoding it.
- **Render jobs.** An export is a job in a queue; `RENDER_CONCURRENCY` (1) run at a time and the
  rest wait. Each job renders a copy of the project taken when it started, so later edits do not
  change a video that is being rendered.
- **Cancel** stops the renderer, the headless browser and FFmpeg (the whole process tree) and
  removes the half-written file. **Retry** renders a failed or cancelled job again with the same
  settings, from the project as it is now. If the server is restarted during a render, the job is
  shown as failed with a note, and can be retried.
- **Export history.** Finished videos are files in `data/exports/<project id>/`, listed in the
  export window and on the **Exports** page with size, length and date, and can be played,
  downloaded or deleted. Deleting a project keeps its exported videos.
- If the graphics card cannot give the headless browser WebGL, the export is rendered in software
  and says so. A missing audio file or image is reported as a warning on the finished export
  rather than failing it.
- API: `POST /api/v1/render/jobs`, `GET /render/jobs`, `GET /render/jobs/{id}`,
  `POST /render/jobs/{id}/cancel`, `POST /render/jobs/{id}/retry`, `DELETE /render/jobs/{id}`,
  `GET /render/exports`, `GET /render/exports/{id}/file`, `DELETE /render/exports/{id}`.

Measured on the development machine (GTX 1650 Ti): a 5 s 720p MP4 with three audio clips took 11 s
from start to finished file, and a 31.6 s (948 frame) 720p WebM took under 40 s. The first export
after an update spends about 20 s more compiling the renderer bundle, which is then reused.

### Phase 3: AI story generation and story-to-video

- **Generate video with AI** (dashboard). Type a story idea, choose 2 to 8 scenes and a format,
  review the story (title, cast, narration and lines per scene), then **Create video**: the
  project is created, every narration and line is spoken with Piper and lip-synced with Rhubarb,
  the scenes are timed to the measured voice clips, and the studio opens on an editable project.
- **AI Assistant panel** (studio). The same, added to the open project as new scenes after the
  last one; a single undo removes them.
- **The model only fills in a small story plan**: title, cast, and per scene a background, an
  optional narration and up to four lines (speaker, text, emotion, gesture). It never writes the
  project document. The editor turns the plan into scenes with a deterministic builder
  (`apps/web/lib/story/build.ts`): speakers are placed on stage, each line gets a speech bubble,
  a gesture, an expression and its voice clip, with a slow camera move and scene transitions.
- **Strict validation.** Ollama is asked for JSON constrained to a schema whose ids are the asset
  catalogue's. The answer is then validated in full: every id must exist, speakers must be in the
  cast, the scene count must be the one requested, texts have length limits and control
  characters are removed. Only spelling of ids is normalised ("Living Room" -> "living-room");
  nothing is guessed. The editor validates the plan again before building.
- **Retries.** An invalid answer is sent back to the model with the exact list of problems, up to
  `AI_MAX_ATTEMPTS` (3) answers in total.
- **Deterministic fallback.** If Ollama is not running, the model is not pulled, it times out
  (`AI_TIMEOUT_SECONDS`), or every answer is invalid, built-in templates write the story instead:
  a goal / struggle / success arc whose theme, cast and location follow keywords in the idea. The
  same idea and scene count always give the same story. The dialog always says who wrote the
  story and, when the templates stepped in, why. "Use the AI model" can be switched off to get
  the templates directly.
- **Degrades in steps.** No voices installed: the story is built with speech bubbles and estimated
  timing (bubbles still move the speaker's mouth). A single failed line keeps its bubble. No
  Rhubarb: lip-sync follows the volume, and the editor says so.
- API: `GET /api/v1/ai/status`, `POST /api/v1/ai/story` (`{prompt, sceneCount, mode}` ->
  `{story, source, model, attempts, fallbackReason}`).

### Phase 2: local backend and audio

- **Storage on disk.** Projects are files under `data/projects/<id>/` (`project.json`,
  `thumbnail.png`, `audio/`, `assets/`, `snapshots/`); SQLite (`data/toonstudio.db`) holds only
  listing metadata. Saves are atomic, a snapshot of the previous document is kept at most every
  five minutes (last 20), and asset references are relative, so a project folder or an exported
  `.zip` can be moved to another computer. Projects made in the browser during Phase 1 can be
  moved to disk with one click on the dashboard.
- **Audio panel.** Type a line and generate speech (Piper, offline, CPU), record from the
  microphone, or upload WAV / MP3 / OGG / M4A / FLAC / WebM. Uploads are converted to WAV with
  FFmpeg. Clips land on the timeline at the playhead on a free track, and the scene grows to fit.
- **Lip-sync.** Voice clips assigned to a character are analysed with Rhubarb Lip Sync and the
  mouth cues are stored in the project. If Rhubarb is missing or fails, a volume-based fallback is
  used and the editor says so. Several characters can speak at different times in one scene.
- **Playback.** Audio is scheduled on the Web Audio clock and that clock drives the timeline, so
  mouth shapes follow the sound. Per-clip volume, mute, fade in / out, trimming and splitting;
  waveforms on the timeline; scene music and music under the whole video.
- **Voices.** Two English voices are installed (Amy, Ryan). Each character can have its own voice
  and speed; otherwise a voice is chosen from the character's gender. Any Piper voice dropped into
  `data/models/voices/` (the `.onnx` file plus its `.onnx.json`) appears automatically.
- **Settings.** Live dependency checks (database, storage, FFmpeg, Rhubarb, voices, Ollama), tool
  paths, default voice, Ollama URL and model, video defaults, cache and temp cleanup.
- **REST API** under `/api/v1` (interactive docs at http://127.0.0.1:8000/api/docs): health,
  projects (CRUD, duplicate, import, export, backup, files, asset validation and cleanup),
  characters / backgrounds / props / animations catalogue, media upload, voices, text-to-speech,
  lip-sync, waveform, settings, maintenance, AI status and story, render jobs and exports.

Safety of the local server: it binds to 127.0.0.1, accepts only localhost `Host` headers and
browser origins, validates every id and relative path (no `..`, drive letters or absolute paths),
names uploaded files itself, checks uploads by content rather than extension, rejects SVGs with
scripts, whitelists zip entries on import, and only ever launches FFmpeg, Rhubarb and the render
worker with argument lists (never a shell). Tool paths set in Settings must be those two
executables; the render worker's command line is fixed and takes nothing from a request.

### Phase 1: animation engine and editor

**Dashboard** (root route): create project (name + 9:16 / 16:9 / 1:1), recent projects with
thumbnails, search, open, rename, duplicate, delete, import and export as a portable JSON file,
one-click sample story.

**Animation studio**
- Stage: PixiJS canvas, click to select, drag to move, corner handles to resize, rotate handle
  (Shift = 15 degree steps), snapping guides to the stage centre and other objects (Alt disables),
  Ctrl+wheel zoom, drag-and-drop from the asset panels, right-click context menu.
- Left sidebar: scenes (add, duplicate, reorder, delete), characters, backgrounds, props,
  animations, expressions, text. SVG / PNG / JPEG images can be imported as props or backgrounds.
- Right sidebar: position, scale, rotation, opacity, flip, layer order, visibility window, keyframes
  with easing, character expression / default animation / hairstyle / skin, hair and clothing
  colours, text content and style, scene duration, transition, camera zoom and pan, aspect ratio.
- Timeline: play / pause / stop / loop, draggable playhead, time readout, per-object tracks,
  animation and expression clip tracks, keyframe diamonds, clip drag / trim / split / delete,
  timeline zoom, hide and lock toggles.
- Undo / redo (100 steps), autosave, low-resolution preview mode, full-video preview dialog,
  collapsible and resizable panels, dark and light theme.

**Animation engine** (`packages/animation-engine`, pure TypeScript, no DOM)
- JSON rig format with bone hierarchy, joint pivots and layer ordering. Fifteen original
  characters, each 42-47 SVG layers: seven people (young man, young woman, schoolboy, schoolgirl,
  teacher, office worker, grandma) and eight animals (rabbit, dog, cat, turtle, lion, elephant, monkey,
  bird). The animals are upright cartoon characters on the same skeleton, so every clip,
  expression and mouth shape works on them. Each has its own head, ears and tail (the tail sways
  through an extra `tail` bone) and three head styles in place of hairstyles: ears, a mane, a
  feather crest or headwear. The turtle carries a shell, the elephant's mouth sits beside its
  trunk so speech stays visible, and the bird speaks with a beak that opens and shuts. Their fur,
  markings and clothes use the same colour controls as the people.
- 19 keyframed clips: idle, walking, running, talking, sitting, standing, jumping, waving, thinking,
  crying, laughing, dancing, pointing, clapping, sleeping, surprised, angry, eating, drinking.
- Automatic blinking, breathing, head sway, cross-fades between clips, clip speed and looping,
  nine expressions, movement paths through keyframes, horizontal flip, automatic foot planting.
- Mouth shapes for all nine Rhubarb visemes (A-H, X) plus expression mouths. Until audio exists, a
  speech bubble linked to a character makes that character's mouth move.
- Deterministic: `evaluateCharacter(rig, input)` and the scene functions return the same frame for
  the same timestamp, with no clocks or hidden state. Playback does not go through React state.

**Assets** (`packages/character-assets`): 13 backgrounds (classroom, school, bedroom, living room,
office, street, village, city, park, hospital, restaurant, library, country road) and 22 props
(chair, table, laptop, computer, mobile phone, books, school bag, car, tree, door, window, cup,
juice, apple, sandwich, meal, banana, banana peel, three baskets, bush), all original SVG.

A prop can be put in a character's hand (Properties > Held by): it then follows that hand through
every clip, scales, flips and fades with the character, tips with the wrist (a cup while drinking)
and is hidden whenever its holder is.

### Keyboard shortcuts

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| Space | Play / pause | Ctrl+Z / Ctrl+Y | Undo / redo |
| Ctrl+S | Save now | Ctrl+D | Duplicate object |
| Delete | Delete clip or object | S | Split clip / object at playhead |
| K | Add / remove keyframe | [ and ] | Send backward / bring forward |
| Arrows (+Shift) | Nudge | Esc | Deselect |
| Ctrl+C / X / V | Copy / cut / paste object or clip | , and . | One frame back / forward |
| Home / End | Start / end of the video | Alt (while dragging) | No snapping |

## Architecture

```
apps/api/                  FastAPI + SQLAlchemy + SQLite: routers, services, providers (TTS, lip-sync, LLM), tests
apps/renderer/             export worker (Node): Remotion composition, render script, FFmpeg audio mix
apps/web/                  Next.js 16 App Router, Tailwind 4, shadcn/ui (Base UI), Zustand, TanStack Query
  app/                     routes: / (dashboard), /studio/[id], /assets, /exports, /settings
  features/                dashboard, editor (stage, sidebars, preview), timeline, characters, audio, ai, export, backup
  lib/stage/               PixiJS renderer + texture cache
  stores/                  editor document store (undo/redo), playback clock
  lib/audio/               Web Audio engine, microphone recorder
  lib/story/               story plan schema, story -> scenes builder
  lib/presets.ts           motion, camera, outfit, scene and text presets
  lib/timeline-edit.ts     snapping, copy / cut / paste
  services/                API client; project persistence (API-backed, with IndexedDB fallback)
packages/animation-engine/ rig maths, clips, expressions, lip-sync mapping, scene evaluation, SVG renderer
packages/character-assets/ rig JSON files, background / prop SVGs, asset build script
packages/scene-schema/     Zod schemas for the project document, reference validation
packages/shared-types/     types and constants shared with the future API and renderer
scripts/                   setup / start scripts, dev tools (character sheet, browser test)
data/                      local storage: projects, exports, voices, tools, cache, temp, logs, SQLite database
```

**One runtime, two consumers.** The renderer (`lib/stage/stage-renderer.ts`) contains no animation
logic. Each frame it asks the engine what the scene looks like at time T and mirrors the result
onto PixiJS sprites. The exporter (`apps/renderer`) mounts that same renderer inside a Remotion
composition and calls it once per frame, which is why the exported video matches the preview.

**The project document is the source of truth.** `packages/scene-schema` defines it: a project has
scenes; a scene has a background, camera keyframes, a transition, objects (character, prop, text)
and audio clips. Positions are normalised (0..1) so a project survives an aspect-ratio change.
Asset references are relative. Documents are validated on every load, save and import, and may
only reference asset ids that exist.

**Adding a character** needs no engine change: drop a `*.rig.json` file in
`packages/character-assets/characters/` (same format as the generated ones) and run
`npm run assets`. Clips target the standard bone names, so every clip works on the new rig.

### Dependency notes

- Remotion 4.0.547 (`remotion`, `@remotion/renderer`, `@remotion/bundler`) renders the frames with
  its own Chrome Headless Shell and encoder. Remotion is free for individuals and small teams and
  needs a paid licence for larger companies: check https://remotion.dev/license before commercial use.
- Next.js 16.4 / React 19.3, PixiJS 8.23, GSAP 3.15 (used for keyframe easing), Zustand 5,
  TanStack Query 5, Zod 4, Tailwind 4. TypeScript is pinned to 5.9 (7.x is the new native compiler).
- shadcn/ui now generates Base UI components rather than Radix; `asChild` became `render`.
- No web fonts are downloaded: the UI uses system fonts so the app works offline.

### Hardware notes (GTX 1650 Ti, 4 GB VRAM)

- Rendering is plain 2D sprites. Each character part is rasterised once into a shared, cached
  texture (with mipmaps); backgrounds load lazily, only for scenes that are shown.
- The low-resolution preview toggle halves the canvas resolution.
- Later phases keep to this budget: Piper TTS and Rhubarb run on the CPU, the default LLM is a
  sub-1 GB quantised Qwen model through Ollama, only one model is loaded at a time, and rendering
  is limited to one job.

## Shorts pipeline

`apps/shorts` renders vertical story shorts: 2D cartoon cards in a three.js world, through Remotion. It is separate
from the editor and shares nothing with it but the repository. See `GAP_REPORT.md` for the plan and `CHANGELOG.md`
for what exists and how to tune it. Test stills: `node scripts/shorts/stills.mjs Lookdev out/x_ 10,70,150`.

One command makes a short (first run of a new one needs `--topic`):

```
node scripts/shorts/make.mjs lake --preview     # half-size check render, about 3 minutes
node scripts/shorts/make.mjs lake               # 1440x2560 final in data/shorts/lake/lake_2k.mp4
```

Stages are script -> voice -> scene -> shots -> sound -> render -> qa; each writes files under `data/shorts/<short>/`
and can be re-run with `--only <stage>` or `--from <stage>`. The pipeline stops until `SCRIPT.md` is marked approved.
Needs the Python packages in `scripts/shorts/requirements.txt` in `.venv`, Piper voices from the API setup, and FFmpeg.

### Credits

The shorts engine adapts techniques and code from
[claude-animated-shorts](https://github.com/mromidev/claude-animated-shorts) by Mr omi (MIT License, Copyright (c) 2026
Mr omi): `apps/shorts/src/engine/shade.ts`, `lights.ts`, `ink.ts`, `lensblur.ts` and `grade.ts` are adapted from its
`templates/bridge/` files of the same names, as is `cardshade.ts`; `cast.ts` follows its card technique; `rig.ts` and `Stage.tsx` follow its `world.ts` and `Bridge.tsx`;
`scripts/shorts/sbs_sheet.py` and `scripts/shorts/qa.py` are adapted from its `templates/scripts/`; `engine/camera.ts` implements the camera rules its guide describes (cut or glide, creeping holds, 7-frame kicks) and `engine/paint.ts` its painted-canvas-texture idea, both in our own code; `scripts/shorts/sound.py` follows its audio approach (event-table effects, word-timed ducking, loudness targets) and is written from scratch. Each file names its source in its header.
Stories, characters, sets and shots in this repository are our own.

## Roadmap

| Phase | Scope | State |
| --- | --- | --- |
| 1 | Animation engine, characters, backgrounds, props, editor, timeline, local save / load, sample story | Done |
| 2 | FastAPI + SQLite backend, filesystem storage under `data/`, audio upload and microphone recording, Piper TTS, Rhubarb lip-sync, audio tracks | Done |
| 3 | Ollama story generation with strict validation, retries and a deterministic fallback; story-to-video flow | Done |
| 4 | Remotion + FFmpeg export (MP4 / WebM), render jobs, progress, cancel / retry, export history | Done |
| 5 | Advanced customisation and timeline editing, backup / restore, more presets, performance work | Done |

## Known limitations

- **Export needs the local server, Node.js and (for sound) FFmpeg.** Without FFmpeg a project with
  audio fails to export with a message saying so; a silent project still exports.
- **Exported videos were checked by measurement, not by eye and ear.** Codecs, size, frame count,
  length, where the first voice starts and sample frames were verified; nobody watched a whole
  export with the sound on, and none was uploaded to Reels, TikTok or Shorts.
- **Text in an export uses the fonts of the machine that renders it** (Segoe UI on Windows), as in
  the editor. Software rendering (no usable GPU) is implemented but was not exercised.
- **A render that hangs is stopped after three minutes of silence.** Remotion gives up on a frame
  that does not finish in 30 seconds; if the renderer reports nothing at all for
  `RENDER_STALL_TIMEOUT_SECONDS` (180), the server stops it, marks the export failed and moves on
  to the next one. There is no limit on the total time of a render that keeps making progress.
- **WebM uses VP8**, which every browser plays; VP9 would be smaller but far slower to encode here.
- **Story generation was not run against a real Ollama.** Ollama is not installed on the
  development machine. The client was tested against a local stand-in that speaks Ollama's chat
  API (`scripts/dev/fake-ollama.mjs`), including an invalid answer followed by a corrected one,
  and the request format was checked against Ollama's documentation. How well `qwen3:0.6b`
  actually writes, how often it needs retries and how long it takes on this hardware are unknown.
- **Stories are simple.** At most three characters on stage, one of each kind, standing and
  speaking in turn; no props, no walking between places, English only. Template stories share
  one story arc and a small set of lines.
- **Performance was measured on the development build and with software WebGL** in a headless
  browser. The numbers compare before and after; they are not what a production build on a real
  GPU would show, and frame rate on the GTX 1650 Ti was not measured.
- **Copy and paste stays inside the editor.** The clipboard is not the system clipboard, is
  emptied when the page reloads, and takes one object or one clip at a time. There is no
  multi-selection.
- **Motion presets replace nothing.** Applying a second entrance adds its keyframes to the first
  one's; use "Clear keyframes" to start again. A scene template's texts are placeholders.
- **A backup is taken while the app runs**, project by project; a project being saved at that
  instant could be captured between two saves. Version history is per project and is not kept for
  projects stored in the browser (server offline).
- **Voices of an undone AI insert stay on disk.** Nothing in the editor removes them yet; the
  API route `POST /api/v1/projects/{id}/assets/cleanup` does.
- **English speech only.** The two installed voices are English, and Rhubarb's recogniser is
  tuned for English. Khmer is not supported: no Khmer Piper voice has been installed or tested.
  The provider interface accepts other voices and engines, but nothing is claimed beyond English.
- **Children use an adult female voice** by default; Piper has no child voice installed.
- **Recorded audio depends on FFmpeg.** Without it only plain 16-bit WAV uploads work.
- **Lip-sync quality.** Rhubarb takes a few seconds per line and is reused from cache afterwards.
  Trimming or splitting a voice clip keeps its cues aligned; replacing the audio needs a new pass
  (choose the character again in the clip's Lip-sync menu).
- **The server's project check is structural.** The full schema is enforced by the editor on every
  load and save; a `project.json` edited by hand can pass the server and still be refused by the
  editor, which reports the offending field.
- **The microphone was tested with Chromium's simulated device**, not with real hardware, and
  what the browser actually plays through the speakers was not listened to; timing was verified
  through the clock and the saved data.
- **The animals stand and move like people.** They share the human skeleton and clips, so they
  walk upright; there are no four-legged poses, and ears do not move on their own. Their voices
  are the same Piper voices as everyone else's. Story templates cast an animal when the idea names
  one (rabbit / bunny, dog / puppy, cat / kitten, turtle / tortoise, lion, elephant, monkey, bird).
  The bird has wings for arms and does not fly.
- Characters are drawn front-facing only. Walking and running are in-place cycles; move a
  character across the stage with position keyframes. There is no lying-down pose (rotate a
  sleeping character instead).
- The alignment guides snap to the stage centre and to other objects' anchor points, not to edges.
- Tested on Windows 11 with Edge / Chromium. Not tested in Firefox or Safari. The WSL2 / Linux
  scripts (`setup.sh`, `start.sh`) were written but not run.
