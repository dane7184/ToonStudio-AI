/**
 * Dev smoke run against a running dev server:
 *   npx tsx scripts/dev/smoke.ts <outDir> [baseUrl] [apiUrl]
 * Opens the dashboard, creates the sample story, exercises the studio and
 * writes screenshots. Prints every console error / page error it sees.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const outDir = process.argv[2] ?? "smoke-out";
const base = process.argv[3] ?? "http://localhost:3210";
const apiBase = process.argv[4] ?? "http://127.0.0.1:8000";
const APP_API = "http://127.0.0.1:8000";
mkdirSync(outDir, { recursive: true });

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true, args: ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  // The app calls the API on port 8000; a different API given on the command line is reached by rerouting.
  if (apiBase !== APP_API) await page.route(`${APP_API}/**`, (route) => route.continue({ url: route.request().url().replace(APP_API, apiBase) }));
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  const shot = (name: string) => page.screenshot({ path: join(outDir, `${name}.png`) });

  await page.goto(base, { waitUntil: "networkidle" });
  await shot("01-dashboard");

  await page.getByRole("button", { name: "Sample story" }).first().click();
  await page.waitForURL(/\/studio\//, { timeout: 60000 });
  await page.getByTestId("stage-overlay").waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500);
  await shot("02-studio");

  // Seek by clicking the ruler at ~4.5s, then select the schoolboy on stage.
  const ruler = page.getByTestId("timeline-ruler");
  const rb = (await ruler.boundingBox())!;
  await page.mouse.click(rb.x + 4.5 * 72, rb.y + 10);
  await page.waitForTimeout(600);
  const overlay = (await page.getByTestId("stage-overlay").boundingBox())!;
  await page.mouse.click(overlay.x + overlay.width * 0.72, overlay.y + overlay.height * 0.78);
  await page.waitForTimeout(500);
  await shot("03-selected");
  console.log("time readout:", await page.getByTestId("time-readout").textContent());
  console.log("selection visible:", await page.getByTestId("selection-box").isVisible());

  // Drag the selected character left.
  await page.mouse.move(overlay.x + overlay.width * 0.72, overlay.y + overlay.height * 0.78);
  await page.mouse.down();
  await page.mouse.move(overlay.x + overlay.width * 0.5, overlay.y + overlay.height * 0.8, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await shot("04-dragged");
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(300);

  // Play for two seconds.
  await page.keyboard.press("Space");
  await page.waitForTimeout(2000);
  await shot("05-playing");
  await page.keyboard.press("Space");
  console.log("time after play:", await page.getByTestId("time-readout").textContent());

  // --- Editing checks -----------------------------------------------------
  const failures: string[] = [];
  const check = (name: string, ok: boolean, detail = "") => {
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
    if (!ok) failures.push(name);
  };
  const segs = () => page.getByTestId("segment-anim").count();
  const bars = () => page.locator("[data-testid^='bar-']").count();
  const seekTo = async (seconds: number) => {
    const box = (await page.getByTestId("timeline-ruler").boundingBox())!;
    await page.mouse.click(box.x + seconds * 72, box.y + 10);
    await page.waitForTimeout(250);
  };

  await seekTo(1);
  const ov = (await page.getByTestId("stage-overlay").boundingBox())!;
  await page.mouse.click(ov.x + ov.width * 0.72, ov.y + ov.height * 0.8);
  await page.waitForTimeout(300);
  check("select character on stage", await page.getByTestId("selection-box").isVisible());

  await page.locator("nav[aria-label='Asset panels'] button", { hasText: "Animations" }).click();
  await page.waitForTimeout(500);
  const segsBefore = await segs();
  await page.locator("button", { hasText: "Dancing" }).first().click();
  await page.waitForTimeout(400);
  check("add animation clip at playhead", (await segs()) === segsBefore + 1, `${segsBefore} -> ${await segs()}`);

  // Select the new clip (it starts at 1s), move the playhead inside it and split.
  const ruler2 = (await page.getByTestId("timeline-ruler").boundingBox())!;
  const all = page.getByTestId("segment-anim");
  let target = -1;
  for (let i = 0; i < (await all.count()); i++) {
    const b = await all.nth(i).boundingBox();
    if (b && Math.abs(b.x - (ruler2.x + 72)) < 3 && (await all.nth(i).textContent())?.includes("Dancing")) target = i;
  }
  check("new clip is on the timeline at 1s", target >= 0);
  if (target >= 0) {
    await all.nth(target).scrollIntoViewIfNeeded();
    const b = (await all.nth(target).boundingBox())!;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await seekTo(2);
    await page.keyboard.press("s");
    await page.waitForTimeout(300);
    check("split clip at playhead", (await segs()) === segsBefore + 2, `${await segs()}`);
    await page.keyboard.press("Delete");
    await page.waitForTimeout(300);
    check("delete selected clip", (await segs()) === segsBefore + 1, `${await segs()}`);
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    check("undo restores the timeline", (await segs()) === segsBefore, `${await segs()}`);
  }

  // Trim a clip by dragging its right edge: the clip gets shorter.
  const first = page.getByTestId("segment-anim").first();
  await first.scrollIntoViewIfNeeded();
  const fb = (await first.boundingBox())!;
  await page.mouse.move(fb.x + fb.width - 2, fb.y + fb.height / 2);
  await page.mouse.down();
  await page.mouse.move(fb.x + fb.width - 40, fb.y + fb.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const fb2 = (await first.boundingBox())!;
  check("trim clip by dragging its edge", fb2.width < fb.width - 20, `${Math.round(fb.width)} -> ${Math.round(fb2.width)}px`);

  // Duplicate, keyframe, context menu.
  await page.mouse.click(ov.x + ov.width * 0.72, ov.y + ov.height * 0.8);
  const barsBefore = await bars();
  await page.keyboard.press("Control+d");
  await page.waitForTimeout(300);
  check("duplicate object", (await bars()) === barsBefore + 1, `${barsBefore} -> ${await bars()}`);
  await page.keyboard.press("k");
  await page.waitForTimeout(300);
  check("add keyframe", (await page.getByRole("button", { name: /^Keyframe at/ }).count()) >= 1);
  await page.mouse.click(ov.x + ov.width * 0.3, ov.y + ov.height * 0.75, { button: "right" });
  await page.waitForTimeout(400);
  check("context menu opens", await page.getByRole("menuitem", { name: /Bring to front/ }).isVisible());
  await shot("06b-context-menu");
  await page.keyboard.press("Escape");

  // Add a scene, then confirm everything survives a reload.
  await page.locator("nav[aria-label='Asset panels'] button", { hasText: "Scenes" }).click();
  await page.getByRole("button", { name: "Add scene" }).click();
  await page.getByRole("menuitem").first().click(); // "Add scene" is a menu of templates; the first one is the blank scene
  await page.waitForTimeout(300);
  await page.keyboard.press("Control+s");
  await page.waitForTimeout(2500);
  check("saved", ((await page.getByTestId("save-status").textContent()) ?? "").includes("Saved"));
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("stage-overlay").waitFor({ timeout: 60000 });
  await page.locator("nav[aria-label='Asset panels'] button", { hasText: "Scenes" }).click();
  await page.waitForTimeout(800);
  check("reload keeps the added scene", (await page.getByTestId("scene-strip-item").count()) === 4, `${await page.getByTestId("scene-strip-item").count()} scenes`);
  check("reload keeps the duplicated object", (await bars()) === barsBefore + 1, `${await bars()}`);
  await shot("06c-after-reload");

  // Panels.
  for (const name of ["Animations", "Expressions", "Backgrounds", "Props", "Text", "Scenes"]) {
    await page.locator("nav[aria-label='Asset panels'] button", { hasText: name }).click();
    await page.waitForTimeout(700);
    await shot(`06-panel-${name.toLowerCase()}`);
  }

  // Preview dialog.
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await page.waitForTimeout(3000);
  await shot("07-preview");
  await page.keyboard.press("Escape");

  await page.waitForTimeout(2500);
  console.log("save status:", (await page.getByTestId("save-status").textContent())?.trim());
  await page.goto(base, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await shot("08-dashboard-after");
  await page.goto(`${base}/assets`, { waitUntil: "networkidle" });
  await shot("09-assets");
  await page.goto(`${base}/settings`, { waitUntil: "networkidle" });
  await shot("10-settings");

  await browser.close();
  if (failures.length) console.log(`FAILED CHECKS: ${failures.join(", ")}`);
  console.log(problems.length ? `PROBLEMS (${problems.length}):\n` + [...new Set(problems)].join("\n") : "no console errors");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
