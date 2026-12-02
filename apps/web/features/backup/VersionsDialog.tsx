"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History, Loader2, RotateCcw, Save, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { backupNow, listVersions, restoreVersion, type ProjectVersion } from "@/services/backup-service";
import { projectService } from "@/services/project-service";
import { projectAssets } from "@/stores/assets";
import { useEditor } from "@/stores/editor-store";
import { formatTime } from "@/stores/playback";

const onError = (e: unknown) => toast.error(e instanceof Error ? e.message : "Something went wrong");

/**
 * Earlier versions of the open project. `save` must store pending edits
 * first, so that "what I have now" is what gets kept when a version is restored.
 */
export function VersionsDialog({ projectId, open, onOpenChange, save }: { projectId: string; open: boolean; onOpenChange(open: boolean): void; save(): Promise<void> }) {
  const qc = useQueryClient();
  const versions = useQuery({ queryKey: ["versions", projectId], queryFn: () => listVersions(projectId), enabled: open });
  const refresh = () => qc.invalidateQueries({ queryKey: ["versions", projectId] });

  const keep = useMutation({
    mutationFn: async () => {
      await save();
      await backupNow(projectId);
    },
    onSuccess: () => {
      toast.success("This version is saved in the history");
      void refresh();
    },
    onError,
  });

  const restore = useMutation({
    mutationFn: async (version: ProjectVersion) => {
      await save();
      const { missing } = await restoreVersion(projectId, version.file);
      // Open the restored document through the normal path, so it gets the editor's full validation.
      const [doc, assets] = await Promise.all([projectService.get(projectId), projectService.loadAssets(projectId)]);
      return { doc, assets, missing };
    },
    onSuccess: ({ doc, assets, missing }) => {
      projectAssets.replaceAll(assets);
      useEditor.getState().load(doc);
      if (missing.length) toast.warning(`Restored. ${missing.length} media file${missing.length === 1 ? " this version uses is" : "s this version uses are"} no longer on disk and will be silent or missing.`);
      else toast.success("Version restored. What you had is kept in the history, so this can be undone.");
      void refresh();
      onOpenChange(false);
    },
    onError,
  });

  const busy = keep.isPending || restore.isPending;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Version history</DialogTitle>
          <DialogDescription>While you edit, a version is kept at most every five minutes (the last 20). Restoring one keeps what you have now as a new version.</DialogDescription>
        </DialogHeader>
        <div>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => keep.mutate()} data-testid="version-keep">
            {keep.isPending ? <Loader2 className="animate-spin" /> : <Save />} Keep the current state as a version
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {versions.isLoading ? (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Loading versions
            </p>
          ) : versions.isError ? (
            <p className="text-destructive">Could not read the versions: {versions.error instanceof Error ? versions.error.message : "unknown error"}</p>
          ) : versions.data && versions.data.length > 0 ? (
            <ul className="flex flex-col gap-1.5" data-testid="versions">
              {versions.data.map((v) => (
                <li key={v.file} className="flex items-center gap-3 rounded-lg border bg-background/40 px-3 py-2" data-testid="version">
                  {v.readable ? <History className="size-4 shrink-0 text-muted-foreground" /> : <TriangleAlert className="size-4 shrink-0 text-amber-500" />}
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">
                      {new Date(v.savedAt).toLocaleString()} <span className="ml-1 rounded-full border px-1.5 py-px text-[11px] font-normal text-muted-foreground">{v.label}</span>
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {v.readable ? `${v.name} · ${v.sceneCount} scene${v.sceneCount === 1 ? "" : "s"} · ${formatTime(v.duration)}` : "This version is damaged and cannot be restored"}
                    </div>
                  </div>
                  <Button size="sm" variant="outline" disabled={busy || !v.readable} onClick={() => restore.mutate(v)} data-testid="version-restore">
                    {restore.isPending && restore.variables?.file === v.file ? <Loader2 className="animate-spin" /> : <RotateCcw />} Restore
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground">No earlier versions yet. They appear here as you keep working.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
