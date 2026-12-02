"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { locate } from "@toonstudio/animation-engine";
import type { Project } from "@toonstudio/scene-schema";
import { Button } from "@/components/ui/button";
import { VersionsDialog } from "@/features/backup/VersionsDialog";
import { ExportDialog } from "@/features/export/ExportDialog";
import { Timeline } from "@/features/timeline/Timeline";
import type { StageRenderer } from "@/lib/stage/stage-renderer";
import { projectService } from "@/services/project-service";
import { projectAssets } from "@/stores/assets";
import { useEditor } from "@/stores/editor-store";
import { playback } from "@/stores/playback";
import { CanvasStage } from "./CanvasStage";
import { LeftPanelContent, LeftRail } from "./LeftSidebar";
import { PreviewDialog } from "./PreviewDialog";
import { PropertiesPanel } from "./PropertiesPanel";
import { Splitter } from "./studio/Splitter";
import { StudioHeader } from "./studio/StudioHeader";
import { useProjectAudio } from "./studio/use-project-audio";
import { useStudioShortcuts } from "./studio/use-shortcuts";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The editor for one project: loading and saving, and the layout of stage, panels and timeline. */
export function Studio({ projectId }: { projectId: string }) {
  // Only what this shell needs: subscribing to the whole document here would re-render every panel on every edit.
  const ready = useEditor((s) => !!s.project);
  const leftOpen = useEditor((s) => s.leftOpen);
  const rightOpen = useEditor((s) => s.rightOpen);
  const rendererRef = useRef<StageRenderer | null>(null);
  const [leftW, setLeftW] = useState(280);
  const [rightW, setRightW] = useState(300);
  const [timelineH, setTimelineH] = useState(250);
  const [preview, setPreview] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [history, setHistory] = useState(false);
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

  // Save when leaving the page (autosave after edits lives in <Autosave />).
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

  useProjectAudio(loaded.data);

  // Follow playback into the next scene.
  useEffect(() => {
    return playback.onFrame((t) => {
      const s = useEditor.getState();
      if (!s.project || !playback.isPlaying()) return;
      const scene = s.project.scenes[locate(s.project, t).sceneIndex];
      if (scene && scene.id !== s.activeSceneId) s.setActiveScene(scene.id, false);
    });
  }, []);

  useStudioShortcuts(saveNow);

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
  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" /> Opening project
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <StudioHeader saving={saving} onSave={saveNow} onHistory={() => setHistory(true)} onPreview={() => setPreview(true)} onExport={() => setExporting(true)} />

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
            <CanvasStage rendererRef={rendererRef} />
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
      {preview ? <OpenDialog render={(project) => <PreviewDialog project={project} open onOpenChange={setPreview} />} /> : null}
      {history ? <VersionsDialog projectId={projectId} open onOpenChange={setHistory} save={saveForExport} /> : null}
      {exporting ? <OpenDialog render={(project) => <ExportDialog project={project} open onOpenChange={setExporting} save={saveForExport} />} /> : null}
    </div>
  );
}

/** Dialogs need the whole document, but only while they are open. */
function OpenDialog({ render }: { render(project: Project): React.ReactNode }) {
  const project = useEditor((s) => s.project);
  return project ? render(project) : null;
}
