"use client";

import { ArrowDownToLine, ArrowUpToLine, ChevronDown, ChevronUp, Copy, Diamond, FlipHorizontal2, Trash2 } from "lucide-react";
import { memo } from "react";
import { toast } from "sonner";
import { EASE_OPTIONS, objectTransformAt } from "@toonstudio/animation-engine";
import type { KeyframeProp, SceneObject } from "@toonstudio/scene-schema";
import { Tip } from "@/components/tip";
import { Button } from "@/components/ui/button";
import { addKeyframe, isAnimated, keyframeAt, removeKeyframe, setAnimatable } from "@/lib/keyframes";
import { applyMotionPreset, MOTION_PRESETS } from "@/lib/presets";
import { cn } from "@/lib/utils";
import { activeSceneStart, activeSceneTime, useEditor } from "@/stores/editor-store";
import { playback } from "@/stores/playback";
import { CharacterProperties } from "./CharacterProperties";
import { inputClass, live, Num, PresetSelect, Range, Row, sameFields, Section, Select, useSceneTime } from "./controls";
import { PropProperties } from "./PropProperties";
import { TextProperties } from "./TextProperties";

/** Ready-made moves, written as ordinary keyframes that can be adjusted afterwards. */
const MotionSection = memo(function MotionSection({ obj }: { obj: SceneObject }) {
  const apply = (presetId: string) => {
    const s = useEditor.getState();
    const scene = s.project?.scenes.find((sc) => sc.id === s.activeSceneId);
    if (!scene) return;
    let at: number | null = null;
    s.mutateObject(obj.id, (o) => void (at = applyMotionPreset(o, presetId, scene.duration, activeSceneTime())), live);
    if (at === null) toast.info("The object is on stage too briefly for this move.");
    else playback.seek(activeSceneStart() + at);
  };
  const of = (kind: "enter" | "exit" | "emphasis") => MOTION_PRESETS.filter((m) => m.kind === kind);
  return (
    <Section
      title="Motion"
      action={
        obj.keyframes.length ? (
          <Button variant="ghost" size="xs" onClick={() => useEditor.getState().mutateObject(obj.id, (o) => void (o.keyframes = []), live)} data-testid="motion-clear">
            Clear {obj.keyframes.length} keyframe{obj.keyframes.length === 1 ? "" : "s"}
          </Button>
        ) : null
      }
    >
      <Row label="Entrance">
        <PresetSelect placeholder="Add when it appears…" options={of("enter")} onPick={apply} testId="motion-enter" />
      </Row>
      <Row label="Exit">
        <PresetSelect placeholder="Add before it hides…" options={of("exit")} onPick={apply} testId="motion-exit" />
      </Row>
      <Row label="Emphasis">
        <PresetSelect placeholder="Add at the playhead…" options={of("emphasis")} onPick={apply} testId="motion-emphasis" />
      </Row>
    </Section>
  );
}, (a, b) => a.obj.id === b.obj.id && a.obj.keyframes.length === b.obj.keyframes.length);

/** Name and arrange buttons. Does not depend on where the object is, so a drag does not re-render it. */
const ObjectHeader = memo(function ObjectHeader({ obj }: { obj: SceneObject }) {
  const e = useEditor.getState;
  const edit = (recipe: (o: SceneObject) => void) => e().mutateObject(obj.id, recipe, live);
  return (
      <Section title={obj.type === "character" ? "Character" : obj.type === "prop" ? "Prop" : "Text"}>
        <Row label="Name">
          <input className={inputClass} value={obj.name} maxLength={120} onChange={(ev) => edit((o) => void (o.name = ev.target.value))} />
        </Row>
        <div className="flex gap-1">
          <Tip label="Duplicate" shortcut="Ctrl+D">
            <Button variant="outline" size="icon-sm" onClick={() => e().duplicateObject(obj.id)} aria-label="Duplicate">
              <Copy />
            </Button>
          </Tip>
          {obj.type !== "text" ? (
            <Tip label="Flip horizontally">
              <Button variant={obj.flipX ? "secondary" : "outline"} size="icon-sm" aria-pressed={obj.flipX} onClick={() => edit((o) => { if (o.type !== "text") o.flipX = !o.flipX; })} aria-label="Flip horizontally">
                <FlipHorizontal2 />
              </Button>
            </Tip>
          ) : null}
          <span className="mx-1 w-px bg-border" />
          <Tip label="Bring to front">
            <Button variant="outline" size="icon-sm" onClick={() => e().reorderObject(obj.id, "front")} aria-label="Bring to front">
              <ArrowUpToLine />
            </Button>
          </Tip>
          <Tip label="Bring forward" shortcut="]">
            <Button variant="outline" size="icon-sm" onClick={() => e().reorderObject(obj.id, "forward")} aria-label="Bring forward">
              <ChevronUp />
            </Button>
          </Tip>
          <Tip label="Send backward" shortcut="[">
            <Button variant="outline" size="icon-sm" onClick={() => e().reorderObject(obj.id, "backward")} aria-label="Send backward">
              <ChevronDown />
            </Button>
          </Tip>
          <Tip label="Send to back">
            <Button variant="outline" size="icon-sm" onClick={() => e().reorderObject(obj.id, "back")} aria-label="Send to back">
              <ArrowDownToLine />
            </Button>
          </Tip>
          <span className="flex-1" />
          <Tip label="Delete" shortcut="Del">
            <Button variant="destructive" size="icon-sm" onClick={() => e().removeObject(obj.id)} aria-label="Delete">
              <Trash2 />
            </Button>
          </Tip>
        </div>
      </Section>
  );
}, (a, b) => a.obj.id === b.obj.id && a.obj.name === b.obj.name && a.obj.type === b.obj.type && ("flipX" in a.obj && a.obj.flipX) === ("flipX" in b.obj && b.obj.flipX));

const ObjectTiming = memo(function ObjectTiming({ obj }: { obj: SceneObject }) {
  const duration = useEditor((s) => s.project?.scenes.find((sc) => sc.id === s.activeSceneId)?.duration ?? 600);
  const scene = { duration };
  const edit = (recipe: (o: SceneObject) => void) => useEditor.getState().mutateObject(obj.id, recipe, live);
  return (
      <Section title="Timing">
        <Row label="Appears at">
          <Num value={obj.start} min={0} max={scene?.duration ?? 600} step={0.1} suffix="s" onChange={(v) => edit((o) => { o.start = Math.min(v, (o.end ?? scene?.duration ?? 600) - 0.1); })} />
        </Row>
        <Row label="Hides at">
          <Num value={obj.end ?? scene?.duration ?? 0} min={0.1} max={scene?.duration ?? 600} step={0.1} suffix="s" disabled={obj.end === null} onChange={(v) => edit((o) => { o.end = Math.max(v, o.start + 0.1); })} />
          <label className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
            <input type="checkbox" checked={obj.end === null} onChange={(ev) => edit((o) => { o.end = ev.target.checked ? null : (scene?.duration ?? o.start + 1); })} /> Scene end
          </label>
        </Row>
      </Section>
  );
}, sameFields<SceneObject>(["id", "start", "end"]));

export function ObjectProperties({ obj }: { obj: SceneObject }) {
  const t = useSceneTime();
  const e = useEditor.getState;
  const now = objectTransformAt(obj, t);
  const key = keyframeAt(obj, t);
  const edit = (recipe: (o: SceneObject) => void) => e().mutateObject(obj.id, recipe, live);
  const setProp = (prop: KeyframeProp, value: number) => edit((o) => setAnimatable(o, prop, value, activeSceneTime()));
  // A held prop sits in its holder's hand, so its own position does nothing.
  const held = obj.type === "prop" && obj.holderId !== null;
  const dot = (prop: KeyframeProp) =>
    isAnimated(obj, prop) ? <Diamond className={cn("size-3 shrink-0", key?.[prop] !== undefined ? "fill-primary text-primary" : "text-primary/60")} aria-label="Animated" /> : null;

  return (
    <>
      <ObjectHeader obj={obj} />

      <Section
        title="Transform"
        action={
          <Tip label={key ? "Remove keyframe at playhead" : "Add keyframe at playhead"} shortcut="K">
            <Button
              variant={key ? "secondary" : "ghost"}
              size="xs"
              onClick={() => e().mutateObject(obj.id, (o) => (keyframeAt(o, activeSceneTime()) ? removeKeyframe(o, activeSceneTime()) : addKeyframe(o, activeSceneTime())), live)}
            >
              <Diamond className={cn(key && "fill-primary text-primary")} /> {key ? "Keyframe" : "Add keyframe"}
            </Button>
          </Tip>
        }
      >
        <Row label="Position">
          <Num value={now.x * 100} step={0.5} suffix="X" disabled={held} onChange={(v) => setProp("x", v / 100)} />
          <Num value={now.y * 100} step={0.5} suffix="Y" disabled={held} onChange={(v) => setProp("y", v / 100)} />
          {dot("x") ?? dot("y")}
        </Row>
        <Row label="Scale">
          <Range value={now.scale} min={0.1} max={3} step={0.01} onChange={(v) => setProp("scale", v)} />
          <span className="w-[68px] shrink-0">
            <Num value={now.scale * 100} min={5} max={2000} suffix="%" onChange={(v) => setProp("scale", v / 100)} />
          </span>
          {dot("scale")}
        </Row>
        <Row label="Rotation">
          <Range value={now.rotation} min={-180} max={180} step={1} onChange={(v) => setProp("rotation", v)} />
          <span className="w-[68px] shrink-0">
            <Num value={now.rotation} suffix="°" onChange={(v) => setProp("rotation", v)} />
          </span>
          {dot("rotation")}
        </Row>
        <Row label="Opacity">
          <Range value={now.opacity} min={0} max={1} step={0.01} onChange={(v) => setProp("opacity", v)} />
          <span className="w-[68px] shrink-0">
            <Num value={now.opacity * 100} min={0} max={100} suffix="%" onChange={(v) => setProp("opacity", v / 100)} />
          </span>
          {dot("opacity")}
        </Row>
        {key ? (
          <Row label="Ease in">
            <Select value={(key.ease ?? "power1.inOut") as string} options={["power1.inOut", ...EASE_OPTIONS.filter((x) => x !== "power1.inOut")].map((x) => ({ value: x, label: x }))} onChange={(v) => edit((o) => { const k = keyframeAt(o, activeSceneTime()); if (k) k.ease = v; })} />
          </Row>
        ) : obj.keyframes.length ? (
          <p className="text-[11px] text-muted-foreground">Animated with {obj.keyframes.length} keyframe{obj.keyframes.length === 1 ? "" : "s"}. Changing an animated value here adds a keyframe at the playhead.</p>
        ) : null}
      </Section>

      <ObjectTiming obj={obj} />
      <MotionSection obj={obj} />

      {obj.type === "character" ? <CharacterProperties obj={obj} /> : null}
      {obj.type === "prop" ? <PropProperties obj={obj} /> : null}
      {obj.type === "text" ? <TextProperties obj={obj} /> : null}
    </>
  );
}
