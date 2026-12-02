/**
 * Phase 4 browser check against running servers (web + API):
 *   npx tsx scripts/dev/e2e-export.ts <outDir> [webUrl] [apiUrl]
 * Makes a voiced story (built-in templates), exports it as MP4, checks the file
 * with ffprobe / ffmpeg, cancels a WebM export mid-render, retries it, and
 * walks through the export history. Needs FFmpeg on PATH.
 * If apiUrl is not the one the web app was built with, requests are rerouted to it.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const outDir = process.argv[2] ?? "e2e-output";
const base = process.argv[3] ?? "http://localhost:3000";
const apiBase = process.argv[4] ?? "http://127.0.0.1:8000";
const APP_API = "http://127.0.0.1:8000";
mkdirSync(outDir, { recursive: true });

type Job = { id: string; status: string; stage: string; progress: number; frames: number; attempts: number; error: string | null; export: Video | null };
type Video = { id: string; fileName: string; format: string; width: number; height: number; fps: number; duration: number; sizeBytes: number; url: string };

function probe(file: string) {
  const info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file]).toString());
  const video = info.streams.find((s: { codec_type: string }) => s.codec_type === "video");
  const audio = info.streams.find((s: { codec_type: string }) => s.codec_type === "audio");
  return { video, audio, duration: Number(info.format.duration) };
}

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true, args: ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"] });
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  if (apiBase !== APP_API) await context.route(`${APP_API}/**`, (route) => route.continue({ url: route.request().url().replace(APP_API, apiBase) }));
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  const failures: string[] = [];
  const check = (name: string, ok: boolean, detail = "") => {
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
    if (!ok) failures.push(name);
  };
  const shot = (name: string) => page.screenshot({ path: join(outDir, `${name}.png`) });
  const apiCall = async (path: string, method = "GET") => (await (await fetch(`${apiBase}/api/v1${path}`, { method })).json()).data;
  const jobs = async (projectId: string) => (await apiCall(`/render/jobs?projectId=${projectId}`)).jobs as Job[];
  const waitJob = async (projectId: string, id: string, done: (j: Job) => boolean, timeoutMs = 600000) => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const job = (await jobs(projectId)).find((j) => j.id === id)!;
      if (done(job)) return job;
      if (Date.now() > deadline) throw new Error(`job ${id} stayed ${job.status} (${job.stage} ${job.progress})`);
      await new Promise((r) => setTimeout(r, 250));
    }
  };
  let projectId = "";

  try {
    // A story with voices, from the built-in templates (no model needed).
    await page.goto(base, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Generate video with AI/ }).click();
    await page.getByTestId("ai-use-model").click();
    await page.getByTestId("ai-prompt").fill("A boy who wants to pass his exam");
    await page.getByTestId("ai-scenes").selectOption("3");
    await page.getByTestId("ai-generate").click();
    await page.getByTestId("ai-create").click();
    await page.waitForURL(/\/studio\//, { timeout: 400000 });
    await page.getByTestId("stage-overlay").waitFor({ timeout: 60000 });
    projectId = page.url().split("/studio/")[1];
    await page.waitForTimeout(2000);
    const doc = (await apiCall(`/projects/${projectId}`)).project as { name: string; fps: number; scenes: { duration: number; audio: { start: number; src: string }[] }[] };
    const expected = doc.scenes.reduce((sum, s) => sum + s.duration, 0);
    // Where the first sound should be heard: the clip's start plus the silence the voice file itself begins with.
    const firstClip = doc.scenes[0].audio[0];
    const firstEndOf = (file: string) => Number(/silence_end: ([\d.]+)/.exec(spawnSync("ffmpeg", ["-hide_banner", "-i", file, "-af", "silencedetect=noise=-40dB:d=0.2", "-f", "null", "-"]).stderr.toString())?.[1] ?? "NaN");
    const sourcePath = join(outDir, "first-voice.wav");
    writeFileSync(sourcePath, Buffer.from(await (await fetch(`${apiBase}/api/v1/projects/${projectId}/files/${firstClip.src}`)).arrayBuffer()));
    const firstSound = firstClip.start + firstEndOf(sourcePath);
    console.log(`project "${doc.name}": ${expected.toFixed(1)} s, ${doc.scenes.flatMap((s) => s.audio).length} voice clips`);

    // 1. Export MP4 at 480p and watch the progress.
    await page.getByTestId("export-open").click();
    await page.getByTestId("export-resolution").selectOption("480p");
    check("dialog starts with no exports", await page.getByText("This project has not been exported yet.").waitFor({ timeout: 10000 }).then(() => true, () => false));
    await page.getByTestId("export-start").click();
    await page.getByTestId("render-job").waitFor({ timeout: 20000 });
    const mp4Job = (await jobs(projectId))[0];
    const seen = new Set<string>();
    const percents: number[] = [];
    while ((await page.getByTestId("render-job").count()) > 0) {
      const label = (await page.getByTestId("render-label").first().textContent({ timeout: 2000 }).catch(() => "")) ?? "";
      const percent = Number(((await page.getByTestId("render-percent").first().textContent({ timeout: 500 }).catch(() => "")) ?? "").replace("%", ""));
      if (/Rendering frame/.test(label)) {
        if (!seen.has("rendering")) await shot("p4-01-rendering");
        seen.add("rendering");
      }
      if (/Preparing/.test(label)) seen.add("preparing");
      if (/sound/.test(label)) seen.add("audio");
      if (Number.isFinite(percent)) percents.push(percent);
      await page.waitForTimeout(150);
      if (percents.length > 4000) break;
    }
    const finished = await waitJob(projectId, mp4Job.id, (j) => j.status !== "queued" && j.status !== "running");
    check("MP4 export completed", finished.status === "completed", finished.error ?? `${finished.frames} frames`);
    check("progress was shown frame by frame", seen.has("rendering") && Math.max(...percents) > 50, [...seen].join(", ") + `, max ${Math.max(...percents)}%`);
    check("progress never went backwards", percents.every((p, i) => i === 0 || p >= percents[i - 1]));
    await page.getByTestId("render-export").first().waitFor({ timeout: 10000 });
    await shot("p4-02-exported");

    const video = finished.export!;
    const res = await fetch(`${apiBase}${video.url}?download=true`);
    const mp4Path = join(outDir, video.fileName);
    writeFileSync(mp4Path, Buffer.from(await res.arrayBuffer()));
    check("download link serves the file", res.status === 200 && res.headers.get("content-type") === "video/mp4" && (res.headers.get("content-disposition") ?? "").startsWith("attachment"));
    const mp4 = probe(mp4Path);
    check("MP4 is H.264 + AAC at 480x854", mp4.video?.codec_name === "h264" && mp4.audio?.codec_name === "aac" && mp4.video.width === 480 && mp4.video.height === 854, `${mp4.video?.codec_name}/${mp4.audio?.codec_name} ${mp4.video?.width}x${mp4.video?.height}`);
    const frames = Number(mp4.video.nb_frames);
    check("every frame is there", frames === Math.round(expected * doc.fps) && mp4.video.r_frame_rate === `${doc.fps}/1`, `${frames} frames at ${mp4.video.r_frame_rate}`);
    check("video and sound last as long as the project", Math.abs(mp4.duration - expected) < 0.08 && Math.abs(Number(mp4.audio.duration) - expected) < 0.08, `${mp4.duration} s vs ${expected} s`);
    const firstEnd = firstEndOf(mp4Path);
    check("the first voice is heard exactly where the timeline puts it", Math.abs(firstEnd - firstSound) < 0.05, `heard at ${firstEnd.toFixed(3)} s, expected ${firstSound.toFixed(3)} s`);
    // Frames differ over time (not a frozen or black video): compare two frames' checksums and brightness.
    const md5 = (t: number) => spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-ss", String(t), "-i", mp4Path, "-frames:v", "1", "-f", "md5", "-"]).stdout.toString();
    const stats = spawnSync("ffmpeg", ["-hide_banner", "-ss", "1", "-i", mp4Path, "-frames:v", "1", "-vf", "signalstats,metadata=print", "-f", "null", "-"]).stderr.toString();
    const brightness = Number(/YAVG=([\d.]+)/.exec(stats)?.[1] ?? "0");
    check("frames are drawn and change over time", md5(1) !== md5(expected - 1) && brightness > 40, `mean luma ${brightness}`);
    spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", mp4Path, "-vf", `select='eq(n,30)+eq(n,${Math.round(frames / 2)})+eq(n,${frames - 20})',scale=270:-1,tile=3x1`, "-frames:v", "1", join(outDir, "p4-frames.png")]);

    // 2. WebM at 720p: cancel while it renders, then retry.
    await page.getByTestId("export-format-webm").click();
    await page.getByTestId("export-resolution").selectOption("720p");
    await page.getByTestId("export-start").click();
    await page.getByTestId("render-cancel").waitFor({ timeout: 20000 });
    const webmJob = (await jobs(projectId)).find((j) => j.id !== mp4Job.id)!;
    await waitJob(projectId, webmJob.id, (j) => j.stage === "rendering" && j.progress > 0.15);
    await page.getByTestId("render-cancel").click();
    await page.locator("[data-testid='render-job'][data-status='cancelled']").waitFor({ timeout: 30000 });
    await shot("p4-03-cancelled");
    const cancelled = await waitJob(projectId, webmJob.id, (j) => j.status === "cancelled");
    check("cancel stops the render", cancelled.status === "cancelled" && cancelled.export === null);
    check("cancelled export left no video behind", ((await apiCall(`/render/exports?projectId=${projectId}`)).exports as Video[]).length === 1);
    await page.waitForTimeout(1500);
    await page.getByTestId("render-retry").click();
    const retried = await waitJob(projectId, webmJob.id, (j) => j.status === "completed" || j.status === "failed");
    check("retry renders it to the end", retried.status === "completed" && retried.attempts === 2, retried.error ?? "");
    const webmPath = join(outDir, retried.export?.fileName ?? "missing.webm");
    if (retried.export) writeFileSync(webmPath, Buffer.from(await (await fetch(`${apiBase}${retried.export.url}`)).arrayBuffer()));
    const webm = retried.export ? probe(webmPath) : null;
    check("WebM is VP8 + Opus at 720x1280", webm?.video?.codec_name === "vp8" && ["opus", "vorbis"].includes(webm?.audio?.codec_name) && webm.video.width === 720 && webm.video.height === 1280, `${webm?.video?.codec_name}/${webm?.audio?.codec_name}`);
    check("WebM lasts as long as the project", !!webm && Math.abs(webm.duration - expected) < 0.1, `${webm?.duration}`);

    // 3. History: in the dialog and on the Exports page; delete one.
    await page.waitForFunction(() => document.querySelectorAll("[data-testid='render-export']").length === 2, null, { timeout: 15000 });
    check("dialog lists both exports", (await page.getByTestId("render-export").count()) === 2);
    await page.goto(`${base}/exports`, { waitUntil: "networkidle" });
    await page.getByTestId("render-export").first().waitFor({ timeout: 15000 });
    const rows = page.getByTestId("render-export").filter({ hasText: doc.name });
    check("Exports page lists them with the project name", (await rows.count()) === 2);
    await shot("p4-04-exports-page");
    await rows.first().getByRole("button", { name: /^Delete/ }).click();
    await page.waitForFunction((n) => [...document.querySelectorAll("[data-testid='render-export']")].filter((e) => e.textContent?.includes(n)).length === 1, doc.name, { timeout: 10000 });
    const left = (await apiCall(`/render/exports?projectId=${projectId}`)).exports as Video[];
    check("deleting an export removes it", left.length === 1 && (await fetch(`${apiBase}${retried.export?.url}`)).status === 404, left.map((v) => v.format).join(","));
  } finally {
    // Leave no test project, job or video behind.
    if (projectId) {
      for (const job of (await apiCall(`/render/jobs?projectId=${projectId}`).catch(() => ({ jobs: [] }))).jobs as Job[]) {
        if (job.status === "queued" || job.status === "running") await apiCall(`/render/jobs/${job.id}/cancel`, "POST").catch(() => {});
      }
      await new Promise((r) => setTimeout(r, 1500));
      for (const job of (await apiCall(`/render/jobs?projectId=${projectId}`).catch(() => ({ jobs: [] }))).jobs as Job[]) await apiCall(`/render/jobs/${job.id}`, "DELETE").catch(() => {});
      for (const v of (await apiCall(`/render/exports?projectId=${projectId}`).catch(() => ({ exports: [] }))).exports as Video[]) await apiCall(`/render/exports/${v.id}`, "DELETE").catch(() => {});
      await apiCall(`/projects/${projectId}`, "DELETE").catch(() => {});
    }
    await browser.close();
  }
  if (failures.length) console.log(`FAILED CHECKS: ${failures.join(", ")}`);
  console.log(problems.length ? `PROBLEMS (${problems.length}):\n` + [...new Set(problems)].join("\n") : "no console errors");
  if (failures.length) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
