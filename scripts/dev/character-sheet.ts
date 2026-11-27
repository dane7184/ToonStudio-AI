/**
 * Dev tool: renders every character in a set of poses with the SVG reference
 * renderer and screenshots the sheet. Usage:
 *   npx tsx scripts/dev/character-sheet.ts <out.png> [clipA,clipB,...] [time]
 */
import { writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { CLIPS, renderCharacterSvg } from "@toonstudio/animation-engine";
import { CHARACTERS } from "@toonstudio/character-assets";

const out = process.argv[2] ?? "character-sheet.png";
const clips = (process.argv[3] ?? "standing").split(",");
const time = Number(process.argv[4] ?? "0.4");

let html = `<html><body style="margin:0;background:#e9e6f2;font:12px sans-serif"><div style="display:grid;grid-template-columns:repeat(${CHARACTERS.length},210px);gap:4px;padding:8px">`;
for (const clip of clips) {
  for (const rig of CHARACTERS) {
    const [clipId, extra] = clip.split(":");
    const svg = renderCharacterSvg(rig, {
      height: 300,
      padding: 60,
      input: {
        baseClip: CLIPS[clipId] ? clipId : "standing",
        time,
        baseExpression: extra && !extra.startsWith("hair") && !extra.startsWith("v") ? extra : "neutral",
        hairStyle: extra?.startsWith("hair") ? rig.hairStyles[Number(extra.slice(4))]?.id : undefined,
        viseme: extra?.startsWith("v") ? (extra.slice(1) as "A") : null,
      },
    });
    html += `<div style="background:#fff;border-radius:6px;text-align:center"><div>${rig.id} / ${clip}</div>${svg}</div>`;
  }
}
html += "</div></body></html>";

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: CHARACTERS.length * 214 + 20, height: 400 } });
await page.setContent(html);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
writeFileSync(out.replace(/\.png$/, ".html"), html);
console.log("wrote", out);
}
void main();
