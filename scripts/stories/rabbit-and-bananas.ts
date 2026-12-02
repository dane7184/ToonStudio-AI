/**
 * Builds the folktale "The Rabbit and Grandma's Bananas" as a ToonStudio project (16:9, three scenes):
 *   1. the rabbit pretends to be dead on the road,
 *   2. he eats the bananas in the basket on the old woman's head,
 *   3. he jumps out and runs into the bushes.
 * It uses the built-in Grandma and Rabbit, the Country Road background and the banana props, has
 * every line spoken by the local text-to-speech, and stores the project through the API. Running it again rebuilds the same project.
 *
 *   npx tsx scripts/stories/rabbit-and-bananas.ts [apiUrl]
 */
import { ASSET_CATALOG, getCharacter } from "@toonstudio/character-assets";
import { parseProject, validateReferences, SCHEMA_VERSION } from "@toonstudio/scene-schema";

const API = `${process.argv[2] ?? "http://127.0.0.1:8000"}/api/v1`;
const PROJECT_ID = "proj-rabbit-bananas";
const H = 1080;
const r2 = (n: number) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------------- API ----

async function call<T>(method: string, path: string, body?: unknown, form?: FormData): Promise<T> {
  const res = await fetch(API + path, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: form ?? (body ? JSON.stringify(body) : undefined) });
  const json = (await res.json().catch(() => null)) as { success: boolean; data: T; error?: { message: string; details?: unknown } } | null;
  if (!res.ok || !json?.success) throw new Error(`${method} ${path} -> ${res.status} ${json?.error?.message ?? ""} ${JSON.stringify(json?.error?.details ?? "")}`);
  return json.data;
}

interface Spoken {
  ref: string;
  duration: number;
  cues: { start: number; end: number; value: string }[] | null;
  text: string;
}
async function speak(text: string, voiceId: string, speed: number): Promise<Spoken> {
  const d = await call<{ ref: string; duration: number; lipSync?: { cues: Spoken["cues"]; provider: string } }>("POST", "/audio/text-to-speech", { projectId: PROJECT_ID, text, voiceId, speed, lipSync: true });
  return { ref: d.ref, duration: d.duration, cues: d.lipSync?.cues ?? null, text };
}

// -------------------------------------------------------------------- scenes ----

const LINEAR = "none";
type Key = { t: number; x?: number; y?: number; scale?: number; rotation?: number; opacity?: number; ease?: string };
/** Keyframes that move in a straight line at constant speed. */
const linear = (keys: Key[]): Key[] => keys.map((k) => ({ ...k, t: r2(k.t), ease: LINEAR }));

/** Where things sit, as fractions of the stage. */
const ROAD_Y = 0.875;
const GRANDMA_SCALE = 1.15;
const HEAD_Y = ROAD_Y - 0.4 * GRANDMA_SCALE * (getCharacter("grandma")!.height / 440) + 0.02; // where the basket rests
const BASKET_SCALE = 1;
const BASKET_H = 160 / H; // the basket is 240 x 160
const RABBIT_IN_BASKET = { scale: 0.6, dy: -0.004 };
/** Lying in the basket he is turned on his side: his feet go this far left of its middle so that he lies across it. */
const LYING_DX = -0.05;
/** ...and he lies on top of the bananas, not down inside the basket (the basket is drawn in front of him). */
const LYING_Y = 0.85;
const NARRATOR = "en_US-ryan-medium";
const AMY = "en_US-amy-medium";

async function main() {
  const now = new Date().toISOString();
  const blank = { schemaVersion: SCHEMA_VERSION, id: PROJECT_ID, name: "The Rabbit and Grandma's Bananas", aspectRatio: "16:9", fps: 30, scenes: [{ id: "s1", name: "Scene 1", duration: 3 }], audio: [], createdAt: now, updatedAt: now };
  const exists = await fetch(`${API}/projects/${PROJECT_ID}`).then((r) => r.ok);
  if (!exists) await call("POST", "/projects", { project: parseOrThrow(blank) });

  console.log("recording the voices");
  const say = {
    n1: await speak("One hot afternoon, a clever rabbit saw an old woman coming down the road, with a basket of ripe bananas on her head.", NARRATOR, 1),
    r1: await speak("Mmm, bananas! I have an idea.", AMY, 1.25),
    n2: await speak("So he lay down in the middle of the road, and pretended to be dead.", NARRATOR, 1),
    g1: await speak("Oh! A rabbit on the road! I will take it home for dinner.", AMY, 0.9),
    n3: await speak("She put the rabbit in her basket and walked on. But the rabbit was not dead at all!", NARRATOR, 1),
    r2: await speak("Yum! One banana. Two bananas. Three bananas!", AMY, 1.25),
    n4: await speak("He ate every banana, one by one, and the old woman never noticed.", NARRATOR, 1),
    n5: await speak("When the basket was empty, the rabbit jumped out and ran into the bushes.", NARRATOR, 1),
    g2: await speak("My bananas! They are all gone! Oh, that naughty rabbit!", AMY, 0.9),
    r3: await speak("Thank you for the bananas, Grandma!", AMY, 1.25),
    n6: await speak("And that is how the clever rabbit got his lunch.", NARRATOR, 1),
  };

  const rabbitLook = { skin: "#fbf8f4", hair: "#f6b3c1", top: "#f2793a", bottom: "#3d8bfd" };
  const grandma = (patch: Record<string, unknown>) => ({ id: "grandma", type: "character", name: "Grandma", characterId: "grandma", scale: GRANDMA_SCALE, z: 1, voiceId: AMY, voiceSpeed: 0.9, ...patch });
  const rabbit = (patch: Record<string, unknown>) => ({ id: "rabbit", type: "character", name: "Rabbit", characterId: "rabbit", z: 2, customization: rabbitLook, voiceId: AMY, voiceSpeed: 1.25, ...patch });
  const prop = (id: string, name: string, propId: string, patch: Record<string, unknown>) => ({ id, type: "prop", name, propId, ...patch });
  const voice = (id: string, s: Spoken, start: number, speaker: string | null) => ({ id, kind: "voice", name: s.text.slice(0, 60), src: s.ref, track: speaker ? 1 : 0, start: r2(start), duration: s.duration, sourceDuration: s.duration, characterObjectId: speaker, text: s.text, mouthCues: speaker ? s.cues : null });
  const subtitle = (id: string, s: Spoken, start: number, patch: Record<string, unknown> = {}) => ({ id, type: "text", name: "Narration", style: "subtitle", text: s.text, x: 0.5, y: 0.93, fontSize: 40, maxWidth: 0.86, animation: "fade", z: 30, start: r2(start), end: r2(start + s.duration + 0.3), ...patch });
  const bubble = (id: string, s: Spoken, start: number, speaker: string, patch: Record<string, unknown>) => ({ id, type: "text", name: `${speaker} says`, style: "speech", text: s.text, fontSize: 38, maxWidth: 0.3, animation: "pop", targetId: speaker, z: 25, start: r2(start), end: r2(start + s.duration + 0.3), ...patch });
  const anim = (id: string, clip: string, start: number, duration: number, speed = 1) => ({ id, clip, start: r2(start), duration: r2(duration), speed, loop: true });
  const face = (id: string, expression: string, start: number, duration: number) => ({ id, expression, start: r2(start), duration: r2(duration) });

  // ---- Scene 1: the rabbit pretends to be dead on the road ----
  const s1 = (() => {
    const tN1 = 2.9; // after the title
    const tR1 = tN1 + say.n1.duration + 0.4;
    const tDown = tR1 + say.r1.duration + 0.3; // the rabbit lies down
    const tN2 = tDown + 0.2;
    const tArrive = tN2 + say.n2.duration + 0.6; // grandma reaches the rabbit
    const tG1 = tArrive + 0.5;
    const tPick = tG1 + say.g1.duration + 0.3; // she picks him up
    const tIn = tPick + 0.9; // he is in the basket
    const duration = r2(tIn + 2.2);
    const rabbitX = 0.6;
    const stopX = 0.44;
    const walkIn = linear([{ t: tN1 + 2.5, x: -0.14 }, { t: tArrive, x: stopX }, { t: tIn + 0.4, x: stopX }, { t: duration, x: stopX + 0.2 }]);
    const lying = { rotation: 90 };
    return {
      id: "s1",
      name: "ឈុតទី ១ · ទន្សាយធ្វើពុតជាដេកស្លាប់តាមផ្លូវ",
      description: "The rabbit pretends to be dead on the road.",
      narration: `${say.n1.text} ${say.n2.text}`,
      duration,
      backgroundId: "country-road",
      backgroundColor: "#7cc7ee",
      transition: { type: "none", duration: 0.5 },
      camera: [{ t: 0, x: 0.5, y: 0.5, zoom: 1 }, { t: duration, x: 0.52, y: 0.52, zoom: 1.08, ease: LINEAR }],
      objects: [
        grandma({
          x: -0.14, y: ROAD_Y, keyframes: walkIn,
          animations: [anim("g-walk", "walking", tN1 + 2.5, tArrive - tN1 - 2.5), anim("g-shock", "surprised", tArrive, 0.9), anim("g-talk", "talking", tG1, say.g1.duration), anim("g-point", "pointing", tG1 + say.g1.duration, tPick - tG1 - say.g1.duration + 0.4), anim("g-leave", "walking", tIn + 0.4, duration - tIn - 0.4)],
          expressions: [face("g-e1", "surprised", tArrive, tG1 - tArrive + 1.2), face("g-e2", "happy", tG1 + 1.2, duration - tG1 - 1.2)],
        }),
        rabbit({
          x: rabbitX, y: ROAD_Y, scale: 1,
          keyframes: [
            { t: r2(tDown), x: rabbitX, y: ROAD_Y, rotation: 0, scale: 1 },
            { t: r2(tDown + 0.5), x: rabbitX - 0.06, y: ROAD_Y + 0.02, ...lying, scale: 1 },
            { t: r2(tPick), x: rabbitX - 0.06, y: ROAD_Y + 0.02, ...lying, scale: 1 },
            { t: r2(tPick + 0.45), x: stopX + 0.04, y: HEAD_Y - 0.2, ...lying, scale: 0.75 },
            { t: r2(tIn), x: stopX + LYING_DX, y: HEAD_Y - BASKET_H * LYING_Y, ...lying, scale: 0.6 },
            ...linear([{ t: tIn + 0.4, x: stopX + LYING_DX }, { t: duration, x: stopX + 0.2 + LYING_DX }]),
          ],
          animations: [anim("r-think", "thinking", tN1 + 1, tR1 - tN1 - 1), anim("r-talk", "talking", tR1, say.r1.duration)],
          expressions: [face("r-e0", "thinking", tN1 + 1, tR1 - tN1 - 1), face("r-e1", "happy", tR1, tDown - tR1), face("r-e2", "sleepy", tDown + 0.3, tArrive - tDown - 1.5), face("r-peek", "happy", tArrive - 1.2, 0.7), face("r-e3", "sleepy", tArrive - 0.5, duration - tArrive + 0.5)],
        }),
        prop("basket", "Basket of bananas", "banana-basket", { x: -0.14, y: HEAD_Y, scale: BASKET_SCALE, z: 3, keyframes: walkIn }),
        { id: "title", type: "text", name: "Title", style: "title", text: "ទន្សាយ និង ចេករបស់យាយ", x: 0.5, y: 0.2, fontSize: 96, maxWidth: 0.9, animation: "pop", z: 40, end: 2.6 },
        { id: "title-en", type: "text", name: "Title (English)", style: "plain", text: "The Rabbit and Grandma's Bananas", background: "#2b2440", x: 0.5, y: 0.35, fontSize: 44, maxWidth: 0.9, animation: "fade", z: 40, start: 0.3, end: 2.6 },
        subtitle("sub-n1", say.n1, tN1),
        bubble("say-r1", say.r1, tR1, "rabbit", { x: 0.78, y: 0.42 }),
        subtitle("sub-n2", say.n2, tN2),
        bubble("say-g1", say.g1, tG1, "grandma", { x: 0.2, y: 0.26 }),
      ],
      audio: [voice("a-n1", say.n1, tN1, null), voice("a-r1", say.r1, tR1, "rabbit"), voice("a-n2", say.n2, tN2, null), voice("a-g1", say.g1, tG1, "grandma")],
    };
  })();

  // ---- Scene 2: close-up, the rabbit eats the bananas on her head ----
  const s2 = (() => {
    const ZOOM = 1.5;
    const tN3 = 1;
    const tUp = tN3 + say.n3.duration - 1.4; // "...not dead at all!": he sits up
    const tR2 = tN3 + say.n3.duration + 0.4;
    const tN4 = tR2 + say.r2.duration + 0.5;
    const duration = r2(tN4 + say.n4.duration + 1.2);
    const tHalf = tR2 + say.r2.duration * 0.55;
    const tEmpty = tN4 + say.n4.duration * 0.6;
    const camY = 0.42;
    const x0 = 0.37;
    const x1 = 0.63;
    /** Where grandma is at time t (she walks at a steady pace for the whole scene). */
    const at = (t: number) => x0 + ((x1 - x0) * t) / duration;
    const follow = (dx: number): Key[] => linear([{ t: 0, x: x0 + dx }, { t: duration, x: x1 + dx }]);
    const basket = (id: string, name: string, src: string, start: number, end: number | null) => prop(id, name, src, { x: x0, y: HEAD_Y, scale: BASKET_SCALE, z: 3, keyframes: follow(0), start: r2(start), end: end === null ? null : r2(end) });
    const inBasketY = HEAD_Y + RABBIT_IN_BASKET.dy;
    return {
      id: "s2",
      name: "ឈុតទី ២ · ទន្សាយលួចស៊ីចេកលើក្បាលយាយចាស់",
      description: "The rabbit eats the bananas in the basket on the old woman's head.",
      narration: `${say.n3.text} ${say.n4.text}`,
      duration,
      backgroundId: "country-road",
      backgroundColor: "#7cc7ee",
      transition: { type: "fade", duration: 0.6 },
      camera: [{ t: 0, x: x0, y: camY, zoom: ZOOM }, { t: duration, x: x1, y: camY, zoom: ZOOM, ease: LINEAR }],
      objects: [
        grandma({ x: x0, y: ROAD_Y, keyframes: follow(0), animation: "walking", expression: "happy" }),
        rabbit({
          x: x0, y: inBasketY, scale: RABBIT_IN_BASKET.scale,
          keyframes: [
            { t: 0, x: x0 + LYING_DX, y: HEAD_Y - BASKET_H * LYING_Y, rotation: 90, ease: LINEAR },
            { t: r2(tUp), x: at(tUp) + LYING_DX, y: HEAD_Y - BASKET_H * LYING_Y, rotation: 90, ease: LINEAR },
            { t: r2(tUp + 0.45), x: at(tUp + 0.45), y: inBasketY, rotation: 0, ease: LINEAR },
            { t: duration, x: x1, y: inBasketY, rotation: 0, ease: LINEAR },
          ],
          animation: "eating",
          animations: [anim("r-wake", "surprised", tUp, 0.7), anim("r-laugh", "laughing", duration - 1.6, 1.6)],
          expression: "happy",
          expressions: [face("r-s", "sleepy", 0, tUp)],
        }),
        basket("basket-full", "Basket of bananas", "banana-basket", 0, tHalf),
        basket("basket-half", "Basket, half eaten", "banana-basket-half", tHalf, tEmpty),
        basket("basket-peels", "Basket of peels", "basket-peels", tEmpty, null),
        prop("banana", "Banana", "banana", { x: x0, y: 0.3, scale: 1, z: 4, holderId: "rabbit", holderHand: "right", start: r2(tUp + 0.6), end: r2(tEmpty + 0.8) }),
        subtitle("sub-n3", say.n3, tN3, { y: camY + 0.285, fontSize: 28, maxWidth: 0.56, keyframes: follow(0) }),
        bubble("say-r2", say.r2, tR2, "rabbit", { x: x0 + 0.2, y: camY - 0.2, fontSize: 26, maxWidth: 0.2, keyframes: follow(0.2) }),
        subtitle("sub-n4", say.n4, tN4, { y: camY + 0.285, fontSize: 28, maxWidth: 0.56, keyframes: follow(0) }),
      ],
      audio: [voice("a-n3", say.n3, tN3, null), voice("a-r2", say.r2, tR2, "rabbit"), voice("a-n4", say.n4, tN4, null)],
    };
  })();

  // ---- Scene 3: the rabbit jumps out, grandma finds the peels ----
  const s3 = (() => {
    const gx = 0.34;
    const tN5 = 1;
    const tJump = tN5 + say.n5.duration * 0.45;
    const tLand = tJump + 0.85;
    const tHide = tLand + 1.1;
    const tG2 = Math.max(tN5 + say.n5.duration + 0.4, tHide + 0.2);
    const tR3 = tG2 + say.g2.duration + 0.5;
    const tN6 = tR3 + say.r3.duration + 0.5;
    const tEnd = tN6 + say.n6.duration + 0.4;
    const duration = r2(tEnd + 2.4);
    const bushX = 0.87;
    const inBasketY = HEAD_Y + RABBIT_IN_BASKET.dy;
    return {
      id: "s3",
      name: "ឈុតទី ៣ · ទន្សាយលោតរត់ ហើយយាយចាស់ភ្ញាក់ផ្អើល",
      description: "The rabbit jumps out and the old woman is shocked.",
      narration: `${say.n5.text} ${say.n6.text}`,
      duration,
      backgroundId: "country-road",
      backgroundColor: "#7cc7ee",
      transition: { type: "fade", duration: 0.6 },
      camera: [{ t: 0, x: 0.5, y: 0.5, zoom: 1.06 }, { t: duration, x: 0.5, y: 0.5, zoom: 1, ease: LINEAR }],
      objects: [
        grandma({
          x: gx, y: ROAD_Y,
          animations: [anim("g-walk", "walking", 0, tJump), anim("g-shock", "surprised", tJump + 0.2, tG2 - tJump - 0.2), anim("g-angry", "angry", tG2, say.g2.duration + 0.6), anim("g-point", "pointing", tR3, say.r3.duration + 0.6)],
          expressions: [face("g-e0", "happy", 0, tJump + 0.2), face("g-e1", "surprised", tJump + 0.2, tG2 - tJump - 0.2), face("g-e2", "angry", tG2, tN6 - tG2), face("g-e3", "sad", tN6, duration - tN6)],
        }),
        rabbit({
          x: gx, y: inBasketY, scale: RABBIT_IN_BASKET.scale,
          keyframes: [
            { t: r2(tJump), x: gx, y: inBasketY, scale: 0.6 },
            { t: r2(tJump + 0.38), x: gx + 0.15, y: 0.37, scale: 0.75, ease: "power1.out" },
            { t: r2(tLand), x: gx + 0.31, y: ROAD_Y, scale: 0.95, ease: "power1.in" },
            ...linear([{ t: tHide, x: bushX, y: ROAD_Y - 0.01, scale: 0.95 }]),
            { t: r2(tR3 - 0.5), x: bushX, y: ROAD_Y - 0.01, scale: 0.95 },
            { t: r2(tR3 - 0.1), x: bushX, y: ROAD_Y - 0.13, scale: 0.95 },
            { t: r2(tN6 + 1), x: bushX, y: ROAD_Y - 0.13, scale: 0.95 },
            { t: r2(tN6 + 1.5), x: bushX, y: ROAD_Y - 0.01, scale: 0.95 },
          ],
          animation: "idle",
          animations: [anim("r-eat", "eating", 0, tJump), anim("r-jump", "jumping", tJump, tLand - tJump), anim("r-run", "running", tLand, tHide - tLand, 1.4), anim("r-wave", "waving", tR3 - 0.3, say.r3.duration + 0.8), anim("r-laugh", "laughing", tR3 + say.r3.duration + 0.5, tN6 + 1 - tR3 - say.r3.duration - 0.5)],
          expression: "happy",
          expressions: [face("r-l", "laughing", tR3 + say.r3.duration, tN6 + 1.5 - tR3 - say.r3.duration)],
        }),
        prop("basket-peels", "Basket of peels", "basket-peels", { x: gx, y: HEAD_Y, scale: BASKET_SCALE, z: 3 }),
        prop("peel-1", "Banana peel", "banana-peel", { x: gx + 0.2, y: ROAD_Y + 0.05, scale: 0.95, z: 4, rotation: -12, start: r2(tJump + 0.5), keyframes: [{ t: r2(tJump + 0.5), y: 0.4, rotation: -80 }, { t: r2(tJump + 1.1), y: ROAD_Y + 0.05, rotation: -12, ease: "power1.in" }] }),
        prop("peel-2", "Banana peel", "banana-peel", { x: gx + 0.1, y: ROAD_Y + 0.07, scale: 0.87, z: 4, rotation: 20, start: r2(tJump + 0.3), keyframes: [{ t: r2(tJump + 0.3), y: 0.36, rotation: 100 }, { t: r2(tJump + 0.95), y: ROAD_Y + 0.07, rotation: 20, ease: "power1.in" }] }),
        prop("bush", "Bush", "bush", { x: bushX + 0.02, y: ROAD_Y + 0.07, scale: 1, z: 6 }),
        subtitle("sub-n5", say.n5, tN5),
        bubble("say-g2", say.g2, tG2, "grandma", { x: 0.2, y: 0.22 }),
        bubble("say-r3", say.r3, tR3, "rabbit", { x: 0.7, y: 0.4, maxWidth: 0.26 }),
        subtitle("sub-n6", say.n6, tN6),
        { id: "the-end", type: "text", name: "The end", style: "title", text: "ចប់ · The End", x: 0.5, y: 0.22, fontSize: 96, maxWidth: 0.9, animation: "pop", z: 40, start: r2(tEnd) },
      ],
      audio: [voice("a-n5", say.n5, tN5, null), voice("a-g2", say.g2, tG2, "grandma"), voice("a-r3", say.r3, tR3, "rabbit"), voice("a-n6", say.n6, tN6, null)],
    };
  })();

  const project = parseOrThrow({ ...blank, scenes: [s1, s2, s3], updatedAt: new Date().toISOString() });
  await call("PUT", `/projects/${PROJECT_ID}`, { project });
  await call("POST", `/projects/${PROJECT_ID}/assets/cleanup`).catch(() => undefined); // drop artwork left by earlier runs
  const total = project.scenes.reduce((sum, s) => sum + s.duration, 0);
  console.log(`saved "${project.name}": ${project.scenes.length} scenes, ${total.toFixed(1)} s (${project.scenes.map((s) => s.duration).join(" + ")})`);
  console.log(`open http://localhost:3000/studio/${PROJECT_ID}`);
}

function parseOrThrow(doc: unknown) {
  const parsed = parseProject(doc);
  if (!parsed.ok) throw new Error("invalid project: " + parsed.issues.slice(0, 8).map((i) => `${i.path}: ${i.message}`).join("; "));
  const issues = validateReferences(parsed.project, ASSET_CATALOG);
  if (issues.length) throw new Error("invalid references: " + issues.slice(0, 8).map((i) => `${i.path}: ${i.message}`).join("; "));
  return parsed.project;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
