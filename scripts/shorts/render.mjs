// Stage "render": Remotion renders the picture (silent), then FFmpeg muxes the mixed audio.
//   node scripts/shorts/render.mjs <short> <Composition> [--scale 0.5] [--crf 16] [--audio data/shorts/<short>/mix.wav] [--out file.mp4]
// The default is the 1440x2560 final (scale 1440/1080 exactly, so both sides stay whole pixels); --scale 0.5 is a quick preview. Remotion's temp files go to SHORTS_TMP
// (default D:/remotion-tmp) because the system drive is nearly full. Also writes shots.json for the QA script.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
const TMP = process.env.SHORTS_TMP || "D:/remotion-tmp";
fs.mkdirSync(TMP, { recursive: true });
process.env.TEMP = process.env.TMP = TMP;
const { bundle } = await import("@remotion/bundler");
const { ensureBrowser, renderMedia, selectComposition } = await import("@remotion/renderer");

const [short, id, ...rest] = process.argv.slice(2);
const opt = (name, def) => { const i = rest.indexOf("--" + name); return i >= 0 ? rest[i + 1] : def; };
if (!short || !id) { console.error("usage: render.mjs <short> <Composition> [--scale n] [--crf n] [--audio wav] [--out mp4]"); process.exit(2); }
const ROOT = path.resolve(import.meta.dirname, "../..");
const dir = path.join(ROOT, "data/shorts", short), scale = opt("scale") ? Number(opt("scale")) : 1440 / 1080, crf = Number(opt("crf", "16"));
const tag = scale >= 1.3 ? "2k" : scale >= 1 ? "1080" : "preview";
const silent = path.join(dir, `video_${tag}.mp4`), out = path.resolve(opt("out", path.join(dir, `${short}_${tag}.mp4`))), audio = path.resolve(opt("audio", path.join(dir, "mix.wav")));
fs.mkdirSync(dir, { recursive: true });
await ensureBrowser();
const chromiumOptions = { gl: process.env.SHORTS_GL || "angle" };
const serveUrl = await bundle({ entryPoint: path.join(ROOT, "apps/shorts/src/index.ts"), outDir: path.join(TMP, "shorts-bundle") });
const composition = await selectComposition({ serveUrl, id, chromiumOptions, logLevel: "error" });
const t0 = Date.now(); let last = 0;
await renderMedia({
  serveUrl, composition, codec: "h264", crf, pixelFormat: "yuv420p", imageFormat: "jpeg", jpegQuality: 95, scale, muted: true, overwrite: true,
  outputLocation: silent, chromiumOptions, logLevel: "error", concurrency: Number(opt("concurrency", "2")), timeoutInMilliseconds: 240000,
  onProgress: (p) => { if (Date.now() - last > 15000) { last = Date.now(); console.log(`frame ${p.renderedFrames}/${composition.durationInFrames}  ${((Date.now() - t0) / 1000).toFixed(0)} s`); } },
});
console.log(`picture: ${silent}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
if (fs.existsSync(audio)) {
  // Remotion's own audio track is silent, so the picture comes from input 0 and the sound from input 1.
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", silent, "-i", audio, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-shortest", "-movflags", "+faststart", out], { stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
  console.log("final:", out);
} else console.log(`no audio at ${audio}: the silent picture was left as it is`);
