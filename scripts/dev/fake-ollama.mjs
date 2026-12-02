// A stand-in for Ollama, for developing and testing story generation on a
// machine without it:
//   node scripts/dev/fake-ollama.mjs [port=11435] [bad-answers=1]
// then start the API with OLLAMA_BASE_URL=http://127.0.0.1:11435.
// Per story it first gives `bad-answers` invalid answers (so the retry path
// runs), then a valid one. It is not a language model: the story is canned.
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 11435);
const badAnswers = Number(process.argv[3] ?? 1);
const MODEL = process.env.OLLAMA_MODEL ?? "qwen3:0.6b";

function story(sceneCount, idea) {
  const beats = [
    ["A big wish", "classroom", `Mia had an idea: ${idea.slice(0, 120)}.`, [["teacher", "What is your plan, Mia?", "happy", "pointing"], ["schoolgirl", "I will try my very best.", "happy", "talking"]]],
    ["Hard work", "bedroom", "", [["schoolgirl", "This is harder than I thought.", "sad", "thinking"]]],
    ["Do not stop", "library", "Day after day she kept going.", [["schoolgirl", "One more time.", "neutral", "talking"]]],
    ["The big day", "classroom", "", [["schoolgirl", "I did it!", "laughing", "jumping"], ["teacher", "I am proud of you, Mia.", "happy", "clapping"]]],
  ];
  const scenes = Array.from({ length: sceneCount }, (_, i) => {
    const [title, background, narration, lines] = beats[i === sceneCount - 1 ? beats.length - 1 : Math.min(i, beats.length - 2)];
    return { title, background, narration, lines: lines.map(([speaker, text, emotion, action]) => ({ speaker, text, emotion, action })) };
  });
  return { title: "Mia Never Gives Up", characters: [{ id: "schoolgirl", name: "Mia" }, { id: "teacher", name: "Ms. Lee" }], scenes };
}

const send = (res, status, body) => {
  const raw = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(raw) });
  res.end(raw);
};

createServer((req, res) => {
  if (req.method === "GET" && req.url === "/api/tags") return send(res, 200, { models: [{ name: MODEL, model: MODEL }] });
  if (req.method === "GET" && req.url === "/api/version") return send(res, 200, { version: "fake" });
  if (req.method !== "POST" || req.url !== "/api/chat") return send(res, 404, { error: "not found" });
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = JSON.parse(raw);
    if (body.model !== MODEL) return send(res, 404, { error: `model '${body.model}' not found` });
    const sceneCount = body.format?.properties?.scenes?.minItems ?? 4;
    const idea = /Story idea: (.*)/.exec(body.messages?.[1]?.content ?? "")?.[1] ?? "a story";
    // The API sends 2 messages on the first attempt and 4 on every retry.
    const attempt = body.options?.seed ?? 1;
    const answer = story(sceneCount, idea);
    if (attempt <= badAnswers) answer.scenes[0].background = "moon base";
    console.log(`chat: attempt ${attempt}, ${sceneCount} scenes, ${attempt <= badAnswers ? "invalid" : "valid"} answer, messages=${body.messages.length}`);
    send(res, 200, { model: MODEL, message: { role: "assistant", content: JSON.stringify(answer) }, done: true, done_reason: "stop" });
  });
}).listen(port, "127.0.0.1", () => console.log(`fake Ollama on http://127.0.0.1:${port} (model ${MODEL}, ${badAnswers} invalid answer(s) per story)`));
