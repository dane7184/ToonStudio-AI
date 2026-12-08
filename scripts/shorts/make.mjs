// One command for a short: topic in, MP4 out.
//   node scripts/shorts/make.mjs <short> [--topic "..."] [--from <stage>] [--only <stage>] [--preview] [--force]
// Stages, in order (each writes files, so any stage can be re-run on its own):
//   script  apps/shorts/src/videos/<short>/SCRIPT.md   written from BRIEF.md; the pipeline STOPS until its Status line says "approved"
//   voice   data/shorts/<short>/voice.wav, words.json  (+ words.json beside the story)
//   scene   apps/shorts/src/videos/<short>/story.ts, build.ts, show.ts   authored from the words; checked, type-checked, stills rendered
//   shots   data/shorts/<short>/shots.json
//   sound   data/shorts/<short>/mix.wav, stems, cues.md
//   render  data/shorts/<short>/<short>_2k.mp4          (--preview: half size, <short>_preview.mp4)
//   qa      data/shorts/<short>/qa_<tag>/               report.txt and contact sheets; exits 1 when it finds a problem
// A stage whose outputs are newer than its inputs is skipped unless --force, --from or --only names it.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "../..");
const [short, ...rest] = process.argv.slice(2);
const flag = (n) => rest.includes("--" + n);
const opt = (n, d) => { const i = rest.indexOf("--" + n); return i >= 0 ? rest[i + 1] : d; };
const STAGES = ["script", "voice", "scene", "shots", "sound", "render", "qa"];
if (!short || short.startsWith("--")) { console.error("usage: make.mjs <short> [--topic \"...\"] [--from stage] [--only stage] [--preview] [--force]\nstages: " + STAGES.join(" -> ")); process.exit(2); }
const only = opt("only"), from = opt("from");
for (const s of [only, from]) if (s && !STAGES.includes(s)) { console.error(`unknown stage "${s}". Stages: ${STAGES.join(", ")}`); process.exit(2); }
const src = path.join(ROOT, "apps/shorts/src/videos", short), data = path.join(ROOT, "data/shorts", short);
const tag = flag("preview") ? "preview" : "2k", comp = short[0].toUpperCase() + short.slice(1);
const py = path.join(ROOT, process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python");
fs.mkdirSync(src, { recursive: true }); fs.mkdirSync(data, { recursive: true });

const mtime = (p) => (fs.existsSync(p) ? fs.statSync(p).mtimeMs : 0);
const fresh = (outs, ins) => outs.every((o) => mtime(o) > 0) && Math.min(...outs.map(mtime)) >= Math.max(0, ...ins.map(mtime));
const run = (cmd, args) => { console.log(`  $ ${path.basename(cmd)} ${args.join(" ")}`); const r = spawnSync(cmd, args, { cwd: ROOT, stdio: "inherit", shell: cmd === "npx" }); if (r.status !== 0) { console.error(`stage failed (exit ${r.status})`); process.exit(r.status ?? 1); } };
const stop = (msg) => { console.log("\nPAUSED: " + msg + `\nThen run:  node scripts/shorts/make.mjs ${short}${flag("preview") ? " --preview" : ""}`); process.exit(0); };
const S = (n) => path.join(src, n), D = (n) => path.join(data, n);
const sceneFiles = ["story.ts", "build.ts", "show.ts"].map(S);
const video = D(`${short}_${tag}.mp4`);

const stages = {
  script: {
    outs: [S("SCRIPT.md")], ins: [],
    run() {
      if (!fs.existsSync(S("SCRIPT.md"))) {
        const topic = opt("topic");
        if (!topic && !fs.existsSync(S("BRIEF.md"))) { console.error("a new short needs --topic \"...\""); process.exit(2); }
        if (topic) fs.writeFileSync(S("BRIEF.md"), `# Brief: ${short}\n\nTopic: ${topic}\n\n${fs.readFileSync(path.join(ROOT, "scripts/shorts/SCRIPT_RULES.md"), "utf8")}`);
        stop(`no script yet. Brief written to ${path.relative(ROOT, S("BRIEF.md"))}.\nIn Claude Code, ask: "write SCRIPT.md for the ${short} short from its BRIEF.md", review it, and set its Status line to **approved**.`);
      }
      if (!/^Status:\s*\**approved/im.test(fs.readFileSync(S("SCRIPT.md"), "utf8"))) stop(`${path.relative(ROOT, S("SCRIPT.md"))} is waiting for approval. Read it, edit it, then set its Status line to **approved**.`);
      console.log("  script approved");
    },
  },
  voice: { outs: [D("voice.wav"), D("words.json"), S("words.json")], ins: [S("SCRIPT.md")], run: () => run(py, ["scripts/shorts/voice.py", short]) },
  scene: {
    outs: [D("scene.ok")], ins: [...sceneFiles, S("words.json")],
    run() {
      const missing = sceneFiles.filter((f) => !fs.existsSync(f));
      if (missing.length) stop(`the scene is not written yet (missing ${missing.map((f) => path.basename(f)).join(", ")}).\nIn Claude Code, ask: "write story.ts, build.ts and show.ts for the ${short} short from SCRIPT.md and words.json, and register it in Root.tsx".`);
      run("npx", ["tsc", "-p", "apps/shorts", "--noEmit"]);
      const total = JSON.parse(fs.readFileSync(D("words.json"), "utf8")); void total;
      run("node", ["scripts/shorts/stills.mjs", comp, D("still_"), "30,300,900", "0.5"]);
      fs.writeFileSync(D("scene.ok"), new Date().toISOString());
    },
  },
  shots: { outs: [D("shots.json")], ins: [S("story.ts"), S("words.json")], run: () => run("npx", ["tsx", "scripts/shorts/shots.mts", short]) },
  sound: { outs: [D("mix.wav"), D("cues.md")], ins: [D("voice.wav"), D("words.json"), D("shots.json"), path.join(ROOT, "scripts/shorts/sound.py")], run: () => run(py, ["scripts/shorts/sound.py", short]) },
  render: { outs: [video], ins: [...sceneFiles, S("words.json"), D("mix.wav")], run: () => run("node", ["scripts/shorts/render.mjs", short, comp, ...(flag("preview") ? ["--scale", "0.5", "--crf", "22"] : [])]) },
  qa: { outs: [D(`qa_${tag}/report.txt`)], ins: [video, D("shots.json")], run: () => run(py, ["scripts/shorts/qa.py", video, D(`qa_${tag}`), D("shots.json")]) },
};

const list = only ? [only] : STAGES;
const start = from ? STAGES.indexOf(from) : 0;
for (const name of list) {
  const st = stages[name], forced = flag("force") || only === name || (from && STAGES.indexOf(name) >= start);
  if (name !== "script" && !forced && fresh(st.outs, st.ins)) { console.log(`[${name}] up to date`); continue; }
  console.log(`[${name}]`); st.run();
}
if (!only) console.log(`\ndone: ${path.relative(ROOT, video)}`);
