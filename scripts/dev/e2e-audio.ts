/**
 * Phase 2 browser check against running servers (web + API):
 *   npx tsx scripts/dev/e2e-audio.ts <outDir> [webUrl] [apiUrl]
 * Uses Chromium's fake microphone, so no real audio hardware is needed.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const outDir = process.argv[2] ?? "e2e-output";
const base = process.argv[3] ?? "http://localhost:3000";
const apiBase = process.argv[4] ?? "http://127.0.0.1:8000";
const APP_API = "http://127.0.0.1:8000";
mkdirSync(outDir, { recursive: true });

/** One second of a 440 Hz tone as a 16-bit mono WAV. */
function toneWav(seconds = 1, rate = 22050): Buffer {
  const n = Math.floor(seconds * rate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2);
  return buf;
}

async function main() {
  const browser = await chromium.launch({
    channel: "msedge",
    headless: true,
    args: ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
  });
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, permissions: ["microphone"] });
  // The app calls the API on port 8000; a different API given on the command line is reached by rerouting.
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
  const audioSegs = () => page.getByTestId("segment-audio").count();
  const apiGet = async (path: string) => (await (await fetch(`${apiBase}/api/v1${path}`)).json()).data;

  await page.goto(base, { waitUntil: "networkidle" });
  check("dashboard uses disk storage", await page.getByText("Saved on this computer").isVisible());

  // Mode C: animate from audio.
  await page.getByRole("button", { name: /Animate from audio/ }).click();
  await page.getByRole("button", { name: "Young Woman", exact: true }).click();
  await page.getByRole("button", { name: "Open studio" }).click();
  await page.waitForURL(/\/studio\//, { timeout: 60000 });
  await page.getByTestId("stage-overlay").waitFor({ timeout: 60000 });
  const projectId = page.url().split("/studio/")[1];
  await page.waitForTimeout(1500);
  check("studio opens on the Audio panel", await page.getByRole("button", { name: "Generate speech" }).isVisible());
  check("project exists on disk via API", (await apiGet(`/projects/${projectId}`))?.project?.id === projectId);

  // Text to speech + automatic lip-sync.
  await page.getByLabel("Speaker").selectOption({ label: "Young Woman" });
  await page.getByLabel("Text to speak").fill("Hello! One day I will become a successful developer.");
  await page.getByRole("button", { name: "Generate speech" }).click();
  await page.getByTestId("segment-audio").first().waitFor({ timeout: 120000 });
  check("speech clip added to the timeline", (await audioSegs()) === 1);
  const toast = page.locator("[data-sonner-toast]").filter({ hasText: /Lip-sync/ });
  await toast.first().waitFor({ timeout: 10000 }).catch(() => {});
  const toastText = (await toast.first().textContent().catch(() => "")) ?? "";
  check("lip-sync came from Rhubarb", /Rhubarb\)/.test(toastText) && /mouth cues/.test(toastText), toastText.trim().slice(0, 90));

  // Upload a sound effect.
  const wavPath = join(outDir, "tone.wav");
  writeFileSync(wavPath, toneWav());
  await page.getByLabel("Upload sound effect").setInputFiles(wavPath);
  await page.waitForFunction(() => document.querySelectorAll("[data-testid='segment-audio']").length === 2, null, { timeout: 60000 });
  check("uploaded sound effect added", (await audioSegs()) === 2);

  // Record from the (fake) microphone.
  await page.getByRole("button", { name: "Start recording" }).click();
  await page.waitForTimeout(1800);
  check("recording indicator shown", await page.getByRole("button", { name: /Stop and add to scene/ }).isVisible());
  await page.getByRole("button", { name: /Stop and add to scene/ }).click();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid='segment-audio']").length === 3, null, { timeout: 120000 });
  check("microphone recording added", (await audioSegs()) === 3);
  await page.waitForTimeout(1200);
  await shot("p2-01-audio-panel");

  // Playback follows the audio clock and stays in real time.
  const ruler = (await page.getByTestId("timeline-ruler").boundingBox())!;
  await page.mouse.click(ruler.x + 1, ruler.y + 10);
  await page.keyboard.press("Space");
  await page.waitForTimeout(2000);
  const during = await page.getByTestId("time-readout").textContent();
  await shot("p2-02-speaking");
  await page.keyboard.press("Space");
  const seconds = Number((during ?? "0:0").split(":")[1]);
  check("playback advances in real time with audio", seconds > 1.5 && seconds < 2.6, `${during}`);

  // Saved document has the clips, cues and files.
  await page.keyboard.press("Control+s");
  await page.waitForTimeout(2500);
  const saved = (await apiGet(`/projects/${projectId}`)).project;
  const clips = saved.scenes[0].audio as { kind: string; src: string; mouthCues: unknown[] | null; characterObjectId: string | null; duration: number }[];
  check("project.json has three audio clips", clips.length === 3, clips.map((c) => c.kind).join(","));
  const voice = clips.find((c) => c.mouthCues && c.mouthCues.length > 8);
  check("speech clip stores mouth cues and its speaker", !!voice && !!voice.characterObjectId, `${voice?.mouthCues?.length} cues`);
  check("scene grew to fit the audio", saved.scenes[0].duration >= Math.max(...clips.map((c) => c.duration)));
  const report = await apiGet(`/projects/${projectId}/assets/validate`);
  check("every referenced file exists on disk", report.missing.length === 0, JSON.stringify(report));
  check("all references are relative", clips.every((c) => /^audio\/[\w.-]+\.wav$/.test(c.src)));

  // Reload: audio is still there and decodes (waveform + playback).
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("stage-overlay").waitFor({ timeout: 60000 });
  await page.waitForTimeout(1500);
  check("clips survive a reload", (await audioSegs()) === 3);

  // Settings page: live health checks.
  await page.goto(`${base}/settings`, { waitUntil: "networkidle" });
  await page.getByText("Rhubarb Lip Sync", { exact: true }).waitFor({ timeout: 20000 });
  check("settings shows dependency checks", (await page.getByText(/voice\(s\)/).count()) === 1 && (await page.getByText(/ffmpeg version/).count()) === 1);
  await shot("p2-03-settings");

  await page.goto(base, { waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  await shot("p2-04-dashboard");

  // Leave no test project behind.
  await fetch(`${apiBase}/api/v1/projects/${projectId}`, { method: "DELETE" });
  await browser.close();
  if (failures.length) console.log(`FAILED CHECKS: ${failures.join(", ")}`);
  console.log(problems.length ? `PROBLEMS (${problems.length}):\n` + [...new Set(problems)].join("\n") : "no console errors");
  if (failures.length) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
