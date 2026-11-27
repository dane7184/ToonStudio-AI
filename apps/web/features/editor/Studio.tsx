"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, Download, Eye, Gauge, Loader2, PanelLeft, PanelRight, Redo2, Save, Undo2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { locate, objectTransformAt } from "@toonstudio/animation-engine";
import type { AspectRatio } from "@toonstudio/shared-types";
import { Tip } from "@/components/tip";
import { Button } from "@/components/ui/button";
import { ExportDialog } from "@/features/export/ExportDialog";
import { deleteSelectedSegment, splitAtPlayhead, Timeline, toggleKeyframeAtPlayhead } from "@/features/timeline/Timeline";
import { startDrag } from "@/hooks/use-drag";
import { AudioEngine } from "@/lib/audio/audio-engine";
import { setAnimatable } from "@/lib/keyframes";
import type { StageRenderer } from "@/lib/stage/stage-renderer";
import { backendAvailable } from "@/services/api";
import { projectService } from "@/services/project-service";
import { projectAssets } from "@/stores/assets";
import { activeSceneTime, useEditor } from "@/stores/editor-store";
import { playback } from "@/stores/playback";
import { CanvasStage } from "./CanvasStage";
import { LeftPanelContent, LeftRail } from "./LeftSidebar";
import { PreviewDialog } from "./PreviewDialog";
import { PropertiesPanel } from "./PropertiesPanel";

function Splitter({ direction, onDrag, label }: { direction: "x" | "y"; onDrag(delta: number): void; label: string }) {
  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation={direction === "x" ? "vertical" : "horizontal"}
      className={
        direction === "x"
          ? "group relative z-10 w-px shrink-0 cursor-col-resize bg-border after:absolute after:inset-y-0 after:-left-1 after:w-2 hover:bg-primary"
          : "group relative z-10 h-px shrink-0 cursor-row-resize bg-border after:absolute after:inset-x-0 after:-top-1 after:h-2 hover:bg-primary"
      }
      onPointerDown={(e) => {
        e.preventDefault();
        let last = 0;
        startDrag(e, {
          onMove(dx, dy) {
            const d = direction === "x" ? dx : dy;
            onDrag(d - last);
            last = d;
          },
        }, 0);
      }}
    />
  );
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function Studio({ projectId }: { projectId: string }) {
  const project = useEditor((s) => s.project);
  const leftOpen = useEditor((s) => s.leftOpen);
  const rightOpen = useEditor((s) => s.rightOpen);
  const lowRes = useEditor((s) => s.lowResPreview);
  const rendererRef = useRef<StageRenderer | null>(null);
  const [leftW, setLeftW] = useState(280);
  const [rightW, setRightW] = useState(300);
  const [timelineH, setTimelineH] = useState(250);
  const [preview, setPreview] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [saving, setSaving] = useState(false);

  const loaded = useQuery({
    queryKey: ["project", projectId],
    queryFn: async () => {
      const [doc, assets] = await Promise.all([projectService.get(projectId), projectService.loadAssets(projectId)]);
      return { doc, assets };
    },
    gcTime: 0,
    staleTime: Infinity,
  });

  useEffect(() => {
    if (!loaded.data) return;
    projectAssets.replaceAll(loaded.data.assets);
    useEditor.getState().load(loaded.data.doc);
    return () => useEditor.getState().unload();
  }, [loaded.data]);

  const saveNow = useCallback(async (quiet = true) => {
    const state = useEditor.getState();
    const doc = state.project;
    if (!doc) return;
    const revision = state.revision;
    setSaving(true);
    try {
      let thumbnail: string | null | undefined;
      const renderer = rendererRef.current;
      if (renderer && !playback.isPlaying()) {
        // Thumbnail: the first scene, one second in.
        const at = Math.min(1, doc.scenes[0].duration / 2);
        renderer.render(at);
        await renderer.textures.settle();
        renderer.render(at);
        thumbnail = renderer.snapshot(360);
        renderer.render(playback.getTime());
      }
      await projectService.save(doc, thumbnail);
      useEditor.getState().markSaved(revision);
      if (!quiet) toast.success("Project saved");
    } catch (err) {
      toast.error(err instanceof Error ? `Could not save: ${err.message}` : "Could not save the project");
    } finally {
      setSaving(false);
    }
  }, []);

  // The server renders the document as stored, so an export first stores it; unlike autosave, a failure stops the export.
  const saveForExport = useCallback(async () => {
    const state = useEditor.getState();
    if (!state.project || state.revision === state.savedRevision) return;
    await projectService.save(state.project);
    useEditor.getState().markSaved(state.revision);
  }, []);

  // Autosave shortly after the last change, and when leaving the page.
  const revision = useEditor((s) => s.revision);
  const savedRevision = useEditor((s) => s.savedRevision);
  const dirty = revision !== savedRevision;
  useEffect(() => {
    if (!dirty || !project) return;
    const timer = setTimeout(() => void saveNow(), 1500);
    return () => clearTimeout(timer);
  }, [revision, dirty, project, saveNow]);
  useEffect(() => {
    const flush = () => {
      const s = useEditor.getState();
      if (s.project && s.revision !== s.savedRevision) void projectService.save(s.project).catch(() => {});
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  // Sound: schedule the project's audio on the Web Audio clock and let that clock drive playback.
  useEffect(() => {
    const engine = new AudioEngine(playback, () => useEditor.getState().project, projectAssets.resolve);
    engine.attach();
    engine.preload();
    let lastAudio: unknown = null;
    const off = useEditor.subscribe((s) => {
      // Re-read the audio whenever a clip or a scene length changes.
      const key = s.project ? JSON.stringify([s.project.audio, s.project.scenes.map((sc) => [sc.duration, sc.audio])]) : "";
      if (key === lastAudio) return;
      lastAudio = key;
      engine.preload();
      if (playback.isPlaying()) void engine.start();
    });
    return () => {
      off();
      engine.detach();
    };
  }, [loaded.data]);

  // Follow playback into the next scene.
  useEffect(() => {
    return playback.onFrame((t) => {
      const s = useEditor.getState();
      if (!s.project || !playback.isPlaying()) return;
      const scene = s.project.scenes[locate(s.project, t).sceneIndex];
      if (scene && scene.id !== s.activeSceneId) s.setActiveScene(scene.id, false);
    });
  }, []);

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      const s = useEditor.getState();
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "s") {
        e.preventDefault();
        void saveNow(false);
        return;
      }
      if (typing || document.querySelector('[role="dialog"]')) return;
      if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if (mod && key === "y") {
        e.preventDefault();
        s.redo();
      } else if (mod && key === "d") {
        e.preventDefault();
        if (s.selectedId) s.duplicateObject(s.selectedId);
      } else if (e.key === " ") {
        e.preventDefault();
        playback.toggle();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        if (!deleteSelectedSegment() && s.selectedId) s.removeObject(s.selectedId);
      } else if (key === "s" && !mod) {
        if (!splitAtPlayhead()) toast.info("Select a clip or object and put the playhead inside it to split.");
      } else if (key === "k" && !mod) {
        toggleKeyframeAtPlayhead();
      } else if (e.key === "]" && s.selectedId) s.reorderObject(s.selectedId, "forward");
      else if (e.key === "[" && s.selectedId) s.reorderObject(s.selectedId, "backward");
      else if (e.key === "Escape") s.select(null);
      else if (e.key.startsWith("Arrow") && s.selectedId) {
        e.preventDefault();
        const step = e.shiftKey ? 0.02 : 0.004;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        const t = activeSceneTime();
        s.mutateObject(s.selectedId, (o) => {
          const now = objectTransformAt(o, t);
          if (dx) setAnimatable(o, "x", Math.round((now.x + dx) * 10000) / 10000, t);
          if (dy) setAnimatable(o, "y", Math.round((now.y + dy) * 10000) / 10000, t);
        });
      } else if (e.key === "Home") playback.seek(0);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saveNow]);

  if (loaded.isError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <p className="text-destructive">This project could not be opened: {loaded.error instanceof Error ? loaded.error.message : "unknown error"}</p>
        <Button nativeButton={false} render={<Link href="/" />} variant="outline">
          <ArrowLeft /> Back to projects
        </Button>
      </div>
    );
  }
  if (!project) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" /> Opening project
      </div>
    );
  }

  const e = useEditor.getState;
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-1 border-b bg-sidebar px-2">
        <Tip label="Back to projects">
          <Button nativeButton={false} render={<Link href="/" />} variant="ghost" size="icon-sm" aria-label="Back to projects">
            <ArrowLeft />
          </Button>
        </Tip>
        <ProjectName />
        <span className="ml-1 flex w-28 items-center gap-1 text-xs text-muted-foreground" data-testid="save-status">
          {saving ? (
            <>
              <Loader2 className="size-3 animate-spin" /> Saving
            </>
          ) : dirty ? (
            "Unsaved changes"
          ) : (
            <>
              <Check className="size-3" /> Saved locally
            </>
          )}
        </span>
        <Tip label="Save" shortcut="Ctrl+S">
          <Button variant="ghost" size="icon-sm" onClick={() => void saveNow(false)} aria-label="Save">
            <Save />
          </Button>
        </Tip>
        <span className="mx-1 h-5 w-px bg-border" />
        <HistoryButtons />
        <span className="flex-1" />
        <Tip label="Low-resolution preview (faster on slow GPUs)">
          <Button variant={lowRes ? "secondary" : "ghost"} size="icon-sm" aria-pressed={lowRes} onClick={() => e().setUi({ lowResPreview: !lowRes })} aria-label="Toggle low-resolution preview">
            <Gauge />
          </Button>
        </Tip>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          Aspect
          <select
            aria-label="Aspect ratio"
            className="h-7 rounded-md border border-input bg-background/60 px-1.5 text-xs text-foreground outline-none"
            value={project.aspectRatio}
            onChange={(ev) => e().mutate((d) => void (d.aspectRatio = ev.target.value as AspectRatio))}
          >
            <option value="9:16">9:16</option>
            <option value="16:9">16:9</option>
            <option value="1:1">1:1</option>
          </select>
        </label>
        <Tip label="Toggle left panel">
          <Button variant="ghost" size="icon-sm" onClick={() => e().setUi({ leftOpen: !leftOpen })} aria-label="Toggle left panel" aria-pressed={leftOpen}>
            <PanelLeft />
          </Button>
        </Tip>
        <Tip label="Toggle properties panel">
          <Button variant="ghost" size="icon-sm" onClick={() => e().setUi({ rightOpen: !rightOpen })} aria-label="Toggle properties panel" aria-pressed={rightOpen}>
            <PanelRight />
          </Button>
        </Tip>
        <span className="mx-1 h-5 w-px bg-border" />
        <Button variant="outline" size="sm" onClick={() => { playback.pause(); setPreview(true); }}>
          <Eye /> Preview
        </Button>
        <Button
          size="sm"
          data-testid="export-open"
          onClick={async () => {
            playback.pause();
            if (await backendAvailable()) setExporting(true);
            else toast.error("Start the local server (scripts/start) to export videos. Preview plays the full video without it.");
          }}
        >
          <Download /> Export video
        </Button>
      </header>

      <div className="flex min-h-0 flex-1">
        <LeftRail />
        {leftOpen ? (
          <>
            <div className="shrink-0" style={{ width: leftW }}>
              <LeftPanelContent />
            </div>
            <Splitter direction="x" label="Resize left panel" onDrag={(d) => setLeftW((w) => clamp(w + d, 220, 460))} />
          </>
        ) : (
          <div className="w-px bg-border" />
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1">
            <CanvasStage project={project} rendererRef={rendererRef} />
          </div>
          <Splitter direction="y" label="Resize timeline" onDrag={(d) => setTimelineH((h) => clamp(h - d, 120, 560))} />
          <div className="shrink-0" style={{ height: timelineH }}>
            <Timeline />
          </div>
        </div>
        {rightOpen ? (
          <>
            <Splitter direction="x" label="Resize properties panel" onDrag={(d) => setRightW((w) => clamp(w - d, 260, 460))} />
            <div className="shrink-0" style={{ width: rightW }}>
              <PropertiesPanel />
            </div>
          </>
        ) : null}
      </div>
      <PreviewDialog project={project} open={preview} onOpenChange={setPreview} />
      <ExportDialog project={project} open={exporting} onOpenChange={setExporting} save={saveForExport} />
    </div>
  );
}

function ProjectName() {
  const name = useEditor((s) => s.project?.name ?? "");
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      aria-label="Project name"
      className="h-7 w-64 rounded-md border border-transparent bg-transparent px-2 font-medium outline-none hover:border-input focus-visible:border-ring focus-visible:bg-background/60"
      value={draft ?? name}
      maxLength={160}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const v = draft?.trim();
        if (v && v !== name) useEditor.getState().mutate((d) => void (d.name = v));
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setDraft(null);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

function HistoryButtons() {
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  return (
    <>
      <Tip label="Undo" shortcut="Ctrl+Z">
        <Button variant="ghost" size="icon-sm" disabled={!canUndo} onClick={() => useEditor.getState().undo()} aria-label="Undo">
          <Undo2 />
        </Button>
      </Tip>
      <Tip label="Redo" shortcut="Ctrl+Y">
        <Button variant="ghost" size="icon-sm" disabled={!canRedo} onClick={() => useEditor.getState().redo()} aria-label="Redo">
          <Redo2 />
        </Button>
      </Tip>
    </>
  );
}
