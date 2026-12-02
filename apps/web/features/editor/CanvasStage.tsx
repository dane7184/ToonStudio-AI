"use client";

import { ArrowDownToLine, ArrowUpToLine, ChevronDown, ChevronUp, Copy, FlipHorizontal2, Maximize, Minus, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { apply, cameraAt, cameraMatrix, drawOrder, invert, objectTransformAt, stageSize } from "@toonstudio/animation-engine";
import type { Scene, SceneObject } from "@toonstudio/scene-schema";
import { Tip } from "@/components/tip";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger } from "@/components/ui/context-menu";
import { startDrag } from "@/hooks/use-drag";
import { makeCharacter, makeProp } from "@/lib/factories";
import { setAnimatable } from "@/lib/keyframes";
import type { ObjectBox, StageRenderer } from "@/lib/stage/stage-renderer";
import { activeSceneTime, useEditor } from "@/stores/editor-store";
import { playback } from "@/stores/playback";
import { StageView } from "./StageView";

export const DRAG_MIME = "application/x-toonstudio";
const SNAP_PX = 7;

function activeScene(): Scene | null {
  const s = useEditor.getState();
  return s.project?.scenes.find((sc) => sc.id === s.activeSceneId) ?? null;
}

function pointInBox(box: ObjectBox, x: number, y: number): boolean {
  const r = (-box.rotation * Math.PI) / 180;
  const dx = x - box.cx;
  const dy = y - box.cy;
  const lx = dx * Math.cos(r) - dy * Math.sin(r);
  const ly = dx * Math.sin(r) + dy * Math.cos(r);
  return Math.abs(lx) <= box.width / 2 && Math.abs(ly) <= box.height / 2;
}

export function CanvasStage({ rendererRef }: { rendererRef: React.RefObject<StageRenderer | null> }) {
  // The document itself is read by <LiveStage /> below, so an edit redraws the canvas without re-rendering this component.
  const aspectRatio = useEditor((s) => s.project?.aspectRatio ?? "9:16");
  const selectedId = useEditor((s) => s.selectedId);
  const lowRes = useEditor((s) => s.lowResPreview);
  const activeSceneId = useEditor((s) => s.activeSceneId);
  const sceneEmpty = useEditor((s) => (s.project?.scenes.find((sc) => sc.id === s.activeSceneId)?.objects.length ?? 0) === 0);
  const viewportRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const selRef = useRef<HTMLDivElement>(null);
  const guideV = useRef<HTMLDivElement>(null);
  const guideH = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 800, height: 600 });
  const [zoom, setZoom] = useState(1);

  const stage = useMemo(() => stageSize({ aspectRatio }), [aspectRatio]);
  const fit = Math.max(0.02, Math.min((viewport.width - 48) / stage.width, (viewport.height - 48) / stage.height));
  const viewScale = fit * zoom;
  const cssWidth = Math.round(stage.width * viewScale);
  const cssHeight = Math.round(stage.height * viewScale);
  const geometry = useRef({ viewScale, stage });
  useLayoutEffect(() => {
    geometry.current = { viewScale, stage };
  });

  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewport({ width: el.clientWidth, height: el.clientHeight }));
    ro.observe(el);
    setViewport({ width: el.clientWidth, height: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  /** Stage -> overlay px matrix parts for the current frame. */
  const camera = useCallback(() => {
    const scene = activeScene();
    const { stage: st, viewScale: vs } = geometry.current;
    const cam = scene ? cameraAt(scene, activeSceneTime()) : { x: 0.5, y: 0.5, zoom: 1 };
    return { cam, matrix: cameraMatrix(cam, st), vs, st };
  }, []);

  const updateOverlay = useCallback(() => {
    const el = selRef.current;
    if (!el) return;
    const id = useEditor.getState().selectedId;
    const box = id ? rendererRef.current?.boxes().get(id) : undefined;
    if (!box) {
      el.style.display = "none";
      return;
    }
    const { cam, matrix, vs } = camera();
    const c = apply(matrix, box.cx, box.cy);
    el.style.display = "block";
    el.style.left = `${c.x * vs}px`;
    el.style.top = `${c.y * vs}px`;
    el.style.width = `${Math.max(8, box.width * cam.zoom * vs)}px`;
    el.style.height = `${Math.max(8, box.height * cam.zoom * vs)}px`;
    el.style.transform = `translate(-50%, -50%) rotate(${box.rotation}deg)`;
  }, [camera, rendererRef]);

  // After an edit the stage redraws and calls updateOverlay itself (onDraw).
  useEffect(updateOverlay, [updateOverlay, selectedId, activeSceneId, viewScale]);

  const toStage = useCallback(
    (clientX: number, clientY: number) => {
      const rect = overlayRef.current!.getBoundingClientRect();
      const { matrix, vs } = camera();
      return apply(invert(matrix), (clientX - rect.left) / vs, (clientY - rect.top) / vs);
    },
    [camera],
  );

  const hitTest = useCallback(
    (clientX: number, clientY: number): SceneObject | null => {
      const scene = activeScene();
      const boxes = rendererRef.current?.boxes();
      if (!scene || !boxes) return null;
      const p = toStage(clientX, clientY);
      const ordered = drawOrder(scene);
      for (let i = ordered.length - 1; i >= 0; i--) {
        const o = ordered[i];
        if (o.locked || o.hidden) continue;
        const box = boxes.get(o.id);
        if (box && pointInBox(box, p.x, p.y)) return o;
      }
      return null;
    },
    [rendererRef, toStage],
  );

  function showGuides(gx: number | null, gy: number | null) {
    const { matrix, vs, st } = camera();
    if (guideV.current) {
      guideV.current.style.display = gx === null ? "none" : "block";
      if (gx !== null) guideV.current.style.left = `${apply(matrix, gx * st.width, 0).x * vs}px`;
    }
    if (guideH.current) {
      guideH.current.style.display = gy === null ? "none" : "block";
      if (gy !== null) guideH.current.style.top = `${apply(matrix, 0, gy * st.height).y * vs}px`;
    }
  }

  function beginMove(e: React.PointerEvent, obj: SceneObject) {
    const editor = useEditor.getState();
    const scene = activeScene();
    if (!scene) return;
    const t = activeSceneTime();
    const start = objectTransformAt(obj, t);
    const { cam, vs, st } = camera();
    const others = scene.objects.filter((o) => o.id !== obj.id && !o.hidden).map((o) => objectTransformAt(o, t));
    const snapX = SNAP_PX / (vs * cam.zoom * st.width);
    const snapY = SNAP_PX / (vs * cam.zoom * st.height);
    playback.pause();
    editor.checkpoint();
    startDrag(e, {
      onMove(dx, dy, ev) {
        let x = start.x + dx / (vs * cam.zoom * st.width);
        let y = start.y + dy / (vs * cam.zoom * st.height);
        let gx: number | null = null;
        let gy: number | null = null;
        if (!ev.altKey) {
          for (const c of [0.5, ...others.map((o) => o.x)]) if (Math.abs(x - c) < snapX) { x = c; gx = c; break; }
          for (const c of [0.5, ...others.map((o) => o.y)]) if (Math.abs(y - c) < snapY) { y = c; gy = c; break; }
        }
        showGuides(gx, gy);
        useEditor.getState().mutateObject(
          obj.id,
          (o) => {
            setAnimatable(o, "x", Math.round(x * 10000) / 10000, t);
            setAnimatable(o, "y", Math.round(y * 10000) / 10000, t);
          },
          { history: false },
        );
      },
      onEnd() {
        showGuides(null, null);
      },
    });
  }

  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0 && e.button !== 2) return;
    const hit = hitTest(e.clientX, e.clientY);
    useEditor.getState().select(hit?.id ?? null);
    // A held prop goes where its holder's hand goes: it can be selected, scaled and rotated, not dragged.
    if (hit && e.button === 0 && !(hit.type === "prop" && hit.holderId)) beginMove(e, hit);
  }

  function beginResize(e: React.PointerEvent) {
    e.stopPropagation();
    const id = useEditor.getState().selectedId;
    const scene = activeScene();
    const obj = scene?.objects.find((o) => o.id === id);
    const box = id ? rendererRef.current?.boxes().get(id) : undefined;
    if (!obj || !box) return;
    const t = activeSceneTime();
    const start = objectTransformAt(obj, t);
    const rect = overlayRef.current!.getBoundingClientRect();
    const { matrix, vs } = camera();
    const c = apply(matrix, box.cx, box.cy);
    const centre = { x: rect.left + c.x * vs, y: rect.top + c.y * vs };
    const d0 = Math.max(4, Math.hypot(e.clientX - centre.x, e.clientY - centre.y));
    playback.pause();
    useEditor.getState().checkpoint();
    startDrag(e, {
      onMove(_dx, _dy, ev) {
        const d = Math.hypot(ev.clientX - centre.x, ev.clientY - centre.y);
        const scale = Math.min(20, Math.max(0.05, Math.round(((start.scale * d) / d0) * 1000) / 1000));
        useEditor.getState().mutateObject(obj.id, (o) => setAnimatable(o, "scale", scale, t), { history: false });
      },
    });
  }

  function beginRotate(e: React.PointerEvent) {
    e.stopPropagation();
    const id = useEditor.getState().selectedId;
    const obj = activeScene()?.objects.find((o) => o.id === id);
    if (!obj) return;
    const t = activeSceneTime();
    const start = objectTransformAt(obj, t);
    const rect = overlayRef.current!.getBoundingClientRect();
    const { matrix, vs, st } = camera();
    // A held prop turns about the hand (its box centre), not its unused stage position.
    const box = obj.type === "prop" && obj.holderId ? rendererRef.current?.boxes().get(obj.id) : undefined;
    const a = box ? apply(matrix, box.cx, box.cy) : apply(matrix, start.x * st.width, start.y * st.height);
    const anchor = { x: rect.left + a.x * vs, y: rect.top + a.y * vs };
    const angle0 = Math.atan2(e.clientY - anchor.y, e.clientX - anchor.x);
    playback.pause();
    useEditor.getState().checkpoint();
    startDrag(e, {
      onMove(_dx, _dy, ev) {
        const delta = ((Math.atan2(ev.clientY - anchor.y, ev.clientX - anchor.x) - angle0) * 180) / Math.PI;
        let rotation = start.rotation + delta;
        if (ev.shiftKey) rotation = Math.round(rotation / 15) * 15;
        rotation = Math.round(rotation * 10) / 10;
        useEditor.getState().mutateObject(obj.id, (o) => setAnimatable(o, "rotation", rotation, t), { history: false });
      },
    });
  }

  function onDrop(e: React.DragEvent) {
    const raw = e.dataTransfer.getData(DRAG_MIME);
    if (!raw) return;
    e.preventDefault();
    try {
      const data = JSON.parse(raw) as { kind: "character" | "prop"; id: string };
      const { st } = camera();
      const p = toStage(e.clientX, e.clientY);
      const pos = { x: Math.min(1, Math.max(0, p.x / st.width)), y: Math.min(1, Math.max(0, p.y / st.height)) };
      const editor = useEditor.getState();
      if (data.kind === "character") editor.addObject(makeCharacter(data.id, { x: pos.x, y: Math.max(pos.y, 0.5) }));
      else if (data.kind === "prop") editor.addObject(makeProp(data.id, pos));
    } catch {
      /* not one of ours */
    }
  }

  function onWheel(e: React.WheelEvent) {
    if (!e.ctrlKey && !e.metaKey) return;
    setZoom((z) => Math.min(4, Math.max(0.25, z * (e.deltaY < 0 ? 1.1 : 1 / 1.1))));
  }

  // Keep ctrl+wheel from zooming the whole page.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const stop = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
    };
    el.addEventListener("wheel", stop, { passive: false });
    return () => el.removeEventListener("wheel", stop);
  }, []);

  const editor = useEditor.getState;
  // The menu needs to know what is selected, not where it is: a primitive here keeps drags from re-rendering the stage chrome.
  const selectedType = useEditor((s) => s.project?.scenes.find((sc) => sc.id === s.activeSceneId)?.objects.find((o) => o.id === s.selectedId)?.type ?? null);
  const selected = selectedId && selectedType ? { id: selectedId, type: selectedType } : null;

  return (
    <div className="relative h-full w-full bg-canvas">
      <div ref={viewportRef} className="absolute inset-0 overflow-auto" onWheel={onWheel}>
        <div className="flex min-h-full min-w-full items-center justify-center p-6" style={{ width: cssWidth + 48, height: cssHeight + 48 }}>
          <div className="relative shrink-0 overflow-hidden rounded-sm shadow-[0_0_0_1px_rgba(255,255,255,0.08),0_12px_40px_rgba(0,0,0,0.45)]" style={{ width: cssWidth, height: cssHeight }}>
            <LiveStage width={cssWidth} height={cssHeight} quality={lowRes ? 0.5 : 1} rendererRef={rendererRef} onDraw={updateOverlay} />
            <ContextMenu>
              <ContextMenuTrigger
                render={
                  <div
                    ref={overlayRef}
                    data-testid="stage-overlay"
                    className="absolute inset-0 touch-none select-none"
                    onPointerDown={onPointerDown}
                    onDragOver={(e) => {
                      if (e.dataTransfer.types.includes(DRAG_MIME)) e.preventDefault();
                    }}
                    onDrop={onDrop}
                  />
                }
              >
                <div ref={guideV} className="pointer-events-none absolute top-0 bottom-0 hidden w-px bg-fuchsia-400" />
                <div ref={guideH} className="pointer-events-none absolute right-0 left-0 hidden h-px bg-fuchsia-400" />
                <div ref={selRef} data-testid="selection-box" className="pointer-events-none absolute hidden border-[1.5px] border-primary">
                  {(["-left-1.5 -top-1.5 cursor-nwse-resize", "-right-1.5 -top-1.5 cursor-nesw-resize", "-left-1.5 -bottom-1.5 cursor-nesw-resize", "-right-1.5 -bottom-1.5 cursor-nwse-resize"] as const).map((pos) => (
                    <div key={pos} onPointerDown={beginResize} className={`pointer-events-auto absolute size-3 rounded-sm border-[1.5px] border-primary bg-white ${pos}`} />
                  ))}
                  <div className="absolute -top-6 left-1/2 h-6 w-px -translate-x-1/2 bg-primary" />
                  <div
                    onPointerDown={beginRotate}
                    title="Rotate (hold Shift for 15° steps)"
                    className="pointer-events-auto absolute -top-9 left-1/2 size-3.5 -translate-x-1/2 cursor-grab rounded-full border-[1.5px] border-primary bg-white"
                  />
                </div>
                {sceneEmpty ? (
                  <div className="pointer-events-none absolute inset-x-6 top-1/2 -translate-y-1/2 rounded-lg bg-black/55 p-4 text-center text-white/90">
                    This scene is empty. Drag a character or prop here from the left panel, or click one to add it.
                  </div>
                ) : null}
              </ContextMenuTrigger>
              <ContextMenuContent className="w-52">
                {selected ? (
                  <>
                    <ContextMenuItem onClick={() => editor().duplicateObject(selected.id)}>
                      <Copy /> Duplicate <ContextMenuShortcut>Ctrl+D</ContextMenuShortcut>
                    </ContextMenuItem>
                    {selected.type !== "text" ? (
                      <ContextMenuItem onClick={() => editor().mutateObject(selected.id, (o) => { if (o.type !== "text") o.flipX = !o.flipX; })}>
                        <FlipHorizontal2 /> Flip horizontally
                      </ContextMenuItem>
                    ) : null}
                    <ContextMenuSeparator />
                    <ContextMenuItem onClick={() => editor().reorderObject(selected.id, "front")}>
                      <ArrowUpToLine /> Bring to front
                    </ContextMenuItem>
                    <ContextMenuItem onClick={() => editor().reorderObject(selected.id, "forward")}>
                      <ChevronUp /> Bring forward <ContextMenuShortcut>]</ContextMenuShortcut>
                    </ContextMenuItem>
                    <ContextMenuItem onClick={() => editor().reorderObject(selected.id, "backward")}>
                      <ChevronDown /> Send backward <ContextMenuShortcut>[</ContextMenuShortcut>
                    </ContextMenuItem>
                    <ContextMenuItem onClick={() => editor().reorderObject(selected.id, "back")}>
                      <ArrowDownToLine /> Send to back
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem variant="destructive" onClick={() => editor().removeObject(selected.id)}>
                      <Trash2 /> Delete <ContextMenuShortcut>Del</ContextMenuShortcut>
                    </ContextMenuItem>
                  </>
                ) : (
                  <>
                    <ContextMenuItem onClick={() => editor().setLeftPanel("characters")}>Add character…</ContextMenuItem>
                    <ContextMenuItem onClick={() => editor().setLeftPanel("props")}>Add prop…</ContextMenuItem>
                    <ContextMenuItem onClick={() => editor().setLeftPanel("text")}>Add text…</ContextMenuItem>
                    <ContextMenuItem onClick={() => editor().setLeftPanel("backgrounds")}>Change background…</ContextMenuItem>
                  </>
                )}
              </ContextMenuContent>
            </ContextMenu>
          </div>
        </div>
      </div>
      <div className="absolute right-3 bottom-3 flex items-center gap-0.5 rounded-lg border bg-popover/95 p-0.5 shadow-md">
        <Tip label="Zoom out" side="top">
          <Button variant="ghost" size="icon-sm" onClick={() => setZoom((z) => Math.max(0.25, z / 1.25))} aria-label="Zoom out">
            <Minus />
          </Button>
        </Tip>
        <span className="w-11 text-center text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
        <Tip label="Zoom in" side="top">
          <Button variant="ghost" size="icon-sm" onClick={() => setZoom((z) => Math.min(4, z * 1.25))} aria-label="Zoom in">
            <Plus />
          </Button>
        </Tip>
        <Tip label="Fit to window" side="top">
          <Button variant="ghost" size="icon-sm" onClick={() => setZoom(1)} aria-label="Fit to window">
            <Maximize />
          </Button>
        </Tip>
      </div>
    </div>
  );
}

/** The canvas, bound to the document: the only part of the stage that re-renders on every edit. */
function LiveStage({ width, height, quality, rendererRef, onDraw }: { width: number; height: number; quality: number; rendererRef: React.RefObject<StageRenderer | null>; onDraw(): void }) {
  const project = useEditor((s) => s.project);
  const onRenderer = useCallback(
    (r: StageRenderer | null) => {
      rendererRef.current = r;
    },
    [rendererRef],
  );
  if (!project) return null;
  return <StageView project={project} clock={playback} width={width} height={height} quality={quality} onRenderer={onRenderer} onDraw={onDraw} />;
}
