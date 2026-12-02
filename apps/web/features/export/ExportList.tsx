"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, CircleSlash, Download, Loader2, Play, RotateCcw, Trash2, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cancelRender, deleteExport, exportUrl, formatBytes, isActive, jobLabel, listExports, listJobs, removeJob, retryRender, type ExportedVideo, type RenderJob } from "@/services/render-service";
import { formatTime } from "@/stores/playback";

const POLL_MS = 700;
const onError = (e: unknown) => toast.error(e instanceof Error ? e.message : "Something went wrong");

/** Jobs and exported videos, for one project or for all. Polls while anything is rendering. */
export function useExports(projectId?: string, enabled = true) {
  const qc = useQueryClient();
  const jobs = useQuery({
    queryKey: ["render-jobs", projectId ?? "all"],
    queryFn: () => listJobs(projectId),
    enabled,
    refetchInterval: (q) => (q.state.data?.some(isActive) ? POLL_MS : false),
  });
  const exports = useQuery({ queryKey: ["render-exports", projectId ?? "all"], queryFn: () => listExports(projectId), enabled });

  // A job that just finished has a new file: refresh the history, and say so once.
  const seen = useRef(new Map<string, string>());
  useEffect(() => {
    for (const job of jobs.data ?? []) {
      const before = seen.current.get(job.id);
      seen.current.set(job.id, job.status);
      if (!before || before === job.status || (before !== "queued" && before !== "running")) continue;
      if (job.status === "completed") {
        void qc.invalidateQueries({ queryKey: ["render-exports"] });
        toast.success(`"${job.projectName}" was exported as ${job.format.toUpperCase()}.`);
        for (const warning of job.warnings) toast.warning(warning);
      } else if (job.status === "failed") toast.error(`The export failed: ${job.error ?? "unknown error"}`);
    }
  }, [jobs.data, qc]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["render-jobs"] });
    void qc.invalidateQueries({ queryKey: ["render-exports"] });
  };
  return { jobs, exports, refresh };
}

export function ExportList({ projectId, showProject }: { projectId?: string; showProject?: boolean }) {
  const { jobs, exports, refresh } = useExports(projectId);
  const cancel = useMutation({ mutationFn: cancelRender, onSettled: refresh, onError });
  const retry = useMutation({ mutationFn: retryRender, onSettled: refresh, onError });
  const dismiss = useMutation({ mutationFn: removeJob, onSettled: refresh, onError });
  const remove = useMutation({ mutationFn: deleteExport, onSuccess: () => toast.success("Video deleted"), onSettled: refresh, onError });

  // Finished jobs live on as rows of the history below; only what still needs attention is listed here.
  const open = (jobs.data ?? []).filter((j) => j.status !== "completed");
  const videos = exports.data ?? [];

  if (jobs.isLoading || exports.isLoading)
    return (
      <p className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading exports
      </p>
    );
  if (jobs.isError || exports.isError) return <p className="text-destructive">Could not read the exports: {String((jobs.error ?? exports.error)?.message)}</p>;

  return (
    <div className="flex flex-col gap-4">
      {open.length > 0 ? (
        <ul className="flex flex-col gap-2" data-testid="render-jobs">
          {open.map((job) => (
            <JobRow key={job.id} job={job} showProject={showProject} busy={cancel.isPending || retry.isPending} onCancel={() => cancel.mutate(job.id)} onRetry={() => retry.mutate(job.id)} onDismiss={() => dismiss.mutate(job.id)} />
          ))}
        </ul>
      ) : null}

      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Exported videos</h3>
        {videos.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground">{projectId ? "This project has not been exported yet." : "No videos have been exported yet. Open a project and choose Export video."}</p>
        ) : (
          <ul className="flex flex-col gap-1.5" data-testid="render-exports">
            {videos.map((video) => (
              <VideoRow key={video.id} video={video} showProject={showProject} onDelete={() => remove.mutate(video.id)} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function JobRow({ job, showProject, busy, onCancel, onRetry, onDismiss }: { job: RenderJob; showProject?: boolean; busy: boolean; onCancel(): void; onRetry(): void; onDismiss(): void }) {
  const active = isActive(job);
  const percent = Math.round(job.progress * 100);
  return (
    <li className="rounded-lg border bg-background/40 p-3" data-testid="render-job" data-status={job.status}>
      <div className="flex items-center gap-2">
        {active ? <Loader2 className="size-4 shrink-0 animate-spin text-primary" /> : job.status === "failed" ? <CircleAlert className="size-4 shrink-0 text-destructive" /> : <CircleSlash className="size-4 shrink-0 text-muted-foreground" />}
        <span className="min-w-0 flex-1 truncate font-medium">
          {showProject ? `${job.projectName} · ` : ""}
          {job.format.toUpperCase()} · {job.width}×{job.height} · {job.fps} fps · {formatTime(job.duration)}
          {job.attempts > 1 ? ` · attempt ${job.attempts}` : ""}
        </span>
        {active ? (
          <>
            <span className="font-mono text-xs tabular-nums" data-testid="render-percent">
              {percent}%
            </span>
            <Button size="sm" variant="outline" disabled={busy} onClick={onCancel} data-testid="render-cancel">
              <X /> Cancel
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" variant="outline" disabled={busy} onClick={onRetry} data-testid="render-retry">
              <RotateCcw /> Retry
            </Button>
            <Button size="icon-sm" variant="ghost" onClick={onDismiss} aria-label="Remove from the list">
              <X />
            </Button>
          </>
        )}
      </div>
      {active ? (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <div className="h-full bg-primary transition-[width] duration-500" style={{ width: `${percent}%` }} />
        </div>
      ) : null}
      <p className={job.status === "failed" ? "mt-1.5 text-xs break-words text-destructive" : "mt-1.5 text-xs text-muted-foreground"} data-testid="render-label">
        {jobLabel(job)}
      </p>
    </li>
  );
}

function VideoRow({ video, showProject, onDelete }: { video: ExportedVideo; showProject?: boolean; onDelete(): void }) {
  return (
    <li className="flex items-center gap-3 rounded-lg border bg-background/40 px-3 py-2" data-testid="render-export">
      {video.missing ? <TriangleAlert className="size-4 shrink-0 text-amber-500" /> : <CircleCheck className="size-4 shrink-0 text-emerald-500" />}
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium" title={video.fileName}>
          {showProject ? video.title || video.fileName : video.fileName}
        </div>
        <div className="text-xs text-muted-foreground">
          {video.missing ? "The file is no longer in the exports folder · " : ""}
          {video.format.toUpperCase()} · {video.width}×{video.height} · {video.fps} fps · {formatTime(video.duration)} · {formatBytes(video.sizeBytes)} · {new Date(video.createdAt).toLocaleString()}
        </div>
      </div>
      {video.missing ? null : (
        <>
          <Button size="sm" variant="outline" nativeButton={false} render={<a href={exportUrl(video)} target="_blank" rel="noreferrer" />}>
            <Play /> Play
          </Button>
          <Button size="sm" nativeButton={false} render={<a href={exportUrl(video, true)} download={video.fileName} data-testid="render-download" />}>
            <Download /> Download
          </Button>
        </>
      )}
      <Button size="icon-sm" variant="ghost" onClick={onDelete} aria-label={`Delete ${video.fileName}`}>
        <Trash2 />
      </Button>
    </li>
  );
}
