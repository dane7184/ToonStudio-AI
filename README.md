# ToonStudio AI

A local 2D cartoon animation studio for making short storytelling videos (Reels, TikTok, Shorts).
Everything runs on your own computer: no login, no cloud, no paid APIs.

**Status: Phase 1 of 5 is complete** (animation engine and editor). Audio, AI story generation and
MP4 export are not built yet; see [Roadmap](#roadmap) and [Known limitations](#known-limitations).

## Quick start

Requirements: Node.js 20+ (tested with Node 24 on Windows 11). Nothing else is needed for Phase 1.

```powershell
# Windows (PowerShell)
./scripts/setup.ps1     # install dependencies, build the asset bundle
./scripts/start.ps1     # start the app on http://localhost:3000
```

```bash
# WSL2 / Linux
./scripts/setup.sh
./scripts/start.sh
```

Or by hand: `npm install`, `npm run assets`, `npm run dev`, then open http://localhost:3000.
The dashboard opens directly. Click **Sample story** to load a three-scene animated example.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the editor (Next.js dev server, localhost only) |
| `npm run build` / `npm start` | Production build / serve |
| `npm run assets` | Regenerate character rigs and re-bundle background / prop SVGs |
| `npm test` | Unit tests (Vitest, 56 tests) |
| `npm run e2e` | Browser end-to-end run against a running dev server (uses installed Edge) |
| `npm run typecheck`, `npm run lint` | Static checks |

## What works today (Phase 1)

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
- JSON rig format with bone hierarchy, joint pivots and layer ordering. Six original characters
  (young man, young woman, schoolboy, schoolgirl, teacher, office worker), each 42-46 SVG layers.
- 17 keyframed clips: idle, walking, running, talking, sitting, standing, jumping, waving, thinking,
  crying, laughing, dancing, pointing, clapping, sleeping, surprised, angry.
- Automatic blinking, breathing, head sway, cross-fades between clips, clip speed and looping,
  nine expressions, movement paths through keyframes, horizontal flip, automatic foot planting.
- Mouth shapes for all nine Rhubarb visemes (A-H, X) plus expression mouths. Until audio exists, a
  speech bubble linked to a character makes that character's mouth move.
- Deterministic: `evaluateCharacter(rig, input)` and the scene functions return the same frame for
  the same timestamp, with no clocks or hidden state. Playback does not go through React state.

**Assets** (`packages/character-assets`): 12 backgrounds (classroom, school, bedroom, living room,
office, street, village, city, park, hospital, restaurant, library) and 11 props (chair, table,
laptop, computer, mobile phone, books, school bag, car, tree, door, window), all original SVG.

### Keyboard shortcuts

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| Space | Play / pause | Ctrl+Z / Ctrl+Y | Undo / redo |
| Ctrl+S | Save now | Ctrl+D | Duplicate object |
| Delete | Delete clip or object | S | Split clip / object at playhead |
| K | Add / remove keyframe | [ and ] | Send backward / bring forward |
| Arrows (+Shift) | Nudge | Esc | Deselect |

## Architecture

```
apps/web/                  Next.js 16 App Router, Tailwind 4, shadcn/ui (Base UI), Zustand, TanStack Query
  app/                     routes: / (dashboard), /studio/[id], /assets, /settings
  features/                dashboard, editor (stage, sidebars, preview), timeline, characters
  lib/stage/               PixiJS renderer + texture cache
  stores/                  editor document store (undo/redo), playback clock
  services/                project persistence (interface + IndexedDB implementation)
packages/animation-engine/ rig maths, clips, expressions, lip-sync mapping, scene evaluation, SVG renderer
packages/character-assets/ rig JSON files, background / prop SVGs, asset build script
packages/scene-schema/     Zod schemas for the project document, reference validation
packages/shared-types/     types and constants shared with the future API and renderer
scripts/                   setup / start scripts, dev tools (character sheet, browser test)
data/                      reserved for the Phase 2 local storage layout
```

**One runtime, two consumers.** The renderer (`lib/stage/stage-renderer.ts`) contains no animation
logic. Each frame it asks the engine what the scene looks like at time T and mirrors the result
onto PixiJS sprites. The Phase 4 exporter will call the same functions frame by frame, which is
how the exported video will match the preview.

**The project document is the source of truth.** `packages/scene-schema` defines it: a project has
scenes; a scene has a background, camera keyframes, a transition, objects (character, prop, text)
and audio clips. Positions are normalised (0..1) so a project survives an aspect-ratio change.
Asset references are relative. Documents are validated on every load, save and import, and may
only reference asset ids that exist.

**Adding a character** needs no engine change: drop a `*.rig.json` file in
`packages/character-assets/characters/` (same format as the generated ones) and run
`npm run assets`. Clips target the standard bone names, so every clip works on the new rig.

### Dependency notes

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

## Roadmap

| Phase | Scope | State |
| --- | --- | --- |
| 1 | Animation engine, characters, backgrounds, props, editor, timeline, local save / load, sample story | Done |
| 2 | FastAPI + SQLite backend, filesystem storage under `data/`, audio upload and microphone recording, Piper TTS, Rhubarb lip-sync, audio tracks | Next |
| 3 | Ollama story generation with strict validation, retries and a deterministic fallback; story-to-video flow | Planned |
| 4 | Remotion + FFmpeg export (MP4 / WebM), render jobs, progress, cancel / retry, export history | Planned |
| 5 | Advanced customisation and timeline editing, backup / restore, more presets, performance work | Planned |

## Known limitations

- **No audio yet.** No recording, upload, text-to-speech, music or waveform. The Audio panel says
  so. Lip-sync uses a generic talking mouth driven by speech bubbles; the Rhubarb cue mapping and
  the amplitude fallback are implemented and unit-tested but have no audio to run on.
- **No video export yet.** The Export button explains this. Preview plays the full video in the
  browser.
- **No AI yet.** "Generate video with AI" and the AI Assistant panel are placeholders.
- **Storage is the browser's IndexedDB**, not the `data/` folder. Projects are local and offline,
  but tied to the browser profile and to the origin (`localhost:3000`): a different port or
  browser shows an empty dashboard. Use Export / Import to move or back up projects. Phase 2
  replaces this with SQLite + files behind the same service interface.
- **Settings page** only has the theme switch; paths, models and health checks need the backend.
- Characters are drawn front-facing only. Walking and running are in-place cycles; move a
  character across the stage with position keyframes. There is no lying-down pose (rotate a
  sleeping character instead).
- The alignment guides snap to the stage centre and to other objects' anchor points, not to edges.
- Khmer is not supported: there is no TTS at all yet, and no Khmer voice has been tested.
- Tested on Windows 11 with Edge / Chromium. Not tested in Firefox or Safari, and the WSL2 scripts
  were written but not run.
