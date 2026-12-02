/** Backup and restore through the local backend: versions of one project, and an archive of everything. */
import type { Project } from "@toonstudio/scene-schema";
import { api, API_BASE } from "./api";

export interface ProjectVersion {
  /** Snapshot file name; the id of the version. */
  file: string;
  reason: "autosave" | "manual" | "before-restore" | string;
  label: string;
  /** Local time of the server, without a zone: "2026-11-27T18:40:12". */
  savedAt: string;
  sizeBytes: number;
  name: string;
  sceneCount: number;
  duration: number;
  /** False when the snapshot file is damaged. */
  readable: boolean;
}

export interface RestoreReport {
  restored: string[];
  replaced: string[];
  skipped: string[];
  failed: { project: string; reason: string }[];
  settings: number;
  exports: number;
}

const id = (projectId: string) => encodeURIComponent(projectId);

export async function listVersions(projectId: string): Promise<ProjectVersion[]> {
  return (await api<{ versions: ProjectVersion[] }>(`/projects/${id(projectId)}/versions`)).versions;
}

/** Keep the document as it is now as a version. */
export async function backupNow(projectId: string): Promise<void> {
  await api(`/projects/${id(projectId)}/backup`, { method: "POST" });
}

/** Make a version the current document. `missing` lists media the version refers to that is no longer on disk. */
export function restoreVersion(projectId: string, file: string): Promise<{ project: Project; missing: string[] }> {
  return api(`/projects/${id(projectId)}/versions/restore`, { method: "POST", json: { file } });
}

export function backupUrl(includeExports: boolean): string {
  return `${API_BASE}/api/v1/maintenance/backup?exports=${includeExports}`;
}

export function restoreBackup(file: File, mode: "skip" | "replace", settings: boolean): Promise<RestoreReport> {
  const form = new FormData();
  form.append("file", file);
  form.append("mode", mode);
  form.append("settings", String(settings));
  return api<RestoreReport>("/maintenance/restore", { method: "POST", body: form });
}

/** One line per outcome of a restore, for showing to the user. */
export function describeRestore(report: RestoreReport): string[] {
  const list = (names: string[]) => names.map((n) => `"${n}"`).join(", ");
  const lines: string[] = [];
  if (report.restored.length) lines.push(`Restored ${report.restored.length} project${report.restored.length === 1 ? "" : "s"}: ${list(report.restored)}.`);
  if (report.replaced.length) lines.push(`Replaced ${report.replaced.length} project${report.replaced.length === 1 ? "" : "s"} with the backup's copy: ${list(report.replaced)}. What was there is kept in each project's version history.`);
  if (report.skipped.length) lines.push(`Left ${report.skipped.length} existing project${report.skipped.length === 1 ? "" : "s"} untouched: ${list(report.skipped)}.`);
  for (const f of report.failed) lines.push(`Could not restore ${f.project}: ${f.reason}.`);
  if (report.exports) lines.push(`Restored ${report.exports} exported video${report.exports === 1 ? "" : "s"}.`);
  if (report.settings) lines.push(`Applied ${report.settings} setting${report.settings === 1 ? "" : "s"} from the backup.`);
  if (lines.length === 0) lines.push("The backup held nothing to restore.");
  return lines;
}
