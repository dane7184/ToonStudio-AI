import { describe, expect, it } from "vitest";
import { audioClipSchema, createProject, createScene, type AudioClip } from "@toonstudio/scene-schema";
import { outputSize } from "@toonstudio/shared-types";
import { gainAt, gainEnvelope } from "@/lib/audio/audio-engine";
import { formatBytes, jobLabel, type RenderJob } from "@/services/render-service";
import { audioFilter, mixPlan, muxArgs } from "../../renderer/src/audio";
import { frameCount } from "../../renderer/src/Root";

const clip = (patch: Partial<AudioClip> & { id: string; start: number; duration: number }): AudioClip =>
  audioClipSchema.parse({ kind: "voice", name: patch.id, src: `audio/${patch.id}.wav`, ...patch });

function project() {
  const p = createProject("Export");
  p.scenes = [
    createScene({ id: "a", duration: 4, audio: [clip({ id: "late", start: 3, duration: 5, fadeOut: 2 }), clip({ id: "one", start: 1, duration: 2, offset: 0.5, volume: 0.8, fadeIn: 0.25 })] }),
    createScene({ id: "b", duration: 6, audio: [clip({ id: "two", start: 0.5, duration: 1 }), clip({ id: "muted", start: 0, duration: 1, muted: true }), clip({ id: "silent", start: 0, duration: 1, volume: 0 }), clip({ id: "beyond", start: 9, duration: 1 })] }),
  ];
  p.audio = [clip({ id: "music", kind: "music", start: 0, duration: 60, volume: 0.3, fadeIn: 1, fadeOut: 99 })];
  return p;
}

describe("export soundtrack", () => {
  it("plans the clips that playback would play, on the video's timeline", () => {
    expect(mixPlan(project()).map((c) => [c.ref, c.start, c.duration, c.offset, c.volume, c.fadeIn, c.fadeOut])).toEqual([
      ["audio/music.wav", 0, 10, 0, 0.3, 1, 9], // cut at the end of the video; the fade cannot outlast what is left
      ["audio/one.wav", 1, 2, 0.5, 0.8, 0.25, 0],
      ["audio/late.wav", 3, 1, 0, 1, 0, 1], // cut at the end of its scene
      ["audio/two.wav", 4.5, 1, 0, 1, 0, 0],
    ]);
  });

  it("uses the same fades as the editor's gain envelope", () => {
    for (const c of mixPlan(project())) {
      const points = gainEnvelope(c, c.duration);
      expect(gainAt(points, 0)).toBeCloseTo(c.fadeIn > 0 ? 0 : c.volume);
      expect(gainAt(points, c.fadeIn)).toBeCloseTo(c.volume);
      expect(gainAt(points, c.duration)).toBeCloseTo(c.fadeOut > 0 ? 0 : c.volume);
      expect(c.fadeIn + c.fadeOut).toBeLessThanOrEqual(c.duration + 1e-9);
    }
  });

  it("never passes an unsafe file reference to FFmpeg", () => {
    const p = createProject("Bad");
    p.scenes[0].audio = ["../secret.wav", "C:/x.wav", "audio/../../x.wav", "assets/img.png", "audio/a b.wav", "audio/ok.wav"].map((src, i) => audioClipSchema.parse({ id: `c${i}`, kind: "sfx", name: "x", src, start: 0, duration: 1 }));
    expect(mixPlan(p).map((c) => c.ref)).toEqual(["audio/ok.wav"]);
  });

  it("builds the FFmpeg filter graph and mux command", () => {
    const clips = mixPlan(project());
    const filter = audioFilter(clips, 10);
    expect(filter.split(";")).toEqual([
      "[1:a]atrim=start=0:duration=10,asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.3,afade=t=in:st=0:d=1,afade=t=out:st=1:d=9,adelay=0:all=1[a0]",
      "[2:a]atrim=start=0.5:duration=2,asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.8,afade=t=in:st=0:d=0.25,adelay=1000:all=1[a1]",
      "[3:a]atrim=start=0:duration=1,asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=1,afade=t=out:st=0:d=1,adelay=3000:all=1[a2]",
      "[4:a]atrim=start=0:duration=1,asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=1,adelay=4500:all=1[a3]",
      "[a0][a1][a2][a3]amix=inputs=4:normalize=0:dropout_transition=0,alimiter=limit=0.97,apad,atrim=duration=10[aout]",
    ]);
    const files = clips.map((c) => `D:/p/${c.ref}`);
    const mp4 = muxArgs({ video: "v.mp4", files, clips, total: 10, output: "o.mp4", format: "mp4", audioCodec: "aac" });
    expect(mp4.filter((a, i) => mp4[i - 1] === "-i")).toEqual(["v.mp4", ...files]);
    expect(mp4.join(" ")).toContain("-map 0:v:0 -map [aout] -c:v copy -c:a aac -b:a 192k -t 10 -movflags +faststart o.mp4");
    const webm = muxArgs({ video: "v.webm", files, clips, total: 10, output: "o.webm", format: "webm", audioCodec: "libopus" });
    expect(webm.join(" ")).toContain("-c:a libopus");
    expect(webm).not.toContain("-movflags");
  });
});

describe("export settings and labels", () => {
  it("counts whole frames", () => {
    expect(frameCount(22, 30)).toBe(660);
    expect(frameCount(5.04, 24)).toBe(121);
    expect(frameCount(0, 30)).toBe(1);
  });

  it("sizes the output from the aspect ratio", () => {
    expect(outputSize("9:16", "1080p")).toEqual({ width: 1080, height: 1920 });
    expect(outputSize("16:9", "480p")).toEqual({ width: 854, height: 480 });
  });

  it("describes a job in words", () => {
    const job = { status: "running", stage: "rendering", frame: 120, frames: 660, error: null } as RenderJob;
    expect(jobLabel(job)).toBe("Rendering frame 120 of 660");
    expect(jobLabel({ ...job, stage: "audio" })).toBe("Adding the sound");
    expect(jobLabel({ ...job, stage: "preparing" })).toBe("Preparing the renderer");
    expect(jobLabel({ ...job, status: "queued" })).toMatch(/Waiting/);
    expect(jobLabel({ ...job, status: "failed", error: "FFmpeg was not found." })).toBe("FFmpeg was not found.");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(3.26 * 1024 * 1024)).toBe("3.3 MB");
    expect(formatBytes(48 * 1024 * 1024)).toBe("48 MB");
  });
});
