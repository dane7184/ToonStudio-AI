"use client";

import { memo, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { startDrag } from "@/hooks/use-drag";
import { cn } from "@/lib/utils";
import { useEditor } from "@/stores/editor-store";
import { formatTime } from "@/stores/playback";
import { e } from "./shared";

/**
 * The whole video as a strip of scenes, each as wide as it is long: click to
 * open a scene, drag its right edge to change its length.
 */
export const SceneStrip = memo(function SceneStrip() {
  // [id, name, duration, ...] compared by value: only a change to a scene's name or length re-renders the strip.
  const flat = useEditor(useShallow((s) => s.project?.scenes.flatMap((sc) => [sc.id, sc.name, sc.duration]) ?? []));
  const activeId = useEditor((s) => s.activeSceneId);
  const strip = useRef<HTMLDivElement>(null);
  const scenes: { id: string; name: string; duration: number }[] = [];
  for (let i = 0; i < flat.length; i += 3) scenes.push({ id: flat[i] as string, name: flat[i + 1] as string, duration: flat[i + 2] as number });
  const total = scenes.reduce((sum, s) => sum + s.duration, 0);
  if (scenes.length === 0) return null;

  function resize(ev: React.PointerEvent, id: string, d0: number) {
    ev.stopPropagation();
    const perSecond = (strip.current?.clientWidth ?? 600) / Math.max(1, total);
    let started = false;
    startDrag(ev, {
      onMove(dx) {
        if (!started) {
          started = true;
          e().checkpoint();
        }
        const next = Math.min(600, Math.max(0.5, Math.round((d0 + dx / perSecond) * 10) / 10));
        e().mutate((draft) => {
          const scene = draft.scenes.find((s) => s.id === id);
          if (scene) scene.duration = next;
        }, { history: false });
      },
    });
  }

  return (
    <div ref={strip} className="flex h-6 shrink-0 items-stretch gap-px border-b bg-background/40 px-2" data-testid="scene-strip" aria-label="Scenes of the video">
      {scenes.map((scene, i) => (
        <div key={scene.id} className="relative min-w-6" style={{ flexGrow: scene.duration, flexBasis: 0 }}>
          <button
            type="button"
            aria-current={scene.id === activeId}
            title={`${i + 1}. ${scene.name} (${formatTime(scene.duration)})`}
            onClick={() => e().setActiveScene(scene.id)}
            className={cn("h-full w-full truncate rounded-sm px-1.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-muted", scene.id === activeId && "bg-primary/25 text-foreground")}
            data-testid="scene-strip-item"
          >
            {i + 1}. {scene.name} <span className="opacity-60">{formatTime(scene.duration)}</span>
          </button>
          <div className="absolute top-0 right-0 bottom-0 w-1.5 cursor-ew-resize rounded-r-sm bg-foreground/10 hover:bg-foreground/50" title="Drag to change the scene's length" onPointerDown={(ev) => resize(ev, scene.id, scene.duration)} />
        </div>
      ))}
    </div>
  );
});
