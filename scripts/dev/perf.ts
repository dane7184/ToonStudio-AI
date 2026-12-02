/**
 * In-browser performance check against running servers (web + API):
 *   npx tsx scripts/dev/perf.ts [webUrl] [apiUrl] [scenes=6]
 * Builds a voiced template story, then measures main-thread work (script, style,
 * layout, from the browser's own counters) per frame of playback and per step of
 * three editing drags. GPU time is not included, so the numbers compare across
 * machines and before / after a change. The test project is deleted afterwards.
 */
import { chromium, type CDPSession, type Page } from "playwright-core";

const base = process.argv[2] ?? "http://localhost:3000";
const apiBase = process.argv[3] ?? "http://127.0.0.1:8000";
const scenes = process.argv[4] ?? "6";
const APP_API = "http://127.0.0.1:8000";

async function cpu(cdp: CDPSession): Promise<{ script: number; layout: number; total: number }> {
  const { metrics } = await cdp.send("Performance.getMetrics");
  const get = (name: string) => (metrics.find((m) => m.name === name)?.value ?? 0) * 1000;
  return { script: get("ScriptDuration"), layout: get("LayoutDuration") + get("RecalcStyleDuration"), total: get("TaskDuration") };
}

async function measure(label: string, cdp: CDPSession, units: number, unit: string, run: () => Promise<void>): Promise<void> {
  const before = await cpu(cdp);
  await run();
  const after = await cpu(cdp);
  const per = (key: "script" | "layout" | "total") => ((after[key] - before[key]) / units).toFixed(2).padStart(7);
  console.log(`${label.padEnd(46)} script ${per("script")} ms  style+layout ${per("layout")} ms  all main-thread ${per("total")} ms   per ${unit}`);
}

async function drag(page: Page, from: { x: number; y: number }, dx: number, steps: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + (dx * i) / steps, from.y);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null)))); // one step per frame, like a real drag
  }
  await page.mouse.up();
}

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true, args: ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"] });
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  if (apiBase !== APP_API) await context.route(`${APP_API}/**`, (route) => route.continue({ url: route.request().url().replace(APP_API, apiBase) }));
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  let projectId = "";
  try {
    await page.goto(base, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Generate video with AI/ }).click();
    await page.getByTestId("ai-use-model").click();
    await page.getByTestId("ai-prompt").fill("A girl and her teacher learn to share in the library");
    await page.getByTestId("ai-scenes").selectOption(scenes);
    await page.getByTestId("ai-generate").click();
    await page.getByTestId("ai-create").click();
    await page.waitForURL(/\/studio\//, { timeout: 600000 });
    await page.getByTestId("stage-overlay").waitFor({ timeout: 60000 });
    projectId = page.url().split("/studio/")[1];
    await page.waitForTimeout(3000);
    const doc = (await (await fetch(`${apiBase}/api/v1/projects/${projectId}`)).json()).data.project;
    const cues = doc.scenes.flatMap((s: { audio: { mouthCues: unknown[] | null }[] }) => s.audio).reduce((n: number, a: { mouthCues: unknown[] | null }) => n + (a.mouthCues?.length ?? 0), 0);
    console.log(`story: ${doc.scenes.length} scenes, ${JSON.stringify(doc).length >> 10} KB document, ${cues} mouth cues\n`);

    // Playback of the first 4 seconds.
    await measure("playback", cdp, 4 * 60, "frame (60 Hz)", async () => {
      await page.keyboard.press("Space");
      await page.waitForTimeout(4000);
      await page.keyboard.press("Space");
    });
    await page.waitForTimeout(500);

    // Scrubbing the playhead along the ruler.
    const ruler = (await page.getByTestId("timeline-ruler").boundingBox())!;
    await measure("scrub the playhead", cdp, 120, "step", () => drag(page, { x: ruler.x + 10, y: ruler.y + 10 }, 400, 120));

    // Moving a clip on the timeline (a document edit per step).
    const bar = (await page.locator("[data-testid^='bar-']").first().boundingBox())!;
    await measure("drag an object's bar on the timeline", cdp, 120, "step", () => drag(page, { x: bar.x + bar.width / 2, y: bar.y + bar.height / 2 }, 60, 120));

    // Moving a voice clip.
    const clip = (await page.getByTestId("segment-audio").first().boundingBox())!;
    await measure("drag a voice clip on the timeline", cdp, 120, "step", () => drag(page, { x: clip.x + clip.width / 2, y: clip.y + clip.height / 2 }, 40, 120));

    // Dragging a character on the stage.
    const stage = (await page.getByTestId("stage-overlay").boundingBox())!;
    await measure("drag a character on the stage", cdp, 120, "step", () => drag(page, { x: stage.x + stage.width / 2, y: stage.y + stage.height * 0.7 }, 60, 120));

    if (process.env.PROFILE) {
      // Where the time of a stage drag goes: self time per function, from the sampling profiler.
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
      await cdp.send("Profiler.start");
      await drag(page, { x: stage.x + stage.width / 2 + 60, y: stage.y + stage.height * 0.7 }, -60, 120);
      const { profile } = await cdp.send("Profiler.stop");
      const self = new Map<number, number>();
      profile.samples?.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (profile.timeDeltas?.[i] ?? 0)));
      const byFunction = new Map<string, number>();
      for (const node of profile.nodes) {
        const f = node.callFrame;
        const name = `${f.functionName || "(anonymous)"}  ${f.url.split("/").slice(-2).join("/").split("?")[0]}:${f.lineNumber + 1}`;
        byFunction.set(name, (byFunction.get(name) ?? 0) + (self.get(node.id) ?? 0) / 1000);
      }
      console.log("");
      console.log("top self time during a 120-step stage drag (ms):");
      for (const [name, ms] of [...byFunction].sort((a, b) => b[1] - a[1]).slice(0, 28)) console.log(`${ms.toFixed(0).padStart(6)}  ${name}`);
    }
  } finally {
    if (projectId) await fetch(`${apiBase}/api/v1/projects/${projectId}`, { method: "DELETE" });
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
