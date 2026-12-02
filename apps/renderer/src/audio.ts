/**
 * The soundtrack of an export. The clip list comes from the same function the
 * editor's playback uses (timelineClips), so what is exported is what was
 * heard: scene clips cut at their scene's end, trims, volume and linear fades.
 * FFmpeg builds the mix and adds it to the video Remotion rendered.
 */
import type { Project } from "@toonstudio/scene-schema";
import { timelineClips } from "../../web/lib/audio/audio-engine";

export interface MixClip {
  /** Relative asset reference, e.g. "audio/tts-1.wav". */
  ref: string;
  /** Start on the video's timeline, seconds. */
  start: number;
  duration: number;
  /** Seconds skipped at the start of the source file. */
  offset: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
}

const REF = /^audio\/[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const n = (value: number) => String(Math.round(value * 1000) / 1000);

/** Every audible clip of the project, in timeline order. Clips with unsafe references are dropped. */
export function mixPlan(project: Project): MixClip[] {
  return timelineClips(project)
    .filter(({ clip, duration }) => REF.test(clip.src) && duration > 0.005)
    .map(({ clip, start, duration }) => {
      // Same clamping as gainEnvelope: fades never overlap or outlast the clip.
      const fadeIn = Math.min(clip.fadeIn, duration);
      return { ref: clip.src, start, duration, offset: clip.offset, volume: clip.volume, fadeIn, fadeOut: Math.min(clip.fadeOut, Math.max(0, duration - fadeIn)) };
    })
    .sort((a, b) => a.start - b.start);
}

/** filter_complex for inputs 1..n (input 0 is the video); the mix is labelled [aout] and lasts exactly `total` seconds. */
export function audioFilter(clips: MixClip[], total: number): string {
  const chains = clips.map((c, i) => {
    const steps = [`atrim=start=${n(c.offset)}:duration=${n(c.duration)}`, "asetpts=PTS-STARTPTS", "aresample=48000", "aformat=sample_fmts=fltp:channel_layouts=stereo", `volume=${n(c.volume)}`];
    if (c.fadeIn > 0) steps.push(`afade=t=in:st=0:d=${n(c.fadeIn)}`);
    if (c.fadeOut > 0) steps.push(`afade=t=out:st=${n(c.duration - c.fadeOut)}:d=${n(c.fadeOut)}`);
    steps.push(`adelay=${Math.round(c.start * 1000)}:all=1`);
    return `[${i + 1}:a]${steps.join(",")}[a${i}]`;
  });
  const inputs = clips.map((_, i) => `[a${i}]`).join("");
  // normalize=0 keeps each clip at its own level, as Web Audio does; the limiter only acts on overlaps that would clip.
  chains.push(`${inputs}amix=inputs=${clips.length}:normalize=0:dropout_transition=0,alimiter=limit=0.97,apad,atrim=duration=${n(total)}[aout]`);
  return chains.join(";");
}

export type AudioCodec = "aac" | "libopus" | "libvorbis";

/** FFmpeg arguments that copy the rendered video and add the mixed soundtrack. */
export function muxArgs(input: { video: string; files: string[]; clips: MixClip[]; total: number; output: string; format: "mp4" | "webm"; audioCodec: AudioCodec }): string[] {
  const args = ["-hide_banner", "-nostats", "-loglevel", "error", "-progress", "pipe:1", "-y", "-i", input.video];
  for (const file of input.files) args.push("-i", file);
  args.push("-filter_complex", audioFilter(input.clips, input.total), "-map", "0:v:0", "-map", "[aout]", "-c:v", "copy", "-c:a", input.audioCodec, "-b:a", "192k", "-t", n(input.total));
  if (input.format === "mp4") args.push("-movflags", "+faststart");
  args.push(input.output);
  return args;
}
