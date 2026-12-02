import { describe, expect, it, vi } from "vitest";
import { audioClipSchema, createProject, createScene, type AudioClip } from "@toonstudio/scene-schema";
import { gainAt, gainEnvelope, timelineClips } from "@/lib/audio/audio-engine";
import { useEditor } from "@/stores/editor-store";
import { PlaybackClock, type TimeSource } from "@/stores/playback";

const clip = (patch: Partial<AudioClip> & { id: string; start: number; duration: number }): AudioClip =>
  audioClipSchema.parse({ kind: "voice", name: patch.id, src: `audio/${patch.id}.wav`, ...patch });

describe("audio timeline", () => {
  it("places scene clips on the global timeline and cuts them at the scene end", () => {
    const p = createProject("Audio");
    p.scenes = [
      createScene({ id: "a", duration: 4, audio: [clip({ id: "one", start: 1, duration: 2 }), clip({ id: "long", start: 3, duration: 5 })] }),
      createScene({ id: "b", duration: 6, audio: [clip({ id: "two", start: 0.5, duration: 1 }), clip({ id: "muted", start: 0, duration: 1, muted: true }), clip({ id: "late", start: 9, duration: 1 })] }),
    ];
    p.audio = [clip({ id: "music", kind: "music", start: 0, duration: 60 })];
    const out = timelineClips(p).map((c) => [c.clip.id, c.start, c.duration]);
    expect(out).toEqual([
      ["one", 1, 2],
      ["long", 3, 1],
      ["two", 4.5, 1],
      ["music", 0, 10],
    ]);
  });

  it("builds volume and fade automation", () => {
    const plain = gainEnvelope({ volume: 0.8, fadeIn: 0, fadeOut: 0 }, 4);
    expect(plain).toEqual([[0, 0.8], [4, 0.8]]);
    const faded = gainEnvelope({ volume: 1, fadeIn: 1, fadeOut: 2 }, 6);
    expect(faded).toEqual([[0, 0], [1, 1], [4, 1], [6, 0]]);
    expect(gainAt(faded, 0.5)).toBeCloseTo(0.5);
    expect(gainAt(faded, 3)).toBe(1);
    expect(gainAt(faded, 5)).toBeCloseTo(0.5);
    expect(gainAt(faded, 99)).toBe(0);
    // Fades longer than the clip never overlap or go negative.
    const squeezed = gainEnvelope({ volume: 1, fadeIn: 5, fadeOut: 5 }, 2);
    expect(squeezed[0]).toEqual([0, 0]);
    expect(squeezed.every(([t], i, a) => i === 0 || t >= a[i - 1][0])).toBe(true);
  });
});

describe("audio synchronisation", () => {
  it("follows an external (audio) clock exactly, without clamping long frames", () => {
    let frame: (() => void) | null = null;
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) => ((frame = cb), 1));
    vi.stubGlobal("cancelAnimationFrame", () => (frame = null));
    let audioTime = 10;
    let exact = true;
    const source: TimeSource = { now: () => audioTime, exact: () => exact };
    const clock = new PlaybackClock();
    clock.setDuration(30);
    clock.setTimeSource(source);
    const jumps: number[] = [];
    clock.onJump((t) => jumps.push(t));

    clock.play();
    audioTime = 10.5;
    frame!();
    expect(clock.getTime()).toBeCloseTo(0.5);
    // The tab was hidden for 3 s while audio kept playing: the picture catches up.
    audioTime = 13.5;
    frame!();
    expect(clock.getTime()).toBeCloseTo(3.5);
    // Without audible clips the same gap is clamped so the scene does not leap.
    exact = false;
    audioTime = 20;
    frame!();
    expect(clock.getTime()).toBeCloseTo(3.6);

    clock.seek(12);
    expect(jumps).toEqual([12]);
    clock.loop = true;
    clock.seek(29.95);
    audioTime += 0.1;
    frame!();
    expect(clock.getTime()).toBe(0);
    expect(jumps).toEqual([12, 29.95, 0]);
    clock.pause();
    vi.unstubAllGlobals();
  });
});

describe("adding audio in the editor", () => {
  it("uses a free track and grows the scene to fit", () => {
    useEditor.getState().load(createProject("Clips"));
    const e = useEditor.getState;
    e().addAudioClip({ kind: "voice", name: "a", src: "audio/a.wav", start: 0, duration: 2 });
    e().addAudioClip({ kind: "voice", name: "b", src: "audio/b.wav", start: 1, duration: 2 });
    e().addAudioClip({ kind: "sfx", name: "c", src: "audio/c.wav", start: 2.5, duration: 1 });
    e().addAudioClip({ kind: "voice", name: "d", src: "audio/d.wav", start: 4, duration: 3.2 });
    const scene = e().project!.scenes[0];
    expect(scene.audio.map((a) => a.track)).toEqual([0, 1, 0, 0]);
    expect(scene.duration).toBeGreaterThanOrEqual(7.2);
    expect(scene.duration).toBeLessThan(8);
    expect(scene.audio[0].sourceDuration).toBe(2);
    e().undo();
    expect(e().project!.scenes[0].duration).toBe(5);
  });
});