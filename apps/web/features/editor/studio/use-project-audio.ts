import { useEffect } from "react";
import type { Project } from "@toonstudio/scene-schema";
import { audioChanged, AudioEngine } from "@/lib/audio/audio-engine";
import { projectAssets } from "@/stores/assets";
import { useEditor } from "@/stores/editor-store";
import { playback } from "@/stores/playback";

/**
 * Sound: schedule the project's audio on the Web Audio clock and let that clock drive playback.
 * A new `loaded` value (the project was opened or reopened) starts a fresh engine.
 */
export function useProjectAudio(loaded: unknown): void {
  useEffect(() => {
    const engine = new AudioEngine(playback, () => useEditor.getState().project, projectAssets.resolve);
    engine.attach();
    engine.preload();
    let lastAudio: Project | null = useEditor.getState().project;
    const off = useEditor.subscribe((s) => {
      // Re-read the audio whenever a clip, a scene length or the scene order changes.
      if (!audioChanged(lastAudio, s.project)) return;
      lastAudio = s.project;
      engine.preload();
      if (playback.isPlaying()) void engine.start();
    });
    return () => {
      off();
      engine.detach();
    };
  }, [loaded]);
}
