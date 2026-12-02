"use client";

import { ArrowLeft, Check, Download, Eye, Gauge, History, Loader2, PanelLeft, PanelRight, Redo2, Save, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { AspectRatio } from "@toonstudio/shared-types";
import { Tip } from "@/components/tip";
import { Button } from "@/components/ui/button";
import { backendAvailable } from "@/services/api";
import { useEditor } from "@/stores/editor-store";
import { playback } from "@/stores/playback";

/** The bar above the stage: project name, saving, undo / redo, view toggles, preview and export. */
export function StudioHeader({ saving, onSave, onHistory, onPreview, onExport }: { saving: boolean; onSave(quiet?: boolean): Promise<void>; onHistory(): void; onPreview(): void; onExport(): void }) {
  const aspectRatio = useEditor((s) => s.project?.aspectRatio ?? "9:16");
  const leftOpen = useEditor((s) => s.leftOpen);
  const rightOpen = useEditor((s) => s.rightOpen);
  const lowRes = useEditor((s) => s.lowResPreview);
  const e = useEditor.getState;
  return (
    <header className="flex h-11 shrink-0 items-center gap-1 border-b bg-sidebar px-2">
      <Tip label="Back to projects">
        <Button nativeButton={false} render={<Link href="/" />} variant="ghost" size="icon-sm" aria-label="Back to projects">
          <ArrowLeft />
        </Button>
      </Tip>
      <ProjectName />
      <SaveStatus saving={saving} />
      <Autosave save={onSave} />
      <Tip label="Save" shortcut="Ctrl+S">
        <Button variant="ghost" size="icon-sm" onClick={() => void onSave(false)} aria-label="Save">
          <Save />
        </Button>
      </Tip>
      <Tip label="Version history: go back to an earlier state of this project">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Version history"
          data-testid="versions-open"
          onClick={async () => {
            if (await backendAvailable()) onHistory();
            else toast.error("Version history is kept by the local server. Start it with scripts/start.");
          }}
        >
          <History />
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
          value={aspectRatio}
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
      <Button variant="outline" size="sm" onClick={() => { playback.pause(); onPreview(); }}>
        <Eye /> Preview
      </Button>
      <Button
        size="sm"
        data-testid="export-open"
        onClick={async () => {
          playback.pause();
          if (await backendAvailable()) onExport();
          else toast.error("Start the local server (scripts/start) to export videos. Preview plays the full video without it.");
        }}
      >
        <Download /> Export video
      </Button>
    </header>
  );
}

/** Saves shortly after the last change. Renders nothing; it exists so that edits re-render this, not the studio. */
function Autosave({ save }: { save(): Promise<void> }) {
  const revision = useEditor((s) => s.revision);
  const dirty = useEditor((s) => s.revision !== s.savedRevision);
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => void save(), 1500);
    return () => clearTimeout(timer);
  }, [revision, dirty, save]);
  return null;
}

function SaveStatus({ saving }: { saving: boolean }) {
  const dirty = useEditor((s) => s.revision !== s.savedRevision);
  return (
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
