// Writes data/shorts/<short>/shots.json for the QA script and the sound stage: shots, planned flash and crossfades.
//   npx tsx scripts/shorts/shots.mts lake
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const short = process.argv[2];
const story = await import(`../../apps/shorts/src/videos/${short}/story.ts`);
const xfade = Object.entries(story.XFADE as Record<string, number>).map(([id, n]) => { const a = story.SHOTS[Number(id) - 1].a; return [a, a + n]; });
const out = path.resolve(import.meta.dirname, "../../data/shorts", short);
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, "shots.json"), JSON.stringify({ fps: story.FPS, total: story.TOTAL, shots: story.SHOTS.map((s: { id: number; a: number; b: number; light: string }) => ({ id: s.id, a: s.a, b: s.b, light: s.light })), flash: [story.FLASH_AT, story.FLASH_AT + 4], xfade, kicks: story.KICKS.map((k: { f: number }) => k.f), planned: [...story.KICKS.map((k: { f: number }) => [k.f, k.f + 7]), ...Object.values(story.CAMS as Record<string, { f: number; cut?: boolean }[]>).flatMap((keys) => keys.slice(1).filter((k) => k.cut).map((k) => [k.f, k.f + 1]))],
  glides: Object.values(story.CAMS as Record<string, { f: number; cut?: boolean }[]>).flatMap((keys) => keys.slice(1).filter((k) => !k.cut).map((k) => k.f)),
  cuts: story.SHOTS.slice(1).map((s: { a: number }) => s.a), sfx: story.SFX ?? [], music: story.MUSIC ?? [] }, null, 1));
console.log("shots.json", story.SHOTS.length, "shots,", story.TOTAL, "frames");
