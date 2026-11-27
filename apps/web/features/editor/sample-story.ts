import { createScene, projectSchema, newId, SCHEMA_VERSION, type Project } from "@toonstudio/scene-schema";
import { anim, expr, makeCharacter, makeProp, makeText } from "@/lib/factories";

/** A short three-scene story that exercises characters, clips, bubbles, camera and transitions. */
export function createSampleStory(): Project {
  const now = new Date().toISOString();

  // Scene 1: classroom. The teacher asks, the pupil dreams.
  const teacher = makeCharacter("teacher", {
    x: 0.3,
    y: 0.9,
    scale: 1.05,
    animations: [anim("talking", 0.4, 3.2), anim("pointing", 3.6, 2.2)],
  });
  const boy = makeCharacter("schoolboy", {
    x: 0.72,
    y: 0.9,
    scale: 1.05,
    flipX: true,
    expression: "sad",
    animations: [anim("thinking", 3.4, 3), anim("waving", 6.6, 1.4)],
    expressions: [expr("happy", 6.4, 1.6)],
  });
  const scene1 = createScene({
    name: "The question",
    duration: 8,
    backgroundId: "classroom",
    description: "A teacher asks her pupil what he wants to be.",
    camera: [
      { t: 0, x: 0.5, y: 0.5, zoom: 1 },
      { t: 3.4, x: 0.5, y: 0.5, zoom: 1 },
      { t: 4.6, x: 0.62, y: 0.6, zoom: 1.25 },
      { t: 8, x: 0.62, y: 0.6, zoom: 1.25 },
    ],
    objects: [
      teacher,
      boy,
      makeProp("school-bag", { x: 0.9, y: 0.91, scale: 0.9 }),
      makeText("title", { text: "The Hardworking Student", y: 0.1, fontSize: 80, end: 2.6 }),
      makeText("speech", { text: "What do you want to be when you grow up?", x: 0.4, y: 0.4, targetId: teacher.id, start: 0.5, end: 3.5 }),
      makeText("thought", { text: "A developer... could I really?", x: 0.62, y: 0.42, targetId: boy.id, start: 3.7, end: 6.3 }),
      makeText("speech", { text: "I will build amazing apps!", x: 0.6, y: 0.4, targetId: boy.id, start: 6.5, end: null }),
    ],
  });

  // Scene 2: bedroom at night. Practice, practice, practice.
  const boy2 = makeCharacter("schoolboy", {
    x: 0.42,
    y: 0.9,
    scale: 1.05,
    animations: [anim("walking", 0, 1.8), anim("thinking", 1.9, 2.3), anim("jumping", 4.4, 1.3), anim("clapping", 5.7, 1.3)],
    keyframes: [
      { t: 0, x: 0.08 },
      { t: 1.8, x: 0.42, ease: "none" },
    ],
  });
  const scene2 = createScene({
    name: "Practice",
    duration: 7,
    backgroundId: "bedroom",
    description: "He studies every evening.",
    transition: { type: "fade", duration: 0.6 },
    objects: [
      makeProp("table", { x: 0.74, y: 0.9, scale: 0.9 }),
      makeProp("laptop", { x: 0.74, y: 0.735, scale: 0.9 }),
      makeProp("books", { x: 0.88, y: 0.9, scale: 0.8 }),
      boy2,
      makeText("subtitle", { text: "Every evening, he practised coding.", start: 0.3, end: 4.2 }),
      makeText("speech", { text: "It works!", x: 0.5, y: 0.44, targetId: boy2.id, start: 4.5, end: null }),
    ],
  });

  // Scene 3: office, years later.
  const worker = makeCharacter("office-worker", {
    x: 0.36,
    y: 0.9,
    scale: 1.05,
    animations: [anim("waving", 0.5, 1.6), anim("talking", 2.2, 3)],
    expression: "happy",
  });
  const colleague = makeCharacter("young-woman", {
    x: 0.7,
    y: 0.9,
    scale: 1.05,
    flipX: true,
    animations: [anim("clapping", 2.6, 2), anim("laughing", 4.8, 1.6)],
  });
  const scene3 = createScene({
    name: "Years later",
    duration: 7,
    backgroundId: "office",
    description: "The pupil is now a developer.",
    transition: { type: "slide-left", duration: 0.6 },
    objects: [
      worker,
      colleague,
      makeText("subtitle", { text: "Years later...", y: 0.12, start: 0, end: 2 }),
      makeText("speech", { text: "Hard work made my dream come true.", x: 0.42, y: 0.4, targetId: worker.id, start: 2.3, end: 5.4 }),
      makeText("title", { text: "Never stop learning", y: 0.2, fontSize: 76, start: 5.4, end: null }),
    ],
  });

  return projectSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    id: newId("proj"),
    name: "The Hardworking Student (sample)",
    aspectRatio: "9:16",
    fps: 30,
    scenes: [scene1, scene2, scene3],
    audio: [],
    createdAt: now,
    updatedAt: now,
  });
}
