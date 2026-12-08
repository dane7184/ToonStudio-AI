// Render test stills of a short.
//   node scripts/shorts/stills.mjs <Composition> <outPrefix> <frame,frame,...> [scale=0.5] ['{"post":{"ink":false}}']
// Bundles once, renders on the GPU through ANGLE. Remotion's temp files go to SHORTS_TMP (default D:/remotion-tmp)
// because the system drive is nearly full.
import fs from "node:fs";
import path from "node:path";
const TMP = process.env.SHORTS_TMP || "D:/remotion-tmp";
fs.mkdirSync(TMP, { recursive: true });
process.env.TEMP = process.env.TMP = TMP;
const { bundle } = await import("@remotion/bundler");
const { ensureBrowser, renderStill, selectComposition } = await import("@remotion/renderer");

const [id, prefix, frames, scale = "0.5", props = "{}"] = process.argv.slice(2);
if (!id || !prefix || !frames) { console.error("usage: stills.mjs <Composition> <outPrefix> <frames> [scale] [inputProps json]"); process.exit(2); }
const inputProps = JSON.parse(props);
const ROOT = path.resolve(import.meta.dirname, "../..");
fs.mkdirSync(path.dirname(path.resolve(prefix)), { recursive: true });
await ensureBrowser();
const chromiumOptions = { gl: process.env.SHORTS_GL || "angle" };
let t0 = Date.now();
const serveUrl = await bundle({ entryPoint: path.join(ROOT, "apps/shorts/src/index.ts"), outDir: path.join(TMP, "shorts-bundle") });
console.log("bundle", ((Date.now() - t0) / 1000).toFixed(1) + "s");
const composition = await selectComposition({ serveUrl, id, inputProps, chromiumOptions, logLevel: "error" });
const onBrowserLog = (l) => { if (process.env.SHORTS_LOG || l.type === "error" || l.type === "warning") console.log(`[${l.type}]`, l.text.slice(0, 300)); };
for (const f of frames.split(",").map(Number)) {
  t0 = Date.now();
  await renderStill({ composition, serveUrl, frame: f, output: `${prefix}${f}.jpg`, imageFormat: "jpeg", jpegQuality: 90, scale: Number(scale), inputProps, chromiumOptions, timeoutInMilliseconds: 180000, onBrowserLog, logLevel: "error" });
  console.log("still", f, ((Date.now() - t0) / 1000).toFixed(1) + "s");
}
