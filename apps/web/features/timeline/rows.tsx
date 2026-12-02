"use client";

/** The tracks of the timeline: one object's rows, the audio rows and the camera row. */
import { Diamond, Eye, EyeOff, Image as ImageIcon, Lock, LockOpen, Music, Smile, Type, User, Video } from "lucide-react";
import { memo } from "react";
import { EXPRESSIONS, getClip, objectEnd } from "@toonstudio/animation-engine";
import type { AudioClip, CameraKeyframe, SceneObject } from "@toonstudio/scene-schema";
import { Waveform } from "@/features/audio/Waveform";
import { removeKeyframe } from "@/lib/keyframes";
import { cn } from "@/lib/utils";
import { projectAssets } from "@/stores/assets";
import { activeSceneStart } from "@/stores/editor-store";
import { playback } from "@/stores/playback";
import { useTimelineSelection, type SegmentRef } from "@/stores/timeline-selection";
import { createSnapper, dragTime } from "./drag";
import { e, findSegment, LABEL_W, MIN_LEN, r2, ROW_H } from "./shared";

const ICONS = { character: User, prop: ImageIcon, text: Type } as const;
const BAR_COLORS = {
  character: "bg-violet-500/25 border-violet-400/60",
  prop: "bg-teal-500/25 border-teal-400/60",
  text: "bg-amber-500/25 border-amber-400/60",
} as const;

function Row({ label, children, sub, active, onLabelClick }: { label: React.ReactNode; children?: React.ReactNode; sub?: boolean; active?: boolean; onLabelClick?: () => void }) {
  return (
    <div className={cn("flex border-b border-border/60", active && "bg-accent/30")} style={{ height: ROW_H }}>
      <div className={cn("sticky left-0 z-10 flex shrink-0 items-center gap-1.5 border-r bg-sidebar px-2 text-xs", sub && "pl-7 text-muted-foreground", onLabelClick && "cursor-pointer")} style={{ width: LABEL_W }} onClick={onLabelClick}>
        {label}
      </div>
      <div className="relative flex-1">{children}</div>
    </div>
  );
}

function ObjectBar({ obj, pps, duration, selected }: { obj: SceneObject; pps: number; duration: number; selected: boolean }) {
  const end = objectEnd(obj, duration);
  const start0 = obj.start;
  const end0 = end;
  const move = (mode: "move" | "start" | "end") => (ev: React.PointerEvent) => {
    const snap = createSnapper(obj.id, pps);
    dragTime(
      ev,
      pps,
      (dt, m) =>
        e().mutateObject(
          obj.id,
          (o) => {
            if (mode === "move") {
              const len = end0 - start0;
              const s = Math.min(Math.max(0, snap.move(start0 + dt, len, m)), duration - len);
              o.start = r2(s);
              o.end = o.end === null && s === start0 ? null : r2(s + len) >= duration ? null : r2(s + len);
            } else if (mode === "start") {
              o.start = r2(Math.min(Math.max(0, snap.edge(start0 + dt, m)), end0 - MIN_LEN));
            } else {
              const v = Math.max(snap.edge(end0 + dt, m), start0 + MIN_LEN);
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
  };
  return (
    <div
      className={cn("absolute top-[3px] bottom-[3px] cursor-grab rounded border", BAR_COLORS[obj.type], selected && "border-primary ring-1 ring-primary")}
      style={{ left: obj.start * pps, width: Math.max(4, (end - obj.start) * pps) }}
      onPointerDown={move("move")}
      data-testid={`bar-${obj.id}`}
    >
      <div className="absolute top-0 bottom-0 left-0 w-1.5 cursor-ew-resize rounded-l bg-white/25 hover:bg-white/60" onPointerDown={move("start")} />
      <div className="absolute top-0 right-0 bottom-0 w-1.5 cursor-ew-resize rounded-r bg-white/25 hover:bg-white/60" onPointerDown={move("end")} />
    </div>
  );
}

function KeyframeDots({ obj, pps, duration }: { obj: SceneObject; pps: number; duration: number }) {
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
        const snap = createSnapper(null, pps);
        dragTime(
          ev,
          pps,
          (dt, m) =>
            e().mutateObject(
              obj.id,
              (o) => {
                const target = r2(Math.min(duration, Math.max(0, snap.edge(t0 + dt, m))));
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

function SegmentBlock({ segRef, seg, label, color, pps, duration, selected }: { segRef: SegmentRef; seg: { start: number; duration: number; src?: string; offset?: number }; label: string; color: string; pps: number; duration: number; selected: boolean }) {
  const s0 = seg.start;
  const d0 = seg.duration;
  const mutateSeg = (fn: (target: { start: number; duration: number; offset?: number }) => void) =>
    e().mutateScene(
      (sc) => {
        const target = findSegment(sc, segRef);
        if (target) fn(target);
      },
      { history: false },
    );
  const drag = (mode: "move" | "start" | "end") => (ev: React.PointerEvent) => {
    const snap = createSnapper(segRef.id, pps);
    dragTime(
      ev,
      pps,
      (dt, m) =>
        mutateSeg((target) => {
          if (mode === "move") target.start = r2(Math.min(Math.max(0, snap.move(s0 + dt, d0, m)), Math.max(0, duration - d0)));
          else if (mode === "end") {
            let len = Math.max(MIN_LEN, Math.min(snap.edge(s0 + d0 + dt, m), duration) - s0);
            // An audio clip cannot be stretched past the end of its file.
            const audio = target as { sourceDuration?: number | null; offset?: number };
            if (segRef.kind === "audio" && audio.sourceDuration) len = Math.min(len, audio.sourceDuration - (audio.offset ?? 0));
            target.duration = r2(len);
          } else {
            const start = Math.min(Math.max(0, snap.edge(s0 + dt, m)), s0 + d0 - MIN_LEN);
            if (segRef.kind === "audio" && target.offset !== undefined) target.offset = Math.max(0, r2(target.offset + (start - target.start)));
            target.start = r2(start);
            target.duration = r2(s0 + d0 - start);
          }
        }),
      () => {
        useTimelineSelection.getState().set(segRef);
        if (segRef.objectId) e().select(segRef.objectId);
      },
    );
  };
  return (
    <div
      className={cn("absolute top-[3px] bottom-[3px] flex cursor-grab items-center overflow-hidden rounded border px-2 text-[11px] whitespace-nowrap text-white", color, selected && "ring-2 ring-white")}
      style={{ left: seg.start * pps, width: Math.max(6, seg.duration * pps) }}
      onPointerDown={drag("move")}
      data-testid={`segment-${segRef.kind}`}
      data-selected={selected || undefined}
    >
      {segRef.kind === "audio" && seg.src ? <Waveform url={projectAssets.resolve(seg.src)} offset={seg.offset ?? 0} duration={seg.duration} width={seg.duration * pps} /> : null}
      <span className="relative">{label}</span>
      <div className="absolute top-0 bottom-0 left-0 w-1.5 cursor-ew-resize bg-white/30 hover:bg-white/70" onPointerDown={drag("start")} />
      <div className="absolute top-0 right-0 bottom-0 w-1.5 cursor-ew-resize bg-white/30 hover:bg-white/70" onPointerDown={drag("end")} />
    </div>
  );
}

/**
 * The rows of one object. Memoised on the object itself: the document is
 * updated immutably, so editing one object re-renders only its own rows.
 */
export const ObjectRows = memo(function ObjectRows({ obj, pps, duration, selected, segmentId }: { obj: SceneObject; pps: number; duration: number; selected: boolean; segmentId: string | null }) {
  const Icon = ICONS[obj.type];
  return (
    <>
      <Row
        active={selected}
        onLabelClick={() => e().select(obj.id)}
        label={
          <>
            <Icon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{obj.type === "text" ? obj.text.replace(/\s+/g, " ").slice(0, 40) || obj.name : obj.name}</span>
            <button type="button" aria-label={obj.hidden ? "Show" : "Hide"} className="text-muted-foreground hover:text-foreground" onClick={(ev) => { ev.stopPropagation(); e().mutateObject(obj.id, (o) => void (o.hidden = !o.hidden)); }}>
              {obj.hidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            </button>
            <button type="button" aria-label={obj.locked ? "Unlock" : "Lock"} className="text-muted-foreground hover:text-foreground" onClick={(ev) => { ev.stopPropagation(); e().mutateObject(obj.id, (o) => void (o.locked = !o.locked)); }}>
              {obj.locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
            </button>
          </>
        }
      >
        <ObjectBar obj={obj} pps={pps} duration={duration} selected={selected} />
        <KeyframeDots obj={obj} pps={pps} duration={duration} />
      </Row>
      {obj.type === "character" ? (
        <Row
          sub
          active={selected}
          label={
            <>
              <User className="size-3 shrink-0" /> Animation
            </>
          }
        >
          {obj.animations.map((a) => (
            <SegmentBlock key={a.id} segRef={{ kind: "anim", objectId: obj.id, id: a.id }} seg={a} label={a.speed === 1 ? getClip(a.clip).name : `${getClip(a.clip).name} ${a.speed}x`} color="bg-violet-600 border-violet-300/60" pps={pps} duration={duration} selected={segmentId === a.id} />
          ))}
        </Row>
      ) : null}
      {obj.type === "character" && (obj.expressions.length || selected) ? (
        <Row
          sub
          active={selected}
          label={
            <>
              <Smile className="size-3 shrink-0" /> Expression
            </>
          }
        >
          {obj.expressions.map((x) => (
            <SegmentBlock key={x.id} segRef={{ kind: "expr", objectId: obj.id, id: x.id }} seg={x} label={EXPRESSIONS[x.expression]?.name ?? x.expression} color="bg-pink-600 border-pink-300/60" pps={pps} duration={duration} selected={segmentId === x.id} />
          ))}
        </Row>
      ) : null}
    </>
  );
});

export const AudioRows = memo(function AudioRows({ audio, pps, duration, segmentId }: { audio: AudioClip[]; pps: number; duration: number; segmentId: string | null }) {
  const tracks = [...new Set(audio.map((a) => a.track))].sort((a, b) => a - b);
  return tracks.map((track) => (
    <Row
      key={track}
      label={
        <>
          <Music className="size-3.5 text-muted-foreground" /> Audio {track + 1}
        </>
      }
    >
      {audio
        .filter((a) => a.track === track)
        .map((a) => (
          <SegmentBlock key={a.id} segRef={{ kind: "audio", objectId: null, id: a.id }} seg={a} label={a.name} color="bg-emerald-600 border-emerald-300/60" pps={pps} duration={duration} selected={segmentId === a.id} />
        ))}
    </Row>
  ));
});

export const CameraRow = memo(function CameraRow({ camera, pps }: { camera: CameraKeyframe[]; pps: number }) {
  return (
    <Row
      onLabelClick={() => e().select(null)}
      label={
        <>
          <Video className="size-3.5 text-muted-foreground" /> Camera
        </>
      }
    >
      {camera.map((k) => (
        <button key={k.t} type="button" aria-label={`Camera keyframe at ${k.t}s`} title={`Camera ${k.zoom.toFixed(2)}x at ${k.t.toFixed(2)}s`} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-sky-400" style={{ left: k.t * pps }} onClick={() => { e().select(null); playback.seek(activeSceneStart() + k.t); }}>
          <Diamond className="size-3 fill-current" />
        </button>
      ))}
    </Row>
  );
});
