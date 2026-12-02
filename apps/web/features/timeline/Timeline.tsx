"use client";

import { Diamond, Magnet, Pause, Play, Repeat, Scissors, Square, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { drawOrder } from "@toonstudio/animation-engine";
import { Tip } from "@/components/tip";
import { Button } from "@/components/ui/button";
import { startDrag } from "@/hooks/use-drag";
import { activeSceneStart, activeSceneTime, useActiveScene, useEditor } from "@/stores/editor-store";
import { formatTime, playback } from "@/stores/playback";
import { useTimelineSelection } from "@/stores/timeline-selection";
import { splitAtPlayhead, toggleKeyframeAtPlayhead } from "./actions";
import { snapping } from "./drag";
import { AudioRows, CameraRow, ObjectRows } from "./rows";
import { SceneStrip } from "./SceneStrip";
import { e, LABEL_W } from "./shared";

function usePlaying(): boolean {
  return useSyncExternalStore(playback.onState, playback.isPlaying, () => false);
}

/** The toolbar, the ruler and the playhead. The tracks are in ./rows, the scene strip in ./SceneStrip. */
export function Timeline() {
  const scene = useActiveScene();
  const selectedId = useEditor((s) => s.selectedId);
  const segment = useTimelineSelection((s) => s.segment);
  const playing = usePlaying();
  const [pps, setPps] = useState(72);
  const [loop, setLoop] = useState(false);
  const [snap, setSnap] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const guideRef = useRef<HTMLDivElement>(null);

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
  useEffect(() => {
    snapping.enabled = snap;
  }, [snap]);
  useEffect(() => {
    snapping.guide = guideRef.current;
    return () => void (snapping.guide = null);
  });

  if (!scene) return null;
  const duration = scene.duration;
  const width = LABEL_W + duration * pps + 120;
  const objects = drawOrder(scene).reverse();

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
        <Tip label="Snap to the playhead and to other clips (hold Alt to switch off while dragging)" side="top">
          <Button variant={snap ? "secondary" : "ghost"} size="icon-sm" aria-pressed={snap} onClick={() => setSnap((v) => !v)} aria-label="Snapping" data-testid="timeline-snap">
            <Magnet />
          </Button>
        </Tip>
        <span className="flex-1" />
        <ZoomOut className="size-3.5 text-muted-foreground" />
        <input type="range" aria-label="Timeline zoom" className="w-28 accent-[var(--primary)]" min={24} max={240} step={4} value={pps} onChange={(ev) => setPps(Number(ev.target.value))} />
        <ZoomIn className="size-3.5 text-muted-foreground" />
      </div>
      <SceneStrip />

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

          <CameraRow camera={scene.camera} pps={pps} />
          {objects.map((obj) => (
            <ObjectRows key={obj.id} obj={obj} pps={pps} duration={duration} selected={selectedId === obj.id} segmentId={segment && segment.objectId === obj.id ? segment.id : null} />
          ))}
          <AudioRows audio={scene.audio} pps={pps} duration={duration} segmentId={segment?.kind === "audio" ? segment.id : null} />

          {objects.length === 0 ? <div className="px-4 py-6 text-xs text-muted-foreground" style={{ paddingLeft: LABEL_W + 16 }}>Add characters, props or text to see their tracks here.</div> : null}

          <div className="pointer-events-none absolute top-0 bottom-0 z-10 bg-black/25" style={{ left: LABEL_W + duration * pps, right: 0 }} />
          <div ref={guideRef} data-testid="snap-guide" className="pointer-events-none absolute top-0 bottom-0 left-0 z-20 hidden w-px bg-fuchsia-400" />
          <div ref={playheadRef} data-testid="playhead" className="pointer-events-none absolute top-0 bottom-0 left-0 z-30 w-px bg-red-500">
            <div className="absolute -top-0 -left-[5px] h-3 w-[11px] rounded-b bg-red-500" />
          </div>
        </div>
      </div>
    </div>
  );
}
