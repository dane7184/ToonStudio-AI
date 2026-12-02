"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { History, Loader2, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { listVersions, restoreVersion, type ProjectVersion } from "@/services/backup-service";

/**
 * On the studio's error screen: go back to an earlier version of the project when the editor
 * cannot open the current one. The server keeps the current document as a version before it
 * restores, so this can be undone from the version history once the editor opens again.
 */
export function RestoreAfterCrash({ projectId, onRestored }: { projectId: string; onRestored(): void }) {
  const [open, setOpen] = useState(false);
  const versions = useQuery({ queryKey: ["versions", projectId], queryFn: () => listVersions(projectId), enabled: open, retry: false, gcTime: 0 });
  const restore = useMutation({
    mutationFn: (version: ProjectVersion) => restoreVersion(projectId, version.file),
    onSuccess: onRestored,
  });

  if (!open) {
    return (
      <div className="max-w-md space-y-2 text-muted-foreground">
        <p>If the editor keeps stopping on this project, an earlier version of it may still open.</p>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="crash-versions-open">
          <History /> Restore an earlier version
        </Button>
      </div>
    );
  }

  const readable = versions.data?.filter((v) => v.readable) ?? [];
  return (
    <div className="w-full max-w-md space-y-2 text-left">
      <p className="text-center text-muted-foreground">Choose the version to go back to. The project as it is now is kept in the version history, so this can be undone.</p>
      {versions.isLoading ? (
        <p className="flex items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading versions
        </p>
      ) : versions.isError ? (
        <p className="text-center text-destructive">Could not read the versions: {versions.error instanceof Error ? versions.error.message : "unknown error"}</p>
      ) : readable.length > 0 ? (
        <ul className="flex max-h-52 flex-col gap-1.5 overflow-y-auto pr-1" data-testid="crash-versions">
          {readable.map((v) => (
            <li key={v.file} className="flex items-center gap-3 rounded-lg border bg-background/40 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">
                  {new Date(v.savedAt).toLocaleString()} <span className="ml-1 rounded-full border px-1.5 py-px text-[11px] font-normal text-muted-foreground">{v.label}</span>
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {v.name} · {v.sceneCount} scene{v.sceneCount === 1 ? "" : "s"}
                </div>
              </div>
              <Button size="sm" variant="outline" disabled={restore.isPending} onClick={() => restore.mutate(v)} data-testid="crash-version-restore">
                {restore.isPending && restore.variables?.file === v.file ? <Loader2 className="animate-spin" /> : <RotateCcw />} Restore
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed p-3 text-center text-muted-foreground">There are no earlier versions of this project.</p>
      )}
      {restore.isError ? <p className="text-center text-destructive">Could not restore: {restore.error instanceof Error ? restore.error.message : "unknown error"}</p> : null}
    </div>
  );
}
