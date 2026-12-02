/**
 * Video export worker. Started by the API, one process per render job:
 *   node node_modules/tsx/dist/cli.mjs apps/renderer/src/render.ts <job.json>
 * Remotion draws every frame with the editor's stage renderer in a headless
 * browser and encodes the video; FFmpeg mixes the soundtrack and muxes it in.
 * Progress, the result and errors are written to stdout as one JSON object per
 * line. The API cancels a job by killing this process tree.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import { ensureBrowser, renderMedia, selectComposition } from "@remotion/renderer";
import { ASSET_CATALOG } from "@toonstudio/character-assets";
import { parseProject, validateReferences, type Project } from "@toonstudio/scene-schema";
import { mixPlan, muxArgs, type AudioCodec } from "./audio";

interface Job {
  /** Snapshot of the project document taken when the job was created. */
  projectFile: string;
  /** Folder that holds the project's audio/ and assets/. */
  projectDir: string;
  /** URL prefix under which the project's files are served (for imported images). */
  assetBase: string;
  output: string;
  workDir: string;
  /** Where compiled bundles of the composition are kept between renders. */
  bundleDir: string;
  format: "mp4" | "webm";
  width: number;
  height: number;
  /** FFmpeg executable, or null when none was found (only needed when the project has sound). */
  ffmpeg: string | null;
}

const ROOT = path.resolve(import.meta.dirname, "../../..");
const COMPOSITION_ID = "Project";
const STAGE_START_ERROR = "The stage renderer could not start";
/** Share of the progress bar per stage. */
const PREPARE = 0.08;
const RENDER = 0.84;

let lastEmit = 0;
const emit = (message: Record<string, unknown>) => process.stdout.write(JSON.stringify(message) + "\n");
function progress(stage: string, value: number, extra: Record<string, unknown> = {}, force = false): void {
  const now = Date.now();
  if (!force && now - lastEmit < 200) return;
  lastEmit = now;
  emit({ type: "progress", stage, progress: Math.round(Math.min(1, Math.max(0, value)) * 10000) / 10000, ...extra });
}

class UserError extends Error {}

function loadProject(file: string): Project {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new UserError("The project file could not be read.");
  }
  const parsed = parseProject(raw);
  if (!parsed.ok) throw new UserError(`The project is not valid (${parsed.issues[0]?.path}: ${parsed.issues[0]?.message}). Open it in the editor to see what is wrong.`);
  const issues = validateReferences(parsed.project, ASSET_CATALOG);
  if (issues.length) throw new UserError(`The project is not valid (${issues[0].path}: ${issues[0].message}).`);
  return parsed.project;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|json)$/.test(entry.name)) out.push(full);
  }
  return out;
}

/** Changes whenever anything that ends up in the bundle changes, so a stale bundle is never reused. */
function bundleKey(): string {
  const dirs = ["apps/renderer/src", "apps/web/lib/stage", ...readdirSync(path.join(ROOT, "packages")).map((p) => `packages/${p}/src`)];
  const hash = createHash("sha256");
  hash.update(JSON.parse(readFileSync(path.join(ROOT, "node_modules/remotion/package.json"), "utf8")).version);
  for (const dir of dirs) {
    const full = path.join(ROOT, dir);
    if (!existsSync(full)) continue;
    for (const file of walk(full).sort()) {
      const stat = statSync(file);
      hash.update(`${path.relative(ROOT, file)}|${stat.size}|${Math.round(stat.mtimeMs)}`);
    }
  }
  return hash.digest("hex").slice(0, 16);
}

async function ensureBundle(dir: string, onProgress: (p: number) => void): Promise<string> {
  const target = path.join(dir, bundleKey());
  if (existsSync(path.join(target, "index.html"))) return target;
  mkdirSync(dir, { recursive: true });
  // Build beside the target and rename, so a cancelled or parallel build never leaves a half-written bundle.
  const building = `${target}.${process.pid}.tmp`;
  await bundle({
    entryPoint: path.join(ROOT, "apps/renderer/src/index.ts"),
    outDir: building,
    onProgress: (percent) => onProgress(percent / 100),
    webpackOverride: (config) => ({ ...config, resolve: { ...config.resolve, alias: { ...(config.resolve?.alias ?? {}), "@": path.join(ROOT, "apps/web") } } }),
  });
  try {
    renameSync(building, target);
  } catch {
    rmSync(building, { recursive: true, force: true }); // another job finished the same bundle first
  }
  for (const entry of readdirSync(dir)) if (path.join(dir, entry) !== target && !entry.endsWith(".tmp")) rmSync(path.join(dir, entry), { recursive: true, force: true });
  return target;
}

function imageUrls(project: Project, assetBase: string): Record<string, string> {
  const refs = new Set<string>();
  for (const scene of project.scenes) {
    if (scene.backgroundSrc) refs.add(scene.backgroundSrc);
    for (const o of scene.objects) if (o.type === "prop" && o.src) refs.add(o.src);
  }
  return Object.fromEntries([...refs].filter((ref) => /^assets\/[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(ref)).map((ref) => [ref, `${assetBase}/${ref}`]));
}

function runFfmpeg(ffmpeg: string, args: string[], total: number, onProgress: (p: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let errors = "";
    child.stdout.on("data", (chunk: Buffer) => {
      const match = /out_time_us=(\d+)/.exec(chunk.toString());
      if (match && total > 0) onProgress(Number(match[1]) / 1e6 / total);
    });
    child.stderr.on("data", (chunk: Buffer) => (errors = (errors + chunk.toString()).slice(-2000)));
    child.on("error", (err) => reject(new UserError(`FFmpeg could not be started: ${err.message}`)));
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`FFmpeg failed (exit ${code}): ${errors.trim().split("\n").slice(-3).join(" ")}`))));
  });
}

async function main(): Promise<void> {
  const job = JSON.parse(readFileSync(process.argv[2], "utf8")) as Job;
  const project = loadProject(job.projectFile);
  mkdirSync(job.workDir, { recursive: true });
  mkdirSync(path.dirname(job.output), { recursive: true });

  progress("preparing", 0, {}, true);
  await ensureBrowser({ onBrowserDownload: () => ({ version: null, onProgress: ({ percent }) => progress("downloading-browser", percent * PREPARE * 0.5) }) });
  const serveUrl = await ensureBundle(job.bundleDir, (p) => progress("preparing", PREPARE * (0.5 + p * 0.5)));

  const inputProps = { project, assets: imageUrls(project, job.assetBase), width: job.width, height: job.height };
  const silent = path.join(job.workDir, `video.${job.format}`);
  const warnings: string[] = [];
  let frames = 0;
  let fps: number = project.fps;
  const renderWith = async (gl: "angle" | "swangle" | null) => {
    const chromiumOptions = { gl };
    const composition = await selectComposition({ serveUrl, id: COMPOSITION_ID, inputProps, chromiumOptions, logLevel: "error" });
    frames = composition.durationInFrames;
    fps = composition.fps;
    progress("rendering", PREPARE, { frame: 0, frames }, true);
    await renderMedia({
      serveUrl,
      composition,
      inputProps,
      chromiumOptions,
      codec: job.format === "webm" ? "vp8" : "h264",
      pixelFormat: "yuv420p",
      imageFormat: "jpeg",
      jpegQuality: 95,
      muted: true,
      overwrite: true,
      outputLocation: silent,
      logLevel: "error",
      onProgress: (p) => progress("rendering", PREPARE + p.progress * RENDER, { frame: p.renderedFrames, frames }),
      onBrowserLog: (log) => {
        if (log.type === "warning" && log.text.includes("[textures] failed to load") && warnings.length < 5) warnings.push("An image used in the project could not be loaded and is missing from the video.");
      },
    });
  };
  // The GPU first; software rendering when the machine (or its driver) cannot give the headless browser WebGL.
  const first = process.platform === "win32" ? "angle" : null;
  try {
    await renderWith(first);
  } catch (err) {
    if (!(err instanceof Error) || !err.message.includes(STAGE_START_ERROR)) throw err;
    warnings.push("The graphics card could not be used; the video was rendered in software.");
    await renderWith("swangle");
  }

  const total = frames / fps;
  const clips = mixPlan(project);
  const audible = clips.filter((clip) => existsSync(path.join(job.projectDir, clip.ref)));
  if (audible.length < clips.length) warnings.push(`${clips.length - audible.length} audio clip${clips.length - audible.length === 1 ? " is" : "s are"} missing on disk and silent in the video.`);
  progress("audio", PREPARE + RENDER, { frame: frames, frames }, true);
  if (audible.length === 0) {
    copyFileSync(silent, job.output);
  } else {
    if (!job.ffmpeg) throw new UserError("FFmpeg was not found, and it is needed to add the sound to the video. Install FFmpeg or set its path in Settings.");
    const files = audible.map((clip) => path.join(job.projectDir, clip.ref));
    const mux = (audioCodec: AudioCodec) =>
      runFfmpeg(job.ffmpeg!, muxArgs({ video: silent, files, clips: audible, total, output: job.output, format: job.format, audioCodec }), total, (p) => progress("audio", PREPARE + RENDER + p * (1 - PREPARE - RENDER), { frame: frames, frames }));
    if (job.format === "mp4") await mux("aac");
    else await mux("libopus").catch(() => mux("libvorbis")); // FFmpeg builds without Opus still have Vorbis
  }
  rmSync(job.workDir, { recursive: true, force: true });
  emit({ type: "done", output: job.output, width: job.width, height: job.height, fps, frames, duration: Math.round(total * 1000) / 1000, sizeBytes: statSync(job.output).size, audioClips: audible.length, warnings: [...new Set(warnings)] });
}

main()
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    // Remotion's errors carry stack traces and repeated hints; the first line says what happened.
    emit({ type: "error", message: err instanceof UserError ? message : message.split("\n")[0].slice(0, 600), detail: err instanceof Error ? (err.stack ?? "").slice(0, 4000) : "" });
    process.exit(1);
  });
