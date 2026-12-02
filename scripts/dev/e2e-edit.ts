/**
 * Phase 5 browser check against running servers (web + API):
 *   npx tsx scripts/dev/e2e-edit.ts <outDir> [webUrl] [apiUrl]
 * Presets (motion, outfit, camera, scene template, text), the clip inspector,
 * copy / paste, snapping, the scene strip, version history and a full backup
 * and restore. The backup step reads every project on the machine but restores
 * with "keep mine" and without settings, so nothing that exists is changed.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const outDir = process.argv[2] ?? "e2e-output";
const base = process.argv[3] ?? "http://localhost:3000";
const apiBase = process.argv[4] ?? "http://127.0.0.1:8000";
const APP_API = "http://127.0.0.1:8000";
mkdirSync(outDir, { recursive: true });

type Kf = { t: number; opacity?: number; x?: number };
type Obj = { id: string; type: string; name: string; characterId?: string; keyframes: Kf[]; customization?: Record<string, string>; animations?: { id: string; clip: string; start: number; duration: number; speed: number }[]; background?: string | null; text?: string };
type Doc = { name: string; fps: number; scenes: { id: string; name: string; duration: number; camera: { t: number; zoom: number }[]; objects: Obj[] }[] };

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true, args: ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, acceptDownloads: true });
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
  let projectId = "";
  /** Save, then read the document from disk. */
  const saved = async (): Promise<Doc> => {
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => document.querySelector("[data-testid='save-status']")?.textContent?.includes("Saved"), null, { timeout: 15000 });
    await page.waitForTimeout(300);
    return (await apiCall(`/projects/${projectId}`)).project as Doc;
  };
  const readout = async () => {
    const [m, s] = ((await page.getByTestId("time-readout").textContent()) ?? "0:0").split(":");
    return Number(m) * 60 + Number(s);
  };
  const rail = (name: string) => page.locator("nav[aria-label='Asset panels'] button", { hasText: name }).click();
  const selectRow = (name: string) => page.getByTestId("timeline-scroll").getByText(name, { exact: true }).first().click();
  const find = (doc: Doc, scene: number, name: string) => doc.scenes[scene].objects.find((o) => o.name === name)!;

  try {
    await page.goto(base, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Sample story" }).first().click();
    await page.waitForURL(/\/studio\//, { timeout: 60000 });
    await page.getByTestId("stage-overlay").waitFor({ timeout: 60000 });
    projectId = page.url().split("/studio/")[1];
    await page.waitForTimeout(1500);
    const start = await saved();
    const ruler = (await page.getByTestId("timeline-ruler").boundingBox())!;
    const PPS = 72;

    // --- presets on a character -------------------------------------------------
    await selectRow("Teacher");
    await page.getByTestId("motion-enter").selectOption("fade-in");
    await page.getByTestId("motion-exit").selectOption("slide-out-left");
    await page.getByTestId("outfit-preset").selectOption("formal");
    let doc = await saved();
    const teacher = find(doc, 0, "Teacher");
    check("entrance and exit presets wrote keyframes", teacher.keyframes.length === 4 && teacher.keyframes[0].opacity === 0 && teacher.keyframes[3].x === -0.3, JSON.stringify(teacher.keyframes.map((k) => k.t)));
    check("outfit preset recoloured the character", teacher.customization?.top === "#2b2f3d" && teacher.customization?.bottom === "#23262f");
    check("the outfit menu shows what is worn", (await page.getByTestId("outfit-preset").inputValue()) === "formal");
    await shot("p5-01-motion-outfit");
    await page.getByTestId("motion-clear").click();
    check("motion can be cleared", find(await saved(), 0, "Teacher").keyframes.length === 0);

    // The same character type appears in another scene: give it the same look.
    await selectRow("Schoolboy");
    await page.getByTestId("outfit-preset").selectOption("sporty");
    await page.getByTestId("look-everywhere").click();
    doc = await saved();
    const boys = doc.scenes.flatMap((s) => s.objects.filter((o) => o.characterId === "schoolboy"));
    check("look applied to the same character in other scenes", boys.length === 2 && boys.every((b) => b.customization?.top === "#e5484d"), `${boys.length} schoolboys`);

    // --- clip inspector, copy / paste, snapping ---------------------------------
    const firstClip = page.getByTestId("segment-anim").first();
    await firstClip.click();
    await page.getByTestId("clip-inspector").waitFor({ timeout: 5000 });
    const speed = page.getByTestId("clip-inspector").locator("input[type=range]").first();
    await speed.fill("2");
    await shot("p5-02-clip-inspector");
    doc = await saved();
    const boyClips = () => find(doc, 0, "Schoolboy").animations!;
    check("clip inspector changes the clip's speed", boyClips().some((a) => a.speed === 2), (await page.getByTestId("clip-speed").textContent()) ?? "");
    check("the clip shows its speed on the timeline", ((await firstClip.textContent()) ?? "").includes("2x"));

    const before = boyClips().length;
    await page.keyboard.press("Control+c");
    await page.mouse.click(ruler.x + 0.5 * PPS, ruler.y + 10);
    await page.keyboard.press("Control+v");
    doc = await saved();
    const pasted = boyClips().find((a) => Math.abs(a.start - 0.5) < 0.02);
    check("a copied clip is pasted at the playhead", boyClips().length === before + 1 && !!pasted && pasted.speed === 2, boyClips().map((a) => a.start).join(", "));
    await page.keyboard.press("Control+z");
    doc = await saved();
    check("one undo removes the pasted clip", boyClips().length === before);

    // Snapping: put the playhead off the grid, drag a clip's start edge to within a few pixels of it.
    await page.mouse.click(ruler.x + 150, ruler.y + 10);
    const playhead = await readout();
    const target = (await firstClip.boundingBox())!;
    const dragEdge = async (toX: number, alt = false) => {
      const box = (await firstClip.boundingBox())!;
      await page.mouse.move(box.x + 2, box.y + box.height / 2);
      await page.mouse.down();
      if (alt) await page.keyboard.down("Alt");
      await page.mouse.move(toX + 10, box.y + box.height / 2, { steps: 4 });
      await page.mouse.move(toX, box.y + box.height / 2, { steps: 3 });
      const guide = await page.getByTestId("snap-guide").isVisible();
      await page.mouse.up();
      if (alt) await page.keyboard.up("Alt");
      return guide;
    };
    const guideShown = await dragEdge(ruler.x + 150 + 5);
    doc = await saved();
    const snappedStart = boyClips()[0].start;
    check("a dragged edge snaps to the playhead", Math.abs(snappedStart - playhead) < 0.006 && guideShown, `clip starts at ${snappedStart}, playhead at ${playhead}, guide ${guideShown}`);
    await dragEdge(ruler.x + 150 + 5 + 30);
    const guideWithAlt = await dragEdge(ruler.x + 150 + 5, true);
    doc = await saved();
    check("holding Alt switches snapping off", Math.abs(boyClips()[0].start - playhead) > 0.02 && !guideWithAlt, `clip starts at ${boyClips()[0].start}`);
    void target;

    // Copy an object into another scene.
    check("the inspector closes when its clip is gone", !(await page.getByTestId("clip-inspector").isVisible()));
    await selectRow("Teacher");
    await page.keyboard.press("Control+c");
    await page.getByTestId("scene-strip-item").nth(1).click();
    await page.waitForTimeout(400);
    await page.keyboard.press("Control+v");
    doc = await saved();
    const copy = doc.scenes[1].objects.find((o) => o.characterId === "teacher");
    check("an object is pasted into another scene with a new id", !!copy && copy.id !== find(doc, 0, "Teacher").id && copy.customization?.top === "#2b2f3d", `${doc.scenes[1].objects.length} objects in scene 2`);

    // --- scene strip, frame stepping, camera, templates, text -------------------
    const strip = page.getByTestId("scene-strip-item");
    check("scene strip shows every scene", (await strip.count()) === 3);
    const item = (await strip.nth(1).boundingBox())!;
    await page.mouse.move(item.x + item.width - 2, item.y + item.height / 2);
    await page.mouse.down();
    await page.mouse.move(item.x + item.width + 60, item.y + item.height / 2, { steps: 6 });
    await page.mouse.up();
    doc = await saved();
    check("dragging a scene's edge in the strip changes its length", doc.scenes[1].duration > start.scenes[1].duration + 0.4, `${start.scenes[1].duration} s -> ${doc.scenes[1].duration} s`);

    await page.keyboard.press("Escape");
    await page.mouse.click(ruler.x + 1 * PPS, ruler.y + 10);
    const t0 = await readout();
    await page.keyboard.press(".");
    await page.keyboard.press(".");
    await page.keyboard.press(",");
    check("comma and period step one frame", Math.abs((await readout()) - (t0 + 1 / doc.fps)) < 0.011, `${t0} -> ${await readout()}`);

    await page.getByTestId("camera-preset").selectOption("push-in");
    doc = await saved();
    check("camera preset wrote a camera move", doc.scenes[1].camera.length === 2 && doc.scenes[1].camera[1].zoom === 1.6, JSON.stringify(doc.scenes[1].camera.map((k) => k.zoom)));

    await rail("Scenes");
    await page.getByTestId("add-scene").click();
    await page.getByRole("menuitem", { name: /Dialogue/ }).click();
    await page.waitForTimeout(500);
    doc = await saved();
    const added = doc.scenes[2];
    check("scene template added a dialogue scene after the active one", doc.scenes.length === 4 && added.name === "Dialogue" && added.objects.filter((o) => o.type === "character").length === 2 && added.objects.filter((o) => o.type === "text").length === 2, doc.scenes.map((s) => s.name).join(" | "));
    check("the template reuses the scene's cast", added.objects.some((o) => o.characterId === "schoolboy"), added.objects.map((o) => o.characterId ?? o.type).join(","));
    await shot("p5-03-template-scene");

    await rail("Text");
    await page.getByTestId("text-preset-name-tag").click();
    doc = await saved();
    check("text preset added a name tag with a background", doc.scenes[2].objects.some((o) => o.name === "Name tag" && o.background === "#7c5cff"));

    // --- version history ---------------------------------------------------------
    await page.getByTestId("versions-open").click();
    await page.getByTestId("version-keep").click();
    await page.getByTestId("version").first().waitFor({ timeout: 10000 });
    await page.keyboard.press("Escape");
    await rail("Scenes");
    await page.getByTestId("add-scene").click();
    await page.getByRole("menuitem", { name: /End card/ }).click();
    await page.waitForTimeout(400);
    check("a scene was added after keeping a version", (await saved()).scenes.length === 5);
    await page.getByTestId("versions-open").click();
    await page.getByTestId("version").first().waitFor({ timeout: 10000 });
    await shot("p5-04-versions");
    const kept = page.getByTestId("version").filter({ hasText: "Backup" }).first();
    check("kept version is listed with its contents", ((await kept.textContent()) ?? "").includes("4 scenes"), ((await kept.textContent()) ?? "").replace(/\s+/g, " ").slice(0, 90));
    await kept.getByTestId("version-restore").click();
    await page.waitForFunction(() => document.querySelectorAll("[data-testid='scene-strip-item']").length === 4, null, { timeout: 15000 });
    doc = (await apiCall(`/projects/${projectId}`)).project as Doc;
    check("restoring a version brings back that state", doc.scenes.length === 4 && doc.scenes[2].name === "Dialogue");
    const versions = (await apiCall(`/projects/${projectId}/versions`)).versions as { reason: string; sceneCount: number }[];
    check("what was replaced is kept as a version", versions[0].reason === "before-restore" && versions[0].sceneCount === 5, versions.map((v) => `${v.reason}:${v.sceneCount}`).join(" "));

    // --- full backup and restore -------------------------------------------------
    await page.goto(`${base}/settings`, { waitUntil: "networkidle" });
    await page.getByTestId("backup-section").waitFor({ timeout: 20000 });
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 120000 }), page.getByTestId("backup-download").click()]);
    const backupPath = join(outDir, "backup.zip");
    await download.saveAs(backupPath);
    check("backup downloads as a zip", download.suggestedFilename().startsWith("toonstudio-backup-") && download.suggestedFilename().endsWith(".zip"), download.suggestedFilename());
    const others = ((await apiCall("/projects")) as { id: string }[]).length - 1;
    await apiCall(`/projects/${projectId}`, "DELETE");
    check("the project is gone before the restore", (await fetch(`${apiBase}/api/v1/projects/${projectId}`)).status === 404);
    await page.getByText("Also restore settings").locator("input").uncheck();
    await page.getByTestId("restore-file").setInputFiles(backupPath);
    await page.getByTestId("restore-report").waitFor({ timeout: 120000 });
    const reportText = ((await page.getByTestId("restore-report").textContent()) ?? "").replace(/\s+/g, " ");
    await shot("p5-05-restore");
    check("restore reports what it did", reportText.includes(`Restored 1 project: "${doc.name}"`) && (others === 0 || reportText.includes(`Left ${others} existing project`)), reportText.slice(0, 160));
    const back = (await apiCall(`/projects/${projectId}`))?.project as Doc | undefined;
    check("the deleted project is back, as it was", !!back && back.scenes.length === 4 && back.scenes[2].name === "Dialogue");
    check("its version history came back too", ((await apiCall(`/projects/${projectId}/versions`)).versions as unknown[]).length >= 2);
    await page.goto(`${base}/studio/${projectId}`, { waitUntil: "networkidle" });
    await page.getByTestId("stage-overlay").waitFor({ timeout: 60000 });
    check("the restored project opens in the editor", (await page.getByTestId("scene-strip-item").count()) === 4);
  } finally {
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
