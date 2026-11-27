"use client";

import { Diamond, Eye, EyeOff, Image as ImageIcon, Lock, LockOpen, Music, Pause, Play, Repeat, Scissors, Smile, Square, Type, User, Video, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { create } from "zustand";
import { drawOrder, EXPRESSIONS, getClip, objectEnd } from "@toonstudio/animation-engine";
import { newId, type Scene, type SceneObject } from "@toonstudio/scene-schema";
import { Tip } from "@/components/tip";
import { Waveform } from "@/features/audio/Waveform";
import { Button } from "@/components/ui/button";
import { startDrag } from "@/hooks/use-drag";
import { addKeyframe, keyframeAt, removeKeyframe } from "@/lib/keyframes";
import { cn } from "@/lib/utils";
import { projectAssets } from "@/stores/assets";
import { activeSceneStart, activeSceneTime, useActiveScene, useEditor } from "@/stores/editor-store";
import { formatTime, playback } from "@/stores/playback";

const LABEL_W = 176;
const ROW_H = 26;
const MIN_LEN = 0.1;
const r2 = (n: number) => Math.round(n * 100) / 100;
const snap = (t: number) => Math.round(t * 20) / 20;

type SegmentKind = "anim" | "expr" | "audio";
interface SegmentRef {
  kind: SegmentKind;
  objectId: string | null;
  id: string;
}

/** Selected clip on the timeline (separate from the selected stage object). */
export const useTimelineSelection = create<{ segment: SegmentRef | null; set(s: SegmentRef | null): void }>((set) => ({
  segment: null,
  set: (segment) => set({ segment }),
}));

function findSegment(scene: Scene, ref: SegmentRef): { start: number; duration: number } | undefined {
  if (ref.kind === "audio") return scene.audio.find((a) => a.id === ref.id);
  const obj = scene.objects.find((o) => o.id === ref.objectId);
  if (obj?.type !== "character") return undefined;
  return ref.kind === "anim" ? obj.animations.find((a) => a.id === ref.id) : obj.expressions.find((x) => x.id === ref.id);
}

/** Delete the selected timeline clip. Returns false when nothing was selected. */
export function deleteSelectedSegment(): boolean {
  const { segment, set } = useTimelineSelection.getState();
  if (!segment) return false;
  useEditor.getState().mutateScene((scene) => {
    if (segment.kind === "audio") scene.audio = scene.audio.filter((a) => a.id !== segment.id);
    const obj = scene.objects.find((o) => o.id === segment.objectId);
    if (obj?.type === "character") {
      if (segment.kind === "anim") obj.animations = obj.animations.filter((a) => a.id !== segment.id);
      if (segment.kind === "expr") obj.expressions = obj.expressions.filter((x) => x.id !== segment.id);
    }
  });
  set(null);
  return true;
}

/** Split the selected clip (or, failing that, the selected object's bar) at the playhead. */
export function splitAtPlayhead(): boolean {
  const editor = useEditor.getState();
  const t = r2(activeSceneTime());
  const { segment } = useTimelineSelection.getState();
  const scene = editor.project?.scenes.find((s) => s.id === editor.activeSceneId);
  if (!scene) return false;
  if (segment) {
    const seg = findSegment(scene, segment);
    if (!seg || t <= seg.start + MIN_LEN || t >= seg.start + seg.duration - MIN_LEN) return false;
    editor.mutateScene((s) => {
      if (segment.kind === "audio") {
        const a = s.audio.find((x) => x.id === segment.id);
        if (!a) return;
        const firstLen = t - a.start;
        s.audio.push({ ...a, id: newId("aud"), start: t, duration: r2(a.duration - firstLen), offset: a.offset + firstLen, fadeIn: 0 });
        a.duration = r2(firstLen);
        a.fadeOut = 0;
        return;
      }
      const obj = s.objects.find((o) => o.id === segment.objectId);
      if (obj?.type !== "character") return;
      if (segment.kind === "anim") {
        const a = obj.animations.find((x) => x.id === segment.id);
        if (!a) return;
        obj.animations.push({ ...a, id: newId("anim"), start: t, duration: r2(a.start + a.duration - t) });
        a.duration = r2(t - a.start);
      } else {
        const x = obj.expressions.find((y) => y.id === segment.id);
        if (!x) return;
        obj.expressions.push({ ...x, id: newId("expr"), start: t, duration: r2(x.start + x.duration - t) });
        x.duration = r2(t - x.start);
      }
    });
    return true;
  }
  const obj = scene.objects.find((o) => o.id === editor.selectedId);
  if (!obj) return false;
  const end = objectEnd(obj, scene.duration);
  if (t <= obj.start + MIN_LEN || t >= end - MIN_LEN) return false;
  editor.mutateScene((s) => {
    const o = s.objects.find((x) => x.id === obj.id);
    if (!o) return;
    const copy = JSON.parse(JSON.stringify(o)) as SceneObject;
    copy.id = newId("obj");
    copy.start = t;
    copy.z = o.z;
    if (copy.type === "character") {
      copy.animations.forEach((a) => (a.id = newId("anim")));
      copy.expressions.forEach((x) => (x.id = newId("expr")));
    }
    o.end = t;
    s.objects.splice(s.objects.indexOf(o) + 1, 0, copy);
  });
  return true;
}

export function toggleKeyframeAtPlayhead(): boolean {
  const editor = useEditor.getState();
  if (!editor.selectedId) return false;
  const t = activeSceneTime();
  editor.mutateObject(editor.selectedId, (o) => (keyframeAt(o, t) ? removeKeyframe(o, t) : addKeyframe(o, t)));
  return true;
}

function usePlaying(): boolean {
  return useSyncExternalStore(playback.onState, playback.isPlaying, () => false);
}

const ICONS = { character: User, prop: ImageIcon, text: Type } as const;
const BAR_COLORS = {
  character: "bg-violet-500/25 border-violet-400/60",
  prop: "bg-teal-500/25 border-teal-400/60",
  text: "bg-amber-500/25 border-amber-400/60",
} as const;

export function Timeline() {
  const scene = useActiveScene();
  const selectedId = useEditor((s) => s.selectedId);
  const segment = useTimelineSelection((s) => s.segment);
  const playing = usePlaying();
  const [pps, setPps] = useState(72);
  const [loop, setLoop] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);

  // Playhead + time readout are moved imperatively on every frame.
  useEffect(() => {
    const update = () => {
      const t = activeSceneTime();
      if (playheadRef.current) playheadRef.current.style.transform = `translateX(${LABEL_W + t * pps}px)`;
      if (timeRef.current) timeRef.current.textContent = formatTime(t);
      const sc = scrollRef.current;
      if (sc && playback.isPlaying()) {
        const x = LABEL_W + t * pps;
        if (x > sc.scrollLeft + sc.clientWidth - 40 || x < sc.scrollLeft + LABEL_W) sc.scrollLeft = Math.max(0, x - LABEL_W - 40);
      }
    };
    update();
    return playback.onFrame(update);
  }, [scene?.id, pps]);

  useEffect(() => {
    playback.loop = loop;
  }, [loop]);

  if (!scene) return null;
  const e = useEditor.getState;
  const duration = scene.duration;
  const width = LABEL_W + duration * pps + 120;
  const objects = drawOrder(scene).reverse();
  const audioTracks = [...new Set(scene.audio.map((a) => a.track))].sort((a, b) => a - b);

  function scrub(ev: React.PointerEvent) {
    const sc = scrollRef.current;
    if (!sc) return;
    const rect = sc.getBoundingClientRect();
    const seek = (clientX: number) => {
      const t = (clientX - rect.left + sc.scrollLeft - LABEL_W) / pps;
      playback.seek(activeSceneStart() + Math.min(duration - 0.001, Math.max(0, t)));
    };
    playback.pause();
    seek(ev.clientX);
    startDrag(ev, { onMove: (_dx, _dy, m) => seek(m.clientX) }, 0);
  }

  /** Generic horizontal drag in seconds with one undo step. */
  function dragTime(ev: React.PointerEvent, apply: (dt: number) => void, onClick?: () => void) {
    ev.stopPropagation();
    if (ev.button !== 0) return;
    let started = false;
    startDrag(ev, {
      onMove(dx) {
        if (!started) {
          started = true;
          e().checkpoint();
        }
        apply(dx / pps);
      },
      onEnd(moved) {
        if (!moved) onClick?.();
      },
    });
  }

  function objectBar(obj: SceneObject) {
    const end = objectEnd(obj, duration);
    const start0 = obj.start;
    const end0 = end;
    const move = (mode: "move" | "start" | "end") => (ev: React.PointerEvent) =>
      dragTime(
        ev,
        (dt) =>
          e().mutateObject(
            obj.id,
            (o) => {
              if (mode === "move") {
                const len = end0 - start0;
                const s = Math.min(Math.max(0, snap(start0 + dt)), duration - len);
                o.start = r2(s);
                o.end = o.end === null && s === start0 ? null : r2(s + len) >= duration ? null : r2(s + len);
              } else if (mode === "start") {
                o.start = r2(Math.min(Math.max(0, snap(start0 + dt)), end0 - MIN_LEN));
              } else {
                const v = Math.max(snap(end0 + dt), start0 + MIN_LEN);
                o.end = v >= duration ? null : r2(v);
              }
            },
            { history: false },
          ),
        () => {
          e().select(obj.id);
          useTimelineSelection.getState().set(null);
        },
      );
    return (
      <div
        className={cn("absolute top-[3px] bottom-[3px] cursor-grab rounded border", BAR_COLORS[obj.type], selectedId === obj.id && "border-primary ring-1 ring-primary")}
        style={{ left: obj.start * pps, width: Math.max(4, (end - obj.start) * pps) }}
        onPointerDown={move("move")}
        data-testid={`bar-${obj.id}`}
      >
        <div className="absolute top-0 bottom-0 left-0 w-1.5 cursor-ew-resize rounded-l bg-white/25 hover:bg-white/60" onPointerDown={move("start")} />
        <div className="absolute top-0 right-0 bottom-0 w-1.5 cursor-ew-resize rounded-r bg-white/25 hover:bg-white/60" onPointerDown={move("end")} />
      </div>
    );
  }

  function keyframes(obj: SceneObject) {
    return obj.keyframes.map((k) => (
      <button
        key={k.t}
        type="button"
        title={`Keyframe at ${k.t.toFixed(2)}s (drag to move, double-click to delete)`}
        aria-label={`Keyframe at ${k.t.toFixed(2)} seconds`}
        className="absolute top-1/2 z-[5] -translate-x-1/2 -translate-y-1/2 cursor-ew-resize text-primary"
        style={{ left: k.t * pps }}
        onDoubleClick={() => e().mutateObject(obj.id, (o) => removeKeyframe(o, k.t))}
        onPointerDown={(ev) => {
          // The keyframe is re-found by time on every move, so track where it currently is.
          const t0 = k.t;
          const tracker = { t: k.t };
          dragTime(
            ev,
            (dt) =>
              e().mutateObject(
                obj.id,
                (o) => {
                  const target = r2(Math.min(duration, Math.max(0, snap(t0 + dt))));
                  const item = o.keyframes.find((x) => x.t === tracker.t);
                  if (!item || o.keyframes.some((y) => y !== item && Math.abs(y.t - target) < 0.02)) return;
                  item.t = target;
                  tracker.t = target;
                  o.keyframes.sort((p, q) => p.t - q.t);
                },
                { history: false },
              ),
            () => {
              e().select(obj.id);
              playback.seek(activeSceneStart() + k.t);
            },
          );
        }}
      >
        <Diamond className="size-3 fill-current" />
      </button>
    ));
  }

  function segmentBlock(ref: SegmentRef, seg: { start: number; duration: number; src?: string; offset?: number }, label: string, color: string) {
    const selected = segment?.id === ref.id;
    const s0 = seg.start;
    const d0 = seg.duration;
    const mutateSeg = (fn: (target: { start: number; duration: number; offset?: number }) => void) =>
      e().mutateScene(
        (sc) => {
          const target = findSegment(sc, ref);
          if (target) fn(target);
        },
        { history: false },
      );
    const drag = (mode: "move" | "start" | "end") => (ev: React.PointerEvent) =>
      dragTime(
        ev,
        (dt) =>
          mutateSeg((target) => {
            if (mode === "move") target.start = r2(Math.min(Math.max(0, snap(s0 + dt)), Math.max(0, duration - d0)));
            else if (mode === "end") {
              let len = Math.max(MIN_LEN, Math.min(snap(s0 + d0 + dt), duration) - s0);
              // An audio clip cannot be stretched past the end of its file.
              const audio = target as { sourceDuration?: number | null; offset?: number };
              if (ref.kind === "audio" && audio.sourceDuration) len = Math.min(len, audio.sourceDuration - (audio.offset ?? 0));
              target.duration = r2(len);
            }
            else {
              const start = Math.min(Math.max(0, snap(s0 + dt)), s0 + d0 - MIN_LEN);
              if (ref.kind === "audio" && target.offset !== undefined) target.offset = Math.max(0, r2(target.offset + (start - target.start)));
              target.start = r2(start);
              target.duration = r2(s0 + d0 - start);
            }
          }),
        () => {
          useTimelineSelection.getState().set(ref);
          if (ref.objectId) e().select(ref.objectId);
        },
      );
    return (
      <div
        key={ref.id}
        className={cn("absolute top-[3px] bottom-[3px] flex cursor-grab items-center overflow-hidden rounded border px-2 text-[11px] whitespace-nowrap text-white", color, selected && "ring-2 ring-white")}
        style={{ left: seg.start * pps, width: Math.max(6, seg.duration * pps) }}
        onPointerDown={drag("move")}
        data-testid={`segment-${ref.kind}`}
      >
        {ref.kind === "audio" && seg.src ? <Waveform url={projectAssets.resolve(seg.src)} offset={seg.offset ?? 0} duration={seg.duration} width={seg.duration * pps} /> : null}
        <span className="relative">{label}</span>
        <div className="absolute top-0 bottom-0 left-0 w-1.5 cursor-ew-resize bg-white/30 hover:bg-white/70" onPointerDown={drag("start")} />
        <div className="absolute top-0 right-0 bottom-0 w-1.5 cursor-ew-resize bg-white/30 hover:bg-white/70" onPointerDown={drag("end")} />
      </div>
    );
  }

  const row = (key: string, label: React.ReactNode, track: React.ReactNode, opts: { sub?: boolean; active?: boolean; onLabelClick?: () => void } = {}) => (
    <div key={key} className={cn("flex border-b border-border/60", opts.active && "bg-accent/30")} style={{ height: ROW_H }}>
      <div
        className={cn("sticky left-0 z-10 flex shrink-0 items-center gap-1.5 border-r bg-sidebar px-2 text-xs", opts.sub && "pl-7 text-muted-foreground", opts.onLabelClick && "cursor-pointer")}
        style={{ width: LABEL_W }}
        onClick={opts.onLabelClick}
      >
        {label}
      </div>
      <div className="relative flex-1">{track}</div>
    </div>
  );

  const majorEvery = pps < 45 ? 5 : pps < 90 ? 2 : 1;
  const ticks: number[] = [];
  for (let s = 0; s <= Math.floor(duration); s += majorEvery) ticks.push(s);

  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b px-2">
        <Tip label={playing ? "Pause" : "Play"} shortcut="Space" side="top">
          <Button size="icon-sm" onClick={() => playback.toggle()} aria-label={playing ? "Pause" : "Play"}>
            {playing ? <Pause /> : <Play />}
          </Button>
        </Tip>
        <Tip label="Stop" side="top">
          <Button variant="ghost" size="icon-sm" onClick={() => { playback.pause(); playback.seek(activeSceneStart()); }} aria-label="Stop">
            <Square />
          </Button>
        </Tip>
        <Tip label="Loop playback" side="top">
          <Button variant={loop ? "secondary" : "ghost"} size="icon-sm" aria-pressed={loop} onClick={() => setLoop((v) => !v)} aria-label="Loop playback">
            <Repeat />
          </Button>
        </Tip>
        <span className="ml-2 font-mono text-xs tabular-nums">
          <span ref={timeRef} data-testid="time-readout">0:00.00</span>
          <span className="text-muted-foreground"> / {formatTime(duration)}</span>
        </span>
        <label className="ml-3 flex items-center gap-1.5 text-xs text-muted-foreground">
          Scene length
          <input
            type="number"
            aria-label="Scene duration in seconds"
            className="h-6 w-16 rounded border border-input bg-background/60 px-1.5 text-xs text-foreground outline-none focus-visible:border-ring"
            min={0.5}
            max={600}
            step={0.5}
            value={duration}
            onFocus={() => e().checkpoint()}
            onChange={(ev) => {
              const v = Number(ev.target.value);
              if (Number.isFinite(v) && v >= 0.5 && v <= 600) e().mutateScene((s) => void (s.duration = v), { history: false });
            }}
          />
          s
        </label>
        <span className="mx-2 h-4 w-px bg-border" />
        <Tip label="Split clip at playhead" shortcut="S" side="top">
          <Button variant="ghost" size="icon-sm" onClick={() => splitAtPlayhead()} aria-label="Split at playhead">
            <Scissors />
          </Button>
        </Tip>
        <Tip label="Add or remove keyframe for the selected object" shortcut="K" side="top">
          <Button variant="ghost" size="icon-sm" disabled={!selectedId} onClick={() => toggleKeyframeAtPlayhead()} aria-label="Toggle keyframe">
            <Diamond />
          </Button>
        </Tip>
        <span className="flex-1" />
        <ZoomOut className="size-3.5 text-muted-foreground" />
        <input type="range" aria-label="Timeline zoom" className="w-28 accent-[var(--primary)]" min={24} max={240} step={4} value={pps} onChange={(ev) => setPps(Number(ev.target.value))} />
        <ZoomIn className="size-3.5 text-muted-foreground" />
      </div>

      <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-auto" data-testid="timeline-scroll">
        <div className="relative min-h-full" style={{ width }}>
          {/* Ruler */}
          <div className="sticky top-0 z-20 flex h-6 border-b bg-sidebar">
            <div className="sticky left-0 z-10 shrink-0 border-r bg-sidebar px-2 text-[11px] leading-6 text-muted-foreground" style={{ width: LABEL_W }}>
              Tracks
            </div>
            <div
              className="relative flex-1 cursor-col-resize"
              onPointerDown={scrub}
              data-testid="timeline-ruler"
              style={{
                backgroundImage: `repeating-linear-gradient(to right, color-mix(in oklab, var(--foreground) 22%, transparent) 0 1px, transparent 1px ${pps / 2}px)`,
                backgroundSize: `${pps / 2}px 6px`,
                backgroundRepeat: "repeat-x",
                backgroundPosition: "0 bottom",
              }}
            >
              {ticks.map((s) => (
                <span key={s} className="pointer-events-none absolute top-0 border-l border-foreground/40 pl-1 text-[10px] leading-4 text-muted-foreground" style={{ left: s * pps, height: 24 }}>
                  {s}s
                </span>
              ))}
              <div className="pointer-events-none absolute top-0 bottom-0 bg-black/30" style={{ left: duration * pps, right: 0 }} />
            </div>
          </div>

          {row(
            "camera",
            <>
              <Video className="size-3.5 text-muted-foreground" /> Camera
            </>,
            scene.camera.map((k) => (
              <button key={k.t} type="button" aria-label={`Camera keyframe at ${k.t}s`} title={`Camera ${k.zoom.toFixed(2)}x at ${k.t.toFixed(2)}s`} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-sky-400" style={{ left: k.t * pps }} onClick={() => { e().select(null); playback.seek(activeSceneStart() + k.t); }}>
                <Diamond className="size-3 fill-current" />
              </button>
            )),
            { onLabelClick: () => e().select(null) },
          )}

          {objects.map((obj) => {
            const Icon = ICONS[obj.type];
            const rows = [
              row(
                obj.id,
                <>
                  <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{obj.type === "text" ? obj.text.replace(/\s+/g, " ").slice(0, 40) || obj.name : obj.name}</span>
                  <button type="button" aria-label={obj.hidden ? "Show" : "Hide"} className="text-muted-foreground hover:text-foreground" onClick={(ev) => { ev.stopPropagation(); e().mutateObject(obj.id, (o) => void (o.hidden = !o.hidden)); }}>
                    {obj.hidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  </button>
                  <button type="button" aria-label={obj.locked ? "Unlock" : "Lock"} className="text-muted-foreground hover:text-foreground" onClick={(ev) => { ev.stopPropagation(); e().mutateObject(obj.id, (o) => void (o.locked = !o.locked)); }}>
                    {obj.locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
                  </button>
                </>,
                <>
                  {objectBar(obj)}
                  {keyframes(obj)}
                </>,
                { active: selectedId === obj.id, onLabelClick: () => e().select(obj.id) },
              ),
            ];
            if (obj.type === "character") {
              rows.push(
                row(
                  `${obj.id}-anim`,
                  <>
                    <User className="size-3 shrink-0" /> Animation
                  </>,
                  obj.animations.map((a) => segmentBlock({ kind: "anim", objectId: obj.id, id: a.id }, a, getClip(a.clip).name, "bg-violet-600 border-violet-300/60")),
                  { sub: true, active: selectedId === obj.id },
                ),
              );
              if (obj.expressions.length || selectedId === obj.id)
                rows.push(
                  row(
                    `${obj.id}-expr`,
                    <>
                      <Smile className="size-3 shrink-0" /> Expression
                    </>,
                    obj.expressions.map((x) => segmentBlock({ kind: "expr", objectId: obj.id, id: x.id }, x, EXPRESSIONS[x.expression]?.name ?? x.expression, "bg-pink-600 border-pink-300/60")),
                    { sub: true, active: selectedId === obj.id },
                  ),
                );
            }
            return rows;
          })}

          {audioTracks.map((track) =>
            row(
              `audio-${track}`,
              <>
                <Music className="size-3.5 text-muted-foreground" /> Audio {track + 1}
              </>,
              scene.audio.filter((a) => a.track === track).map((a) => segmentBlock({ kind: "audio", objectId: null, id: a.id }, a, a.name, "bg-emerald-600 border-emerald-300/60")),
            ),
          )}

          {objects.length === 0 ? <div className="px-4 py-6 text-xs text-muted-foreground" style={{ paddingLeft: LABEL_W + 16 }}>Add characters, props or text to see their tracks here.</div> : null}

          <div className="pointer-events-none absolute top-0 bottom-0 z-10 bg-black/25" style={{ left: LABEL_W + duration * pps, right: 0 }} />
          <div ref={playheadRef} data-testid="playhead" className="pointer-events-none absolute top-0 bottom-0 left-0 z-30 w-px bg-red-500">
            <div className="absolute -top-0 -left-[5px] h-3 w-[11px] rounded-b bg-red-500" />
          </div>
        </div>
      </div>
    </div>
  );
}
