/**
 * Micro-benchmarks for the hot paths of the editor (no browser needed):
 *   npx tsx --tsconfig apps/web/tsconfig.json scripts/dev/bench.ts
 * Prints the mean time per call. Use it before and after a performance change.
 */
import { characterInputFor, characterRootMatrix, evaluateCharacter, isObjectVisible, locate, mergePalette, objectTransformAt, projectDuration, stageSize, visibleParts } from "@toonstudio/animation-engine";
import { getCharacter } from "@toonstudio/character-assets";
import { audioClipSchema, type Project } from "@toonstudio/scene-schema";
import { createSampleStory } from "../../apps/web/features/editor/sample-story";
import { audioChanged } from "../../apps/web/lib/audio/audio-engine";
import { useEditor } from "../../apps/web/stores/editor-store";

function bench(name: string, fn: () => void, runs = 2000): number {
  for (let i = 0; i < Math.min(200, runs); i++) fn(); // warm up
  const t0 = performance.now();
  for (let i = 0; i < runs; i++) fn();
  const us = ((performance.now() - t0) / runs) * 1000;
  console.log(`${name.padEnd(58)} ${us.toFixed(1).padStart(9)} µs`);
  return us;
}

/** The engine work behind one drawn frame: every visible character posed, parts selected. */
function frameWork(project: Project, time: number): number {
  const stage = stageSize(project);
  const loc = locate(project, time);
  const scene = project.scenes[loc.sceneIndex];
  let parts = 0;
  for (const obj of scene.objects) {
    if (!isObjectVisible(obj, loc.localTime, scene.duration)) continue;
    const tr = objectTransformAt(obj, loc.localTime);
    if (obj.type !== "character") continue;
    const rig = getCharacter(obj.characterId)!;
    const frame = evaluateCharacter(rig, characterInputFor(scene, obj, loc.localTime), characterRootMatrix(obj, tr, rig, stage));
    mergePalette(rig.palette, obj.customization);
    for (const part of visibleParts(rig, frame.slots)) parts += part.id.length > 0 ? 1 : 0;
  }
  return parts;
}

const story = createSampleStory();
const total = projectDuration(story);
let f = 0;
bench("engine: one frame of the sample story (2 characters)", () => void frameWork(story, ((f++ * 1) / 30) % total));

// A voiced story: 8 scenes x 4 voice clips, each with ~12 mouth cues per second for 4 s.
const voiced = createSampleStory();
voiced.scenes = Array.from({ length: 8 }, (_, i) => ({ ...structuredClone(voiced.scenes[i % 3]), id: `scene-${i}` }));
for (const scene of voiced.scenes) {
  scene.audio = Array.from({ length: 4 }, (_, j) =>
    audioClipSchema.parse({ id: `a${j}`, kind: "voice", name: "line", src: `audio/a${j}.wav`, start: j * 1.5, duration: 1.4, mouthCues: Array.from({ length: 48 }, (_, k) => ({ start: k / 12, end: (k + 1) / 12, value: "ABCDEFGHX"[k % 9] })) }),
  );
}
const moved = { ...voiced, scenes: voiced.scenes.map((sc, i) => (i === 0 ? { ...sc, objects: [...sc.objects] } : sc)) }; // an edit that leaves the sound alone
bench("audio: detect soundtrack changes after an edit (voiced story)", () => void audioChanged(voiced, moved), 5000);
bench("audio: the same check done with JSON.stringify (old)", () => void JSON.stringify([voiced.audio, voiced.scenes.map((sc) => [sc.duration, sc.audio])]), 2000);

useEditor.getState().load(voiced);
const id = voiced.scenes[0].objects[0].id;
let x = 0;
bench("store: one drag step (mutateObject) on the voiced story", () => useEditor.getState().mutateObject(id, (o) => void (o.x = 0.3 + (x++ % 100) / 1000), { history: false }), 3000);
console.log(`document size: ${(JSON.stringify(voiced).length / 1024).toFixed(0)} KB`);
