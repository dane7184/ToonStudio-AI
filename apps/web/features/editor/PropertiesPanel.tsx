"use client";

import { ArrowDownToLine, ArrowUpToLine, ChevronDown, ChevronUp, Copy, Diamond, FlipHorizontal2, Plus, Trash2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { memo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { cameraAt, CLIPS, CLOTHING_COLORS, EASE_OPTIONS, EXPRESSIONS, HAIR_COLORS, mergePalette, objectTransformAt, SKIN_TONES } from "@toonstudio/animation-engine";
import { getCharacter } from "@toonstudio/character-assets";
import {
  TEXT_ANIMATIONS, TEXT_STYLES, TRANSITION_TYPES,
  type AnimationId, type CharacterObject, type ExpressionId, type HolderHand, type KeyframeProp, type PropObject, type Scene, type SceneObject, type TextObject,
} from "@toonstudio/scene-schema";
import type { AspectRatio } from "@toonstudio/shared-types";
import { Tip } from "@/components/tip";
import { Button } from "@/components/ui/button";
import { addKeyframe, isAnimated, keyframeAt, removeKeyframe, setAnimatable } from "@/lib/keyframes";
import { applyCameraPreset, applyMotionPreset, CAMERA_PRESETS, currentOutfit, MOTION_PRESETS, OUTFIT_PRESETS } from "@/lib/presets";
import { cn } from "@/lib/utils";
import { listVoices } from "@/services/audio-service";
import { activeSceneStart, activeSceneTime, useActiveScene, useEditor, useSelectedObject } from "@/stores/editor-store";
import { playback } from "@/stores/playback";
import { useTimelineSelection, type SegmentRef } from "@/stores/timeline-selection";

const inputClass =
  "h-7 w-full min-w-0 rounded-md border border-input bg-background/60 px-2 text-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50";

/** Playhead time inside the active scene, updated at most ~8x per second while playing. */
function useSceneTime(): number {
  return useSyncExternalStore(
    (cb) => {
      let last = 0;
      const off = playback.onFrame(() => {
        const now = performance.now();
        if (!playback.isPlaying() || now - last > 120) {
          last = now;
          cb();
        }
      });
      const offState = playback.onState(cb);
      return () => {
        off();
        offState();
      };
    },
    () => Math.round(activeSceneTime() * 100) / 100,
    () => 0,
  );
}

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="border-b px-3 py-3">
      <div className="mb-2 flex h-5 items-center justify-between">
        <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
        {action}
      </div>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid grid-cols-[76px_1fr] items-center gap-2">
      <span className="truncate text-xs text-muted-foreground">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5">{children}</span>
    </label>
  );
}

/** Number input that keeps the user's text while typing and commits valid values live. */
function Num({ value, onChange, min, max, step = 1, suffix, disabled }: { value: number; onChange(v: number): void; min?: number; max?: number; step?: number; suffix?: string; disabled?: boolean }) {
  const shown = Number.isInteger(step) ? Math.round(value).toString() : (Math.round(value * 100) / 100).toString();
  const [text, setText] = useState(shown);
  const [focused, setFocused] = useState(false);
  return (
    <span className="relative flex min-w-0 flex-1 items-center">
      <input
        type="number"
        className={cn(inputClass, suffix && "pr-6")}
        value={focused ? text : shown}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onFocus={() => {
          setText(shown);
          setFocused(true);
        }}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value !== "" && Number.isFinite(v)) onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v)));
        }}
      />
      {suffix ? <span className="pointer-events-none absolute right-2 text-[10px] text-muted-foreground">{suffix}</span> : null}
    </span>
  );
}

function Range({ value, onChange, min, max, step }: { value: number; onChange(v: number): void; min: number; max: number; step: number }) {
  return <input type="range" className="h-1.5 min-w-0 flex-1 accent-[var(--primary)]" value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} />;
}

function Select<T extends string>({ value, onChange, options, disabled }: { value: T; onChange(v: T): void; options: readonly (T | { value: T; label: string })[]; disabled?: boolean }) {
  return (
    <select className={inputClass} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => {
        const opt = typeof o === "string" ? { value: o, label: o.charAt(0).toUpperCase() + o.slice(1).replace(/-/g, " ") } : o;
        return (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        );
      })}
    </select>
  );
}

function Swatches({ colors, value, onChange, label }: { colors: string[]; value: string; onChange(c: string): void; label: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`${label} ${c}`}
          aria-pressed={value.toLowerCase() === c}
          onClick={() => onChange(c)}
          className={cn("size-5 rounded-full border border-black/25", value.toLowerCase() === c && "ring-2 ring-primary ring-offset-1 ring-offset-background")}
          style={{ background: c }}
        />
      ))}
      <input type="color" aria-label={`${label} custom colour`} value={value} onChange={(e) => onChange(e.target.value)} className="size-5 cursor-pointer rounded border-0 bg-transparent p-0" />
    </div>
  );
}

export function PropertiesPanel() {
  const obj = useSelectedObject();
  const checkpoint = useEditor((s) => s.checkpoint);
  // One undo step per interaction: snapshot when a control is grabbed or focused.
  return (
    <div className="flex h-full flex-col bg-sidebar" onPointerDownCapture={checkpoint} onFocusCapture={checkpoint}>
      <div className="flex h-9 shrink-0 items-center border-b px-3 font-medium">{obj ? "Properties" : "Scene"}</div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ClipInspector />
        {obj ? <ObjectProperties key={obj.id} obj={obj} /> : <SceneProperties />}
      </div>
    </div>
  );
}

const live = { history: false } as const;

/** memo comparator: re-render only when one of these fields of `obj` changed (a drag changes none of them). */
function sameFields<T extends object>(fields: readonly (keyof T)[]) {
  return (a: { obj: T }, b: { obj: T }) => fields.every((f) => a.obj[f] === b.obj[f]);
}

/** A select that performs an action and returns to its placeholder. */
function PresetSelect({ placeholder, options, onPick, testId }: { placeholder: string; options: { id: string; name: string }[]; onPick(id: string): void; testId?: string }) {
  return (
    <select
      className={inputClass}
      value=""
      data-testid={testId}
      aria-label={placeholder}
      onChange={(ev) => {
        if (ev.target.value) onPick(ev.target.value);
      }}
    >
      <option value="">{placeholder}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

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

/** Properties of the clip selected on the timeline (an animation, expression or audio clip). */
function ClipInspector() {
  const ref = useTimelineSelection((s) => s.segment);
  const scene = useActiveScene();
  if (!ref || !scene) return null;
  const owner = scene.objects.find((o) => o.id === ref.objectId);
  const anim = ref.kind === "anim" && owner?.type === "character" ? owner.animations.find((a) => a.id === ref.id) : undefined;
  const expression = ref.kind === "expr" && owner?.type === "character" ? owner.expressions.find((x) => x.id === ref.id) : undefined;
  const audio = ref.kind === "audio" ? scene.audio.find((a) => a.id === ref.id) : undefined;
  const clip = anim ?? expression ?? audio;
  if (!clip) return null;
  return <ClipFields key={ref.id} segRef={ref} sceneDuration={scene.duration} title={anim ? `Animation clip · ${owner?.name}` : expression ? `Expression clip · ${owner?.name}` : "Audio clip"} anim={anim} expression={expression} audio={audio} />;
}

function ClipFields({ segRef, sceneDuration, title, anim, expression, audio }: { segRef: SegmentRef; sceneDuration: number; title: string; anim?: CharacterObject["animations"][number]; expression?: CharacterObject["expressions"][number]; audio?: Scene["audio"][number] }) {
  const clip = (anim ?? expression ?? audio)!;
  const e = useEditor.getState;
  const editAnim = (recipe: (a: CharacterObject["animations"][number]) => void) => e().mutateObject(segRef.objectId ?? "", (o) => { const a = o.type === "character" ? o.animations.find((x) => x.id === segRef.id) : undefined; if (a) recipe(a); }, live);
  const editExpr = (recipe: (x: CharacterObject["expressions"][number]) => void) => e().mutateObject(segRef.objectId ?? "", (o) => { const x = o.type === "character" ? o.expressions.find((y) => y.id === segRef.id) : undefined; if (x) recipe(x); }, live);
  const editAudio = (recipe: (a: Scene["audio"][number]) => void) => e().mutateScene((s) => { const a = s.audio.find((x) => x.id === segRef.id); if (a) recipe(a); }, live);
  const timing = (recipe: (c: { start: number; duration: number }) => void) => (anim ? editAnim(recipe) : expression ? editExpr(recipe) : editAudio(recipe));
  const maxLength = audio?.sourceDuration ? Math.max(0.1, audio.sourceDuration - audio.offset) : 600;
  return (
    <div data-testid="clip-inspector">
      <Section
        title={title}
        action={
          <Button variant="ghost" size="xs" onClick={() => useTimelineSelection.getState().set(null)}>
            Close
          </Button>
        }
      >
        {anim ? (
          <Row label="Clip">
            <Select value={anim.clip} options={Object.values(CLIPS).map((x) => ({ value: x.id as AnimationId, label: x.name }))} onChange={(v) => editAnim((a) => void (a.clip = v))} />
          </Row>
        ) : null}
        {expression ? (
          <Row label="Expression">
            <Select value={expression.expression} options={Object.values(EXPRESSIONS).map((x) => ({ value: x.id as ExpressionId, label: x.name }))} onChange={(v) => editExpr((x) => void (x.expression = v))} />
          </Row>
        ) : null}
        <Row label="Starts at">
          <Num value={clip.start} min={0} max={Math.max(0, sceneDuration - 0.1)} step={0.05} suffix="s" onChange={(v) => timing((c) => void (c.start = v))} />
        </Row>
        <Row label="Length">
          <Num value={clip.duration} min={0.1} max={maxLength} step={0.05} suffix="s" onChange={(v) => timing((c) => void (c.duration = v))} />
        </Row>
        {anim ? (
          <>
            <Row label="Speed">
              <Range value={anim.speed} min={0.25} max={3} step={0.05} onChange={(v) => editAnim((a) => void (a.speed = v))} />
              <span className="w-10 shrink-0 text-right text-xs tabular-nums" data-testid="clip-speed">{anim.speed.toFixed(2)}x</span>
            </Row>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={anim.loop} onChange={(ev) => editAnim((a) => void (a.loop = ev.target.checked))} /> Repeat for the whole clip
            </label>
          </>
        ) : null}
        {audio ? (
          <>
            <Row label="Volume">
              <Range value={audio.volume} min={0} max={2} step={0.05} onChange={(v) => editAudio((a) => void (a.volume = v))} />
              <span className="w-10 shrink-0 text-right text-xs tabular-nums">{Math.round(audio.volume * 100)}%</span>
            </Row>
            <Row label="Fade in">
              <Num value={audio.fadeIn} min={0} max={audio.duration} step={0.1} suffix="s" onChange={(v) => editAudio((a) => void (a.fadeIn = v))} />
            </Row>
            <Row label="Fade out">
              <Num value={audio.fadeOut} min={0} max={audio.duration} step={0.1} suffix="s" onChange={(v) => editAudio((a) => void (a.fadeOut = v))} />
            </Row>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={audio.muted} onChange={(ev) => editAudio((a) => void (a.muted = ev.target.checked))} /> Muted
            </label>
          </>
        ) : null}
        <p className="text-[11px] text-muted-foreground">Ctrl+C / Ctrl+V copies this clip; pasted clips land at the playhead.</p>
      </Section>
    </div>
  );
}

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

function ObjectProperties({ obj }: { obj: SceneObject }) {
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

const CharacterProperties = memo(function CharacterProperties({ obj }: { obj: CharacterObject }) {
  const rig = getCharacter(obj.characterId);
  const edit = (recipe: (o: CharacterObject) => void) => useEditor.getState().mutateObject(obj.id, (o) => { if (o.type === "character") recipe(o); }, live);
  const voices = useQuery({ queryKey: ["voices"], queryFn: listVoices, staleTime: 60_000, retry: false });
  if (!rig) return null;
  const palette = mergePalette(rig.palette, obj.customization);
  return (
    <>
      <Section title="Performance">
        <Row label="Expression">
          <Select value={obj.expression} options={Object.values(EXPRESSIONS).map((x) => ({ value: x.id as ExpressionId, label: x.name }))} onChange={(v) => edit((o) => void (o.expression = v))} />
        </Row>
        <Row label="Animation">
          <Select value={obj.animation} options={Object.values(CLIPS).map((x) => ({ value: x.id as AnimationId, label: x.name }))} onChange={(v) => edit((o) => void (o.animation = v))} />
        </Row>
        <p className="text-[11px] text-muted-foreground">Defaults used whenever no clip on the timeline is active. Add timed clips from the Animations and Expressions panels.</p>
      </Section>
      <Section
        title="Appearance"
        action={
          Object.keys(obj.customization).length ? (
            <Button variant="ghost" size="xs" onClick={() => edit((o) => void (o.customization = {}))}>
              Reset
            </Button>
          ) : null
        }
      >
        <Row label="Outfit">
          <select className={inputClass} value={currentOutfit(obj.customization) ?? ""} aria-label="Outfit preset" data-testid="outfit-preset" onChange={(ev) => { const preset = OUTFIT_PRESETS.find((p) => p.id === ev.target.value); if (preset) edit((o) => void Object.assign(o.customization, preset.colors)); }}>
            <option value="">{Object.keys(obj.customization).some((k) => k !== "hairStyle" && k !== "skin" && k !== "hair") ? "Custom colours" : "Original"}</option>
            {OUTFIT_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>
        </Row>
        <Row label={rig.hairLabel ?? "Hairstyle"}>
          <Select value={obj.customization.hairStyle ?? rig.slots.hair} options={rig.hairStyles.map((h) => ({ value: h.id, label: h.name }))} onChange={(v) => edit((o) => void (o.customization.hairStyle = v))} />
        </Row>
        <Row label="Skin">
          <Swatches label="Skin" colors={SKIN_TONES} value={palette.skin} onChange={(c) => edit((o) => void (o.customization.skin = c))} />
        </Row>
        <Row label="Hair">
          <Swatches label="Hair" colors={HAIR_COLORS} value={palette.hair} onChange={(c) => edit((o) => void (o.customization.hair = c))} />
        </Row>
        <Row label="Top">
          <Swatches label="Top" colors={CLOTHING_COLORS} value={palette.top} onChange={(c) => edit((o) => void (o.customization.top = c))} />
        </Row>
        <Row label="Bottom">
          <Swatches label="Bottom" colors={CLOTHING_COLORS} value={palette.bottom} onChange={(c) => edit((o) => void (o.customization.bottom = c))} />
        </Row>
        <Row label="Shoes">
          <Swatches label="Shoes" colors={CLOTHING_COLORS.slice(6)} value={palette.shoes} onChange={(c) => edit((o) => void (o.customization.shoes = c))} />
        </Row>
        <Row label="Accent">
          <Swatches label="Accent" colors={CLOTHING_COLORS.slice(0, 8)} value={palette.accent} onChange={(c) => edit((o) => void (o.customization.accent = c))} />
        </Row>
        <Button
          variant="outline"
          size="sm"
          data-testid="look-everywhere"
          onClick={() => {
            // Every scene has its own copy of a character; this keeps one person looking the same throughout the video.
            let changed = 0;
            useEditor.getState().mutate((draft) => {
              for (const scene of draft.scenes)
                for (const o of scene.objects)
                  if (o.type === "character" && o.characterId === obj.characterId && o.id !== obj.id) {
                    o.customization = { ...obj.customization };
                    changed++;
                  }
            }, live);
            if (changed) toast.success(`Look applied to ${changed} other ${rig.name}${changed === 1 ? "" : "s"} in the project.`);
            else toast.info(`There is no other ${rig.name} in the project.`);
          }}
        >
          Use this look for every {rig.name}
        </Button>
      </Section>
      <Section title="Voice">
        <Row label="Voice">
          <select className={inputClass} value={obj.voiceId ?? ""} onChange={(ev) => edit((o) => void (o.voiceId = ev.target.value || null))} aria-label="Voice">
            <option value="">Automatic ({rig.voice ?? "any"})</option>
            {obj.voiceId && !voices.data?.voices.some((v) => v.id === obj.voiceId) ? <option value={obj.voiceId}>{obj.voiceId} (not installed)</option> : null}
            {(voices.data?.voices ?? []).map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Speed">
          <Range value={obj.voiceSpeed} min={0.5} max={2} step={0.05} onChange={(v) => edit((o) => void (o.voiceSpeed = v))} />
          <span className="w-10 shrink-0 text-right text-xs tabular-nums">{obj.voiceSpeed.toFixed(2)}x</span>
        </Row>
        <p className="text-[11px] text-muted-foreground">Used when you generate speech for this character in the Audio panel.</p>
      </Section>
    </>
  );
}, sameFields<CharacterObject>(["id", "characterId", "customization", "expression", "animation", "voiceId", "voiceSpeed"]));

const PropProperties = memo(function PropProperties({ obj }: { obj: PropObject }) {
  // A flat [id, name, z, ...] list compared by value, so moving things around the scene does not re-render this section.
  const flat = useEditor(useShallow((s) => (s.project?.scenes.find((sc) => sc.id === s.activeSceneId)?.objects ?? []).filter((o) => o.type === "character").flatMap((o) => [o.id, o.name, o.z])));
  const characters: { id: string; name: string; z: number }[] = [];
  for (let i = 0; i < flat.length; i += 3) characters.push({ id: flat[i] as string, name: flat[i + 1] as string, z: flat[i + 2] as number });
  const hold = (holderId: string | null) => {
    const e = useEditor.getState();
    e.mutateObject(obj.id, (o) => { if (o.type === "prop") o.holderId = holderId; }, live);
    // Something in a hand is drawn in front of the body.
    const holder = characters.find((c) => c.id === holderId);
    if (holder && obj.z <= holder.z) e.reorderObject(obj.id, "front");
  };
  return (
    <Section title="Held by">
      <Row label="Character">
        <Select value={obj.holderId ?? ""} options={[{ value: "", label: "Nobody (stands on the stage)" }, ...characters.map((c) => ({ value: c.id, label: c.name }))]} onChange={(v) => hold(v || null)} />
      </Row>
      {obj.holderId ? (
        <Row label="Hand">
          <Select value={obj.holderHand} options={[{ value: "right" as HolderHand, label: "Right of screen" }, { value: "left" as HolderHand, label: "Left of screen" }]} onChange={(v) => useEditor.getState().mutateObject(obj.id, (o) => { if (o.type === "prop") o.holderHand = v; }, live)} />
        </Row>
      ) : null}
      <p className="text-[11px] text-muted-foreground">
        {obj.holderId
          ? "The prop follows this hand through every animation. Scale and rotation still apply; position is taken from the hand. Eating and Drinking use the hand on the right of the screen (the left one if the character is flipped)."
          : characters.length
            ? "Put the prop in a character's hand so it moves with them, e.g. a cup while Drinking."
            : "Add a character to the scene to put this prop in their hand."}
      </p>
    </Section>
  );
}, sameFields<PropObject>(["id", "holderId", "holderHand", "z"]));

const TextProperties = memo(function TextProperties({ obj }: { obj: TextObject }) {
  const edit = (recipe: (o: TextObject) => void) => useEditor.getState().mutateObject(obj.id, (o) => { if (o.type === "text") recipe(o); }, live);
  // A flat [id, name, id, name, ...] list compared by value, so moving things around the scene does not re-render this section.
  const pairs = useEditor(useShallow((s) => (s.project?.scenes.find((sc) => sc.id === s.activeSceneId)?.objects ?? []).filter((o) => o.type === "character").flatMap((o) => [o.id, o.name])));
  const characters = pairs.flatMap((id, i) => (i % 2 === 0 ? [{ id, name: pairs[i + 1] }] : []));
  const bubble = obj.style === "speech" || obj.style === "thought";
  return (
    <Section title="Text">
      <textarea className={cn(inputClass, "h-20 resize-y py-1.5")} value={obj.text} maxLength={2000} aria-label="Text" onChange={(ev) => edit((o) => void (o.text = ev.target.value))} />
      <Row label="Style">
        <Select value={obj.style} options={TEXT_STYLES.map((x) => ({ value: x, label: { plain: "Plain", title: "Title", subtitle: "Subtitle", speech: "Speech bubble", thought: "Thought bubble" }[x] }))} onChange={(v) => edit((o) => void (o.style = v))} />
      </Row>
      <Row label="Size">
        <Range value={obj.fontSize} min={16} max={200} step={1} onChange={(v) => edit((o) => void (o.fontSize = v))} />
        <span className="w-14 shrink-0">
          <Num value={obj.fontSize} min={8} max={400} onChange={(v) => edit((o) => void (o.fontSize = v))} />
        </span>
      </Row>
      <Row label="Width">
        <Range value={obj.maxWidth} min={0.15} max={1} step={0.01} onChange={(v) => edit((o) => void (o.maxWidth = v))} />
        <span className="w-10 shrink-0 text-right text-xs tabular-nums">{Math.round(obj.maxWidth * 100)}%</span>
      </Row>
      {!bubble ? (
        <Row label="Colour">
          <Swatches label="Text" colors={["#ffffff", "#2b2440", "#ffd166", "#7c5cff", "#e5484d", "#22b8a6"]} value={obj.color} onChange={(c) => edit((o) => void (o.color = c))} />
        </Row>
      ) : null}
      {!bubble ? (
        <Row label="Background">
          <label className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
            <input type="checkbox" checked={obj.background !== null} aria-label="Text background" onChange={(ev) => edit((o) => void (o.background = ev.target.checked ? (o.style === "subtitle" ? "#000000" : "#7c5cff") : null))} /> On
          </label>
          {obj.background !== null ? <Swatches label="Background" colors={["#000000", "#ffffff", "#7c5cff", "#ffd166", "#e5484d"]} value={obj.background} onChange={(c) => edit((o) => void (o.background = c))} /> : null}
        </Row>
      ) : null}
      <Row label="Align">
        <Select value={obj.align} options={["left", "center", "right"] as const} onChange={(v) => edit((o) => void (o.align = v))} />
      </Row>
      <Row label="Entrance">
        <Select value={obj.animation} options={TEXT_ANIMATIONS} onChange={(v) => edit((o) => void (o.animation = v))} />
      </Row>
      {bubble ? (
        <Row label="Speaker">
          <Select value={obj.targetId ?? ""} options={[{ value: "", label: "Nobody (no tail)" }, ...characters.map((c) => ({ value: c.id, label: c.name }))]} onChange={(v) => edit((o) => void (o.targetId = v || null))} />
        </Row>
      ) : null}
    </Section>
  );
}, sameFields<TextObject>(["id", "text", "style", "fontSize", "maxWidth", "color", "background", "align", "animation", "targetId"]));

function SceneProperties() {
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
