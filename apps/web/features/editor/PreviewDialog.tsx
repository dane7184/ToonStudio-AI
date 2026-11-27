"use client";

import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { projectDuration, stageSize } from "@toonstudio/animation-engine";
import type { Project } from "@toonstudio/scene-schema";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AudioEngine } from "@/lib/audio/audio-engine";
import { projectAssets } from "@/stores/assets";
import { formatTime, PlaybackClock } from "@/stores/playback";
import { StageView } from "./StageView";

/** Plays the whole project from the start with its own clock, at the final framing. */
export function PreviewDialog({ project, open, onOpenChange }: { project: Project; open: boolean; onOpenChange(open: boolean): void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-auto max-w-[94vw] sm:max-w-[94vw]">
        <DialogHeader>
          <DialogTitle>Preview</DialogTitle>
          <DialogDescription>
            {project.name} · {project.aspectRatio} · {formatTime(projectDuration(project))}
          </DialogDescription>
        </DialogHeader>
        {open ? <PreviewPlayer project={project} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function PreviewPlayer({ project }: { project: Project }) {
  const clock = useMemo(() => new PlaybackClock(), []);
  const playing = useSyncExternalStore(clock.onState, clock.isPlaying, () => false);
  const rangeRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const duration = projectDuration(project);
  const stage = stageSize(project);
  const maxH = typeof window === "undefined" ? 600 : Math.max(240, window.innerHeight * 0.68);
  const maxW = typeof window === "undefined" ? 800 : Math.max(240, window.innerWidth * 0.86);
  const k = Math.min(maxH / stage.height, maxW / stage.width);
  const width = Math.round(stage.width * k);
  const height = Math.round(stage.height * k);

  useEffect(() => {
    clock.setDuration(duration);
    const engine = new AudioEngine(clock, () => project, projectAssets.resolve);
    engine.attach();
    engine.preload();
    const off = clock.onFrame((t) => {
      if (rangeRef.current) rangeRef.current.value = String(t);
      if (timeRef.current) timeRef.current.textContent = formatTime(t);
    });
    clock.seek(0);
    clock.play();
    return () => {
      off();
      clock.pause();
      engine.detach();
    };
  }, [clock, duration, project]);

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="overflow-hidden rounded-md bg-black" style={{ width, height }}>
        <StageView project={project} clock={clock} width={width} height={height} />
      </div>
      <div className="flex w-full items-center gap-2" style={{ minWidth: 320 }}>
        <Button size="icon-sm" onClick={() => clock.toggle()} aria-label={playing ? "Pause" : "Play"}>
          {playing ? <Pause /> : <Play />}
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={() => { clock.seek(0); clock.play(); }} aria-label="Restart">
          <RotateCcw />
        </Button>
        <input
          ref={rangeRef}
          type="range"
          aria-label="Preview position"
          className="min-w-0 flex-1 accent-[var(--primary)]"
          min={0}
          max={duration}
          step={0.01}
          defaultValue={0}
          onChange={(e) => {
            clock.pause();
            clock.seek(Number(e.target.value));
          }}
        />
        <span className="font-mono text-xs tabular-nums">
          <span ref={timeRef}>0:00.00</span> / {formatTime(duration)}
        </span>
      </div>
    </div>
  );
}
