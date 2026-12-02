"use client";

import { Plus, Trash2 } from "lucide-react";
import { cameraAt } from "@toonstudio/animation-engine";
import { TRANSITION_TYPES, type Scene } from "@toonstudio/scene-schema";
import type { AspectRatio } from "@toonstudio/shared-types";
import { Button } from "@/components/ui/button";
import { applyCameraPreset, CAMERA_PRESETS } from "@/lib/presets";
import { cn } from "@/lib/utils";
import { activeSceneStart, activeSceneTime, useActiveScene, useEditor } from "@/stores/editor-store";
import { playback } from "@/stores/playback";
import { inputClass, live, Num, PresetSelect, Range, Row, Section, Select, Swatches, useSceneTime } from "./controls";

/** Shown when nothing is selected: the scene, its transition and camera, and the project's format. */
export function SceneProperties() {
  const scene = useActiveScene();
  const project = useEditor((s) => s.project);
  const sceneIndex = useEditor((s) => s.project?.scenes.findIndex((sc) => sc.id === s.activeSceneId) ?? 0);
  const t = useSceneTime();
  const e = useEditor.getState;
  if (!scene || !project) return null;
  const edit = (recipe: (s: Scene) => void) => e().mutateScene(recipe, live);
  const cam = cameraAt(scene, t);
  const camKey = scene.camera.find((k) => Math.abs(k.t - t) <= 0.04);
  const setCam = (patch: Partial<{ x: number; y: number; zoom: number }>) =>
    edit((s) => {
      const time = Math.round(activeSceneTime() * 100) / 100;
      const current = cameraAt(s, time);
      const existing = s.camera.find((k) => Math.abs(k.t - time) <= 0.04);
      if (existing) Object.assign(existing, patch);
      else {
        s.camera.push({ t: s.camera.length === 0 ? 0 : time, ...current, ...patch });
        s.camera.sort((a, b) => a.t - b.t);
      }
    });
  return (
    <>
      <Section title="Scene">
        <Row label="Name">
          <input className={inputClass} value={scene.name} maxLength={120} onChange={(ev) => edit((s) => void (s.name = ev.target.value))} />
        </Row>
        <Row label="Duration">
          <Num value={scene.duration} min={0.5} max={600} step={0.5} suffix="s" onChange={(v) => edit((s) => void (s.duration = v))} />
        </Row>
        <Row label="Backdrop">
          <Swatches label="Backdrop" colors={["#1e1b2e", "#ffffff", "#bfe3ff", "#ffe9c7", "#cdebc5", "#f7c6d9"]} value={scene.backgroundColor} onChange={(c) => edit((s) => void (s.backgroundColor = c))} />
        </Row>
        <Button variant="outline" size="sm" onClick={() => e().setLeftPanel("backgrounds")}>
          Change background…
        </Button>
      </Section>
      <Section title="Transition in">
        {sceneIndex === 0 ? (
          <p className="text-[11px] text-muted-foreground">The first scene has nothing to transition from.</p>
        ) : (
          <>
            <Row label="Type">
              <Select value={scene.transition.type} options={TRANSITION_TYPES} onChange={(v) => edit((s) => void (s.transition.type = v))} />
            </Row>
            <Row label="Duration">
              <Range value={scene.transition.duration} min={0.1} max={2} step={0.05} onChange={(v) => edit((s) => void (s.transition.duration = v))} />
              <span className="w-10 shrink-0 text-right text-xs tabular-nums">{scene.transition.duration.toFixed(2)}s</span>
            </Row>
          </>
        )}
      </Section>
      <Section
        title="Camera"
        action={
          scene.camera.length ? (
            <Button variant="ghost" size="xs" onClick={() => edit((s) => void (s.camera = []))}>
              Reset
            </Button>
          ) : null
        }
      >
        <Row label="Move">
          <PresetSelect placeholder="Choose a camera move…" testId="camera-preset" options={CAMERA_PRESETS} onPick={(id) => edit((s) => void applyCameraPreset(s, id, e().selectedId))} />
        </Row>
        <Row label="Zoom">
          <Range value={cam.zoom} min={0.5} max={3} step={0.01} onChange={(v) => setCam({ zoom: v })} />
          <span className="w-10 shrink-0 text-right text-xs tabular-nums">{cam.zoom.toFixed(2)}x</span>
        </Row>
        <Row label="Pan X">
          <Range value={cam.x} min={0} max={1} step={0.005} onChange={(v) => setCam({ x: v })} />
          <span className="w-10 shrink-0 text-right text-xs tabular-nums">{Math.round(cam.x * 100)}%</span>
        </Row>
        <Row label="Pan Y">
          <Range value={cam.y} min={0} max={1} step={0.005} onChange={(v) => setCam({ y: v })} />
          <span className="w-10 shrink-0 text-right text-xs tabular-nums">{Math.round(cam.y * 100)}%</span>
        </Row>
        <p className="text-[11px] text-muted-foreground">
          {scene.camera.length <= 1
            ? "Move the playhead and change a value to animate the camera between two points."
            : `${scene.camera.length} camera keyframes${camKey ? " (one at the playhead)" : ""}. Changes apply at the playhead.`}
        </p>
        {scene.camera.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {scene.camera.map((k) => (
              <span key={k.t} className={cn("flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]", Math.abs(k.t - t) <= 0.04 && "border-primary text-primary")}>
                <button type="button" onClick={() => playback.seek(activeSceneStart() + k.t)}>
                  {k.t.toFixed(2)}s · {k.zoom.toFixed(2)}x
                </button>
                <button type="button" aria-label={`Delete camera keyframe at ${k.t}s`} onClick={() => edit((s) => void (s.camera = s.camera.filter((c) => c.t !== k.t)))}>
                  <Trash2 className="size-3" />
                </button>
              </span>
            ))}
            {!camKey ? (
              <Button variant="outline" size="xs" onClick={() => setCam({})}>
                <Plus /> Key here
              </Button>
            ) : null}
          </div>
        ) : null}
      </Section>
      <Section title="Project">
        <Row label="Aspect ratio">
          <Select value={project.aspectRatio} options={["9:16", "16:9", "1:1"] as const} onChange={(v: AspectRatio) => e().mutate((d) => void (d.aspectRatio = v), live)} />
        </Row>
        <Row label="Frame rate">
          <Select value={String(project.fps) as "24" | "30"} options={[{ value: "24", label: "24 fps" }, { value: "30", label: "30 fps" }]} onChange={(v) => e().mutate((d) => void (d.fps = v === "24" ? 24 : 30), live)} />
        </Row>
      </Section>
    </>
  );
}
