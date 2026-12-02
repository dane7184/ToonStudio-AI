/**
 * Phase 3 browser check against running servers (web + API):
 *   npx tsx scripts/dev/e2e-story.ts <outDir> [webUrl] [apiUrl] [expectedSource]
 * Drives prompt -> story -> video from the dashboard, then adds scenes from the
 * studio's AI panel. Works with a real Ollama, with scripts/dev/fake-ollama.mjs,
 * or with neither (the built-in templates); pass "ollama" or "template" as the
 * last argument to insist on who writes the first story.
 * If apiUrl is not the one the web app was built with, requests are rerouted to it.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const outDir = process.argv[2] ?? "e2e-output";
const base = process.argv[3] ?? "http://localhost:3000";
const apiBase = process.argv[4] ?? "http://127.0.0.1:8000";
const expected = process.argv[5];
const APP_API = "http://127.0.0.1:8000";
mkdirSync(outDir, { recursive: true });

type Clip = { src: string; start: number; duration: number; characterObjectId: string | null; mouthCues: unknown[] | null };
type SceneDoc = { id: string; name: string; duration: number; backgroundId: string; objects: { id: string; type: string; style?: string; targetId?: string | null }[]; audio: Clip[] };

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
  const apiGet = async (path: string) => (await (await fetch(`${apiBase}/api/v1${path}`)).json()).data;
  const projectDoc = async (id: string) => (await apiGet(`/projects/${id}`)).project as { name: string; aspectRatio: string; scenes: SceneDoc[] };
  let projectId = "";

  try {
    const status = await apiGet("/ai/status");
    console.log(`AI status: reachable=${status.reachable} model=${status.model} installed=${status.modelInstalled}`);

    await page.goto(base, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Generate video with AI/ }).click();
    await page.getByTestId("ai-status").waitFor();
    await page.waitForFunction(() => !document.querySelector("[data-testid='ai-status']")?.textContent?.startsWith("Checking"), null, { timeout: 10000 });
    const statusText = (await page.getByTestId("ai-status").textContent()) ?? "";
    check("dialog says what will write the story", status.reachable && status.modelInstalled ? statusText.includes(status.model) : /template/.test(statusText), statusText.slice(0, 90));

    // 1. Prompt -> story.
    await page.getByTestId("ai-prompt").fill("A shy girl who learns to read aloud in class");
    await page.getByTestId("ai-scenes").selectOption("3");
    await page.getByTestId("ai-generate").click();
    await page.getByTestId("ai-story").waitFor({ timeout: 400000 });
    const source = await page.getByTestId("ai-source").getAttribute("data-source");
    const sourceText = ((await page.getByTestId("ai-source").textContent()) ?? "").trim();
    check("story written and its source shown", source === "ollama" || source === "template", sourceText.slice(0, 140));
    if (expected) check(`story came from ${expected}`, source === expected, `${source}`);
    check("review lists three scenes", (await page.getByTestId("ai-story").locator("li").count()) === 3);
    await shot("p3-01-story-review");

    // 2. Story -> video: project, voices, lip-sync, studio.
    await page.getByTestId("ai-create").click();
    await page.getByTestId("ai-progress").waitFor({ timeout: 10000 });
    await shot("p3-02-progress");
    await page.waitForURL(/\/studio\//, { timeout: 400000 });
    await page.getByTestId("stage-overlay").waitFor({ timeout: 60000 });
    projectId = page.url().split("/studio/")[1];
    await page.waitForTimeout(2500);
    const toast = ((await page.locator("[data-sonner-toast]").first().textContent().catch(() => "")) ?? "").trim();
    console.log(`voices: ${toast || "(no message)"}`);

    const doc = await projectDoc(projectId);
    check("project saved with three scenes", doc.scenes.length === 3, doc.name);
    check("every scene has a background, a character and spoken text", doc.scenes.every((s) => s.backgroundId && s.objects.some((o) => o.type === "character") && s.objects.some((o) => o.type === "text" && o.style !== "title")));
    const clips = doc.scenes.flatMap((s) => s.audio);
    const bubbles = doc.scenes.flatMap((s) => s.objects.filter((o) => o.style === "speech"));
    const spoken = clips.filter((c) => c.characterObjectId);
    check("each speech bubble has a voice clip", spoken.length === bubbles.length && bubbles.length > 0, `${spoken.length} clips, ${bubbles.length} bubbles`);
    check("voice clips carry mouth cues", spoken.every((c) => (c.mouthCues?.length ?? 0) > 1));
    check("clips fit inside their scenes and do not overlap", doc.scenes.every((s) => s.audio.every((c, i, all) => c.start + c.duration <= s.duration && (i === 0 || c.start >= all[i - 1].start + all[i - 1].duration))));
    const report = await apiGet(`/projects/${projectId}/assets/validate`);
    check("every voice file exists on disk", report.missing.length === 0, JSON.stringify(report).slice(0, 120));
    check("timeline shows the voice clips of the first scene", (await page.getByTestId("segment-audio").count()) === doc.scenes[0].audio.length, `${await page.getByTestId("segment-audio").count()}`);

    // Playback runs through the first line.
    await page.keyboard.press("Space");
    await page.waitForTimeout(2200);
    const during = (await page.getByTestId("time-readout").textContent()) ?? "";
    await shot("p3-03-studio-playing");
    await page.keyboard.press("Space");
    const seconds = Number(during.split(":")[1]);
    check("the generated video plays", seconds > 1.5 && seconds < 3, during);

    // 3. Studio AI panel: add scenes to the open project.
    await page.getByRole("button", { name: "AI", exact: true }).click();
    await page.getByTestId("ai-panel-prompt").fill("Years later she teaches her own class");
    await page.getByTestId("ai-panel-write").click();
    await page.getByTestId("ai-panel-add").waitFor({ timeout: 400000 });
    await shot("p3-04-ai-panel");
    await page.getByTestId("ai-panel-add").click();
    await page.getByTestId("ai-panel-add").waitFor({ state: "detached", timeout: 400000 });
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(2500);
    const grown = await projectDoc(projectId);
    check("AI panel added three scenes", grown.scenes.length === 6, `${grown.scenes.length} scenes`);
    check("scene ids stay unique", new Set(grown.scenes.map((s) => s.id)).size === grown.scenes.length);
    check("added scenes have voices too", grown.scenes.slice(3).every((s) => s.audio.length > 0));
    check("still nothing missing on disk", (await apiGet(`/projects/${projectId}/assets/validate`)).missing.length === 0);
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "Scenes", exact: true }).click();
    await shot("p3-05-after-undo");
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(2500);
    check("one undo removes the added scenes", (await projectDoc(projectId)).scenes.length === 3);

    // Reload: the generated project passes the editor's full validation again.
    await page.reload({ waitUntil: "networkidle" });
    await page.getByTestId("stage-overlay").waitFor({ timeout: 60000 });
    check("project reopens after a reload", (await page.getByTestId("segment-audio").count()) > 0);

    // 4. Templates on request: same idea twice gives the same story.
    const template = async () => (await (await fetch(`${apiBase}/api/v1/ai/story`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: "A boy who wants to pass his exam", sceneCount: 5, mode: "template" }) })).json()).data;
    const [a, b] = [await template(), await template()];
    check("template mode is deterministic", a.source === "template" && JSON.stringify(a.story) === JSON.stringify(b.story) && a.story.scenes.length === 5, a.story.title);
  } finally {
    // Leave no test project behind.
    if (projectId) await fetch(`${apiBase}/api/v1/projects/${projectId}`, { method: "DELETE" });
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
