/** Video export through the local backend: render jobs and the exported files. */
import type { ResolutionId } from "@toonstudio/shared-types";
import { api, apiUrl } from "./api";

export type VideoFormat = "mp4" | "webm";
export type JobStatus = "queued" | "running" | "completed" | "failed" | "cancelled";

export interface ExportedVideo {
  id: string;
  jobId: string;
  projectId: string;
  /** Project name when it was exported. */
  title: string;
  fileName: string;
  format: VideoFormat;
  width: number;
  height: number;
  fps: number;
  duration: number;
  sizeBytes: number;
  url: string;
  createdAt: string;
  /** The file was removed from the exports folder by hand. */
  missing?: boolean;
}

export interface RenderJob {
  id: string;
  projectId: string;
  projectName: string;
  status: JobStatus;
  /** While running: preparing | downloading-browser | rendering | audio. */
  stage: string;
  progress: number;
  frame: number;
  frames: number;
  warnings: string[];
  format: VideoFormat;
  resolution: ResolutionId;
  width: number;
  height: number;
  fps: number;
  duration: number;
  attempts: number;
  error: string | null;
  export: ExportedVideo | null;
  createdAt: string;
  updatedAt: string;
}

export const isActive = (job: RenderJob) => job.status === "queued" || job.status === "running";

const query = (projectId?: string) => (projectId ? `?projectId=${encodeURIComponent(projectId)}` : "");

export async function startRender(input: { projectId: string; format: VideoFormat; resolution: ResolutionId }): Promise<RenderJob> {
  return (await api<{ job: RenderJob }>("/render/jobs", { method: "POST", json: input })).job;
}

export async function listJobs(projectId?: string): Promise<RenderJob[]> {
  return (await api<{ jobs: RenderJob[] }>(`/render/jobs${query(projectId)}`)).jobs;
}

export async function cancelRender(jobId: string): Promise<RenderJob> {
  return (await api<{ job: RenderJob }>(`/render/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST" })).job;
}

export async function retryRender(jobId: string): Promise<RenderJob> {
  return (await api<{ job: RenderJob }>(`/render/jobs/${encodeURIComponent(jobId)}/retry`, { method: "POST" })).job;
}

export async function removeJob(jobId: string): Promise<void> {
  await api(`/render/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
}

export async function listExports(projectId?: string): Promise<ExportedVideo[]> {
  return (await api<{ exports: ExportedVideo[] }>(`/render/exports${query(projectId)}`)).exports;
}

export async function deleteExport(exportId: string): Promise<void> {
  await api(`/render/exports/${encodeURIComponent(exportId)}`, { method: "DELETE" });
}

/** URL that plays the video in the browser, or downloads it. */
export function exportUrl(video: ExportedVideo, download = false): string {
  return apiUrl(video.url) + (download ? "?download=true" : "");
}

/** What a job is doing, in words. */
export function jobLabel(job: RenderJob): string {
  if (job.status === "queued") return "Waiting for another export to finish";
  if (job.status === "completed") return "Finished";
  if (job.status === "cancelled") return "Cancelled";
  if (job.status === "failed") return job.error ?? "The export failed";
  if (job.stage === "downloading-browser") return "Downloading the headless browser (first export only)";
  if (job.stage === "rendering") return job.frames ? `Rendering frame ${Math.min(job.frame, job.frames)} of ${job.frames}` : "Rendering";
  if (job.stage === "audio") return "Adding the sound";
  return "Preparing the renderer";
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}
