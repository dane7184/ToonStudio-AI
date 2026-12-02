"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { projectDuration } from "@toonstudio/animation-engine";
import type { Project } from "@toonstudio/scene-schema";
import { outputSize, RESOLUTIONS, type ResolutionId } from "@toonstudio/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/services/api";
import { startRender, type VideoFormat } from "@/services/render-service";
import { formatTime } from "@/stores/playback";
import { ExportList } from "./ExportList";

const FORMATS: { id: VideoFormat; label: string; hint: string }[] = [
  { id: "mp4", label: "MP4", hint: "H.264 + AAC. Plays everywhere; use this for Reels, TikTok and Shorts." },
  { id: "webm", label: "WebM", hint: "VP8 + Opus. For the web; smaller files, slower to render." },
];

/**
 * Export the open project. `save` must store the document first: the server
 * renders the project as saved, from a copy taken when the export starts.
 */
export function ExportDialog({ project, open, onOpenChange, save }: { project: Project; open: boolean; onOpenChange(open: boolean): void; save(): Promise<void> }) {
  const qc = useQueryClient();
  const [format, setFormat] = useState<VideoFormat>("mp4");
  const [chosen, setResolution] = useState<ResolutionId | null>(null);
  const defaults = useQuery({ queryKey: ["settings"], queryFn: () => api<{ settings: { default_resolution: ResolutionId } }>("/settings"), enabled: open });
  const resolution = chosen ?? defaults.data?.settings.default_resolution ?? "720p";
  const size = outputSize(project.aspectRatio, resolution);
  const duration = projectDuration(project);

  const start = useMutation({
    mutationFn: async () => {
      await save();
      return startRender({ projectId: project.id, format, resolution });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["render-jobs"] }),
    onError: (e) => toast.error(e instanceof Error ? e.message : "The export could not be started"),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Export video</DialogTitle>
          <DialogDescription>
            {project.name} · {project.aspectRatio} · {formatTime(duration)} · {project.fps} fps. The video is rendered on this computer; you can close this window and keep editing while it renders.
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto pr-1">
          <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-muted-foreground">Format</span>
              <div className="flex gap-1.5">
                {FORMATS.map((f) => (
                  <Button key={f.id} type="button" size="sm" variant={format === f.id ? "default" : "outline"} aria-pressed={format === f.id} onClick={() => setFormat(f.id)} data-testid={`export-format-${f.id}`}>
                    {f.label}
                  </Button>
                ))}
              </div>
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs text-muted-foreground">Resolution</span>
              <select className="h-7 rounded-md border border-input bg-background px-1.5" value={resolution} onChange={(e) => setResolution(e.target.value as ResolutionId)} data-testid="export-resolution">
                {(Object.keys(RESOLUTIONS) as ResolutionId[]).map((id) => {
                  const s = outputSize(project.aspectRatio, id);
                  return (
                    <option key={id} value={id}>
                      {id} ({s.width}×{s.height})
                    </option>
                  );
                })}
              </select>
            </label>
            <Button type="button" className="ml-auto" disabled={start.isPending} onClick={() => start.mutate()} data-testid="export-start">
              {start.isPending ? <Loader2 className="animate-spin" /> : <Download />} Export {size.width}×{size.height} {format.toUpperCase()}
            </Button>
          </div>
          <p className="-mt-2 text-xs text-muted-foreground">{FORMATS.find((f) => f.id === format)?.hint}</p>

          <div className="border-t pt-4">{open ? <ExportList projectId={project.id} /> : null}</div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
