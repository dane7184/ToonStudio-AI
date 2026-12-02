"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { backupUrl, describeRestore, restoreBackup, type RestoreReport } from "@/services/backup-service";

/** Settings: download everything as one archive, or restore such an archive. */
export function BackupSection() {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [withExports, setWithExports] = useState(false);
  const [mode, setMode] = useState<"skip" | "replace">("skip");
  const [withSettings, setWithSettings] = useState(true);
  const [report, setReport] = useState<RestoreReport | null>(null);

  const restore = useMutation({
    mutationFn: (file: File) => restoreBackup(file, mode, withSettings),
    onSuccess: (r) => {
      setReport(r);
      if (r.failed.length) toast.warning("The backup was restored, but not all of it. See the details below.");
      else toast.success("Backup restored");
      for (const key of ["projects", "settings", "storage", "render-exports", "health", "voices"]) void qc.invalidateQueries({ queryKey: [key] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "The backup could not be restored"),
  });

  return (
    <section className="rounded-xl border bg-card p-4" data-testid="backup-section">
      <h2 className="mb-1 font-medium">Backup and restore</h2>
      <p className="mb-3 text-xs text-muted-foreground">A backup is one .zip with every project (scenes, audio, images and saved versions) and these settings. Keep it somewhere else, or use it to move to another computer.</p>

      <div className="flex flex-wrap items-center gap-3">
        <Button nativeButton={false} variant="outline" size="sm" render={<a href={backupUrl(withExports)} download data-testid="backup-download" />}>
          <Archive /> Back up everything
        </Button>
        <label className="flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={withExports} onChange={(e) => setWithExports(e.target.checked)} /> Include exported videos (much larger file)
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3 border-t pt-4">
        <Button variant="outline" size="sm" disabled={restore.isPending} onClick={() => input.current?.click()}>
          {restore.isPending ? <Loader2 className="animate-spin" /> : <ArchiveRestore />} Restore from a backup…
        </Button>
        <label className="flex items-center gap-1.5 text-xs">
          Projects that already exist here:
          <select className="h-7 rounded-md border border-input bg-background px-1.5" value={mode} onChange={(e) => setMode(e.target.value as "skip" | "replace")} aria-label="Projects that already exist" data-testid="restore-mode">
            <option value="skip">keep mine</option>
            <option value="replace">replace with the backup copy</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={withSettings} onChange={(e) => setWithSettings(e.target.checked)} /> Also restore settings
        </label>
        <input
          ref={input}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          data-testid="restore-file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) restore.mutate(file);
          }}
        />
      </div>
      {report ? (
        <ul className="mt-3 flex flex-col gap-1 rounded-lg border bg-background/40 p-3 text-xs" data-testid="restore-report">
          {describeRestore(report).map((line) => (
            <li key={line} className={line.startsWith("Could not") ? "text-destructive" : undefined}>
              {line}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
