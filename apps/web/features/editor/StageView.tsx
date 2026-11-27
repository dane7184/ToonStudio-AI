"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import type { Project } from "@toonstudio/scene-schema";
import { StageRenderer } from "@/lib/stage/stage-renderer";
import { projectAssets } from "@/stores/assets";
import type { PlaybackClock } from "@/stores/playback";

interface Props {
  project: Project;
  clock: PlaybackClock;
  /** CSS size of the canvas. */
  width: number;
  height: number;
  /** Backing-store scale relative to CSS px (lower = faster preview). */
  quality?: number;
  onRenderer?(renderer: StageRenderer | null): void;
  /** Called after every draw (playback frame, seek, late texture). */
  onDraw?(): void;
}

/**
 * A <canvas> bound to a StageRenderer and a playback clock. React only
 * re-renders this when the size or the document changes; frames are pushed
 * straight from the clock to PixiJS.
 */
export function StageView({ project, clock, width, height, quality = 1, onRenderer, onDraw }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<StageRenderer | null>(null);
  const latest = useRef({ project, width, height, quality, onRenderer, onDraw });
  useLayoutEffect(() => {
    latest.current = { project, width, height, quality, onRenderer, onDraw };
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    // A fresh <canvas> per renderer: a WebGL context cannot be reused after
    // PixiJS destroys it (React StrictMode mounts effects twice in dev).
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "display:block;width:100%;height:100%";
    host.appendChild(canvas);
    let cancelled = false;
    let renderer: StageRenderer | null = null;
    let unsubscribe = () => {};
    const { width: w, height: h, quality: q } = latest.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * q;
    StageRenderer.create({ canvas, width: Math.max(2, w * dpr), height: Math.max(2, h * dpr), resolveAsset: projectAssets.resolve })
      .then((r) => {
        if (cancelled) {
          r.destroy();
          return;
        }
        renderer = r;
        rendererRef.current = r;
        r.onInvalidate = () => latest.current.onDraw?.();
        r.setProject(latest.current.project);
        r.render(clock.getTime());
        latest.current.onDraw?.();
        unsubscribe = clock.onFrame((t) => {
          r.render(t);
          latest.current.onDraw?.();
        });
        latest.current.onRenderer?.(r);
      })
      .catch((err) => console.error("[stage] could not start the renderer", err));
    return () => {
      cancelled = true;
      unsubscribe();
      latest.current.onRenderer?.(null);
      rendererRef.current = null;
      renderer?.destroy();
      canvas.remove();
    };
  }, [clock]);

  useEffect(() => {
    const r = rendererRef.current;
    if (!r) return;
    r.setProject(project);
    r.render(clock.getTime());
    latest.current.onDraw?.();
  }, [project, clock]);

  useEffect(() => {
    const r = rendererRef.current;
    if (!r) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * quality;
    r.resize(width * dpr, height * dpr);
    latest.current.onDraw?.();
  }, [width, height, quality]);

  return <div ref={hostRef} style={{ width, height }} />;
}
