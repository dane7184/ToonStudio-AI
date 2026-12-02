/**
 * Web Audio playback for the timeline. Every audible clip of the project is
 * scheduled sample-accurately on the AudioContext clock, and the playback
 * clock is driven by that same clock, so mouth shapes read from the cue data
 * line up with what is heard.
 */
import { sceneStartTimes } from "@toonstudio/animation-engine";
import type { AudioClip, Project } from "@toonstudio/scene-schema";
import type { PlaybackClock, TimeSource } from "@/stores/playback";

let sharedContext: AudioContext | null = null;
const buffers = new Map<string, AudioBuffer>();
const loading = new Map<string, Promise<AudioBuffer | null>>();
const peakCache = new Map<string, Float32Array>();
const listeners = new Set<() => void>();

export function audioContext(): AudioContext {
  if (!sharedContext) sharedContext = new AudioContext({ latencyHint: "interactive" });
  return sharedContext;
}

/** Decode (once) and cache the audio behind a URL. Resolves null if it cannot be loaded. */
export function loadBuffer(url: string): Promise<AudioBuffer | null> {
  const ready = buffers.get(url);
  if (ready) return Promise.resolve(ready);
  let p = loading.get(url);
  if (!p) {
    p = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buffer = await audioContext().decodeAudioData(await res.arrayBuffer());
        buffers.set(url, buffer);
        for (const fn of listeners) fn();
        return buffer;
      } catch (err) {
        console.warn("[audio] could not load", url, err);
        loading.delete(url);
        return null;
      }
    })();
    loading.set(url, p);
  }
  return p;
}

export function getBuffer(url: string): AudioBuffer | undefined {
  return buffers.get(url);
}

/** Subscribe to "a buffer finished decoding" (for waveforms). */
export function onBufferLoaded(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Peak amplitude per bucket (0..1) for waveform drawing: `perSecond` buckets per second of audio. */
export function getPeaks(url: string, perSecond = 100): Float32Array | null {
  const key = `${url}|${perSecond}`;
  const cached = peakCache.get(key);
  if (cached) return cached;
  const buffer = buffers.get(url);
  if (!buffer) return null;
  const size = Math.max(1, Math.floor(buffer.sampleRate / perSecond));
  const count = Math.ceil(buffer.length / size);
  const peaks = new Float32Array(count);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < count; i++) {
      let max = peaks[i];
      const end = Math.min(data.length, (i + 1) * size);
      for (let j = i * size; j < end; j += 4) {
        const v = Math.abs(data[j]);
        if (v > max) max = v;
      }
      peaks[i] = max;
    }
  }
  peakCache.set(key, peaks);
  return peaks;
}

export interface ScheduledClip {
  clip: AudioClip;
  /** Start on the global project timeline, seconds. */
  start: number;
  duration: number;
}

/** Every audible clip of a project on the global timeline (scene clips are cut at their scene's end). */
export function timelineClips(project: Project): ScheduledClip[] {
  const out: ScheduledClip[] = [];
  const starts = sceneStartTimes(project);
  project.scenes.forEach((scene, i) => {
    for (const clip of scene.audio) {
      if (clip.muted || clip.volume <= 0 || clip.start >= scene.duration) continue;
      out.push({ clip, start: starts[i] + clip.start, duration: Math.min(clip.duration, scene.duration - clip.start) });
    }
  });
  const total = starts.length ? starts[starts.length - 1] + project.scenes[project.scenes.length - 1].duration : 0;
  for (const clip of project.audio) {
    if (clip.muted || clip.volume <= 0 || clip.start >= total) continue;
    out.push({ clip, start: clip.start, duration: Math.min(clip.duration, total - clip.start) });
  }
  return out;
}

/**
 * Did an edit change anything the soundtrack depends on (clips, scene lengths, scene order)?
 * The document is updated immutably, so untouched clip lists keep their identity and this is a
 * handful of reference comparisons, however many mouth cues the clips carry.
 */
export function audioChanged(before: Project | null, after: Project | null): boolean {
  if (before === after) return false;
  if (!before || !after) return true;
  if (before.audio !== after.audio || before.scenes.length !== after.scenes.length) return true;
  for (let i = 0; i < after.scenes.length; i++) {
    const a = before.scenes[i];
    const b = after.scenes[i];
    if (a !== b && (a.audio !== b.audio || a.duration !== b.duration || a.id !== b.id)) return true;
  }
  return false;
}

/** Gain automation points [(time offset in clip, gain)] for volume and fades. */
export function gainEnvelope(clip: Pick<AudioClip, "volume" | "fadeIn" | "fadeOut">, duration: number): [number, number][] {
  const fadeIn = Math.min(clip.fadeIn, duration);
  const fadeOut = Math.min(clip.fadeOut, Math.max(0, duration - fadeIn));
  const points: [number, number][] = [];
  points.push([0, fadeIn > 0 ? 0 : clip.volume]);
  if (fadeIn > 0) points.push([fadeIn, clip.volume]);
  if (fadeOut > 0) {
    points.push([duration - fadeOut, clip.volume]);
    points.push([duration, 0]);
  } else points.push([duration, clip.volume]);
  return points;
}

/** Gain at `t` seconds into the clip according to `gainEnvelope`. */
export function gainAt(points: [number, number][], t: number): number {
  if (t <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [t1, g1] = points[i];
    if (t <= t1) {
      const [t0, g0] = points[i - 1];
      return t1 === t0 ? g1 : g0 + ((g1 - g0) * (t - t0)) / (t1 - t0);
    }
  }
  return points[points.length - 1][1];
}

export class AudioEngine {
  private active: { source: AudioBufferSourceNode; gain: GainNode }[] = [];
  private unsubscribe: (() => void)[] = [];
  private base = 0;
  private lastValue = 0;
  private mode: "audio" | "perf" = "perf";
  private generation = 0;

  constructor(
    private clock: PlaybackClock,
    private getProject: () => Project | null,
    private resolveUrl: (ref: string) => string | null,
  ) {}

  /** Continuous time that follows the AudioContext while it runs, else the system clock. */
  private timeSource: TimeSource = {
    now: () => {
      const ctx = sharedContext;
      const audio = !!ctx && ctx.state === "running";
      const raw = audio ? ctx.currentTime : performance.now() / 1000;
      const mode = audio ? "audio" : "perf";
      if (mode !== this.mode) {
        this.mode = mode;
        this.base = this.lastValue - raw;
      }
      this.lastValue = raw + this.base;
      return this.lastValue;
    },
    exact: () => this.mode === "audio" && this.active.length > 0,
  };

  attach(): void {
    this.clock.setTimeSource(this.timeSource);
    this.unsubscribe.push(
      this.clock.onState(() => (this.clock.isPlaying() ? void this.start() : this.stop())),
      this.clock.onJump(() => {
        if (this.clock.isPlaying()) void this.start();
      }),
    );
  }

  detach(): void {
    this.stop();
    for (const off of this.unsubscribe) off();
    this.unsubscribe = [];
    this.clock.setTimeSource(null);
  }

  /** Decode everything the project references so playback can start instantly. */
  preload(): void {
    const project = this.getProject();
    if (!project) return;
    for (const { clip } of timelineClips(project)) {
      const url = this.resolveUrl(clip.src);
      if (url) void loadBuffer(url);
    }
  }

  /** (Re)schedule all clips from the clock's current time. */
  async start(): Promise<void> {
    this.stop();
    const generation = this.generation;
    const project = this.getProject();
    if (!project) return;
    const clips = timelineClips(project);
    if (clips.length === 0) return;
    const ctx = audioContext();
    if (ctx.state !== "running") {
      try {
        await ctx.resume();
      } catch {
        return;
      }
    }
    // A newer start (seek, loop) or a pause may have happened while the context resumed.
    if (generation !== this.generation || !this.clock.isPlaying()) return;
    this.timeSource.now(); // switch the clock over to audio time before reading it
    const t = this.clock.getTime();
    const at = ctx.currentTime;
    for (const item of clips) {
      const end = item.start + item.duration;
      if (end <= t + 0.005) continue;
      const url = this.resolveUrl(item.clip.src);
      const buffer = url ? buffers.get(url) : undefined;
      if (!buffer) {
        if (url) void loadBuffer(url);
        continue;
      }
      const into = Math.max(0, t - item.start);
      const when = at + Math.max(0, item.start - t);
      const offset = item.clip.offset + into;
      const length = Math.min(item.duration - into, buffer.duration - offset);
      if (length <= 0.005) continue;

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const gain = ctx.createGain();
      const points = gainEnvelope(item.clip, item.duration);
      gain.gain.setValueAtTime(gainAt(points, into), when);
      for (const [pt, value] of points) if (pt > into) gain.gain.linearRampToValueAtTime(value, when + (pt - into));
      source.connect(gain).connect(ctx.destination);
      source.start(when, offset, length);
      this.active.push({ source, gain });
    }
  }

  stop(): void {
    this.generation++;
    for (const { source, gain } of this.active) {
      try {
        source.stop();
      } catch {
        /* already stopped */
      }
      source.disconnect();
      gain.disconnect();
    }
    this.active = [];
  }
}

let audition: AudioBufferSourceNode | null = null;

/** Play one file (or part of it) on its own, e.g. the preview button of a clip. Returns a stop function. */
export async function playOnce(url: string, offset = 0, duration?: number, onEnd?: () => void): Promise<() => void> {
  audition?.stop();
  const buffer = await loadBuffer(url);
  if (!buffer) throw new Error("This audio file could not be loaded.");
  const ctx = audioContext();
  await ctx.resume();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.onended = () => {
    if (audition === source) audition = null;
    onEnd?.();
  };
  source.start(0, Math.min(offset, buffer.duration), duration);
  audition = source;
  return () => {
    try {
      source.stop();
    } catch {
      /* already stopped */
    }
  };
}
