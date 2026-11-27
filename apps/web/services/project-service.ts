/**
 * Project persistence. Two implementations of one interface:
 * - ApiProjectService: the local FastAPI backend (SQLite + files under data/). Used whenever it is running.
 * - IndexedDbProjectService: the browser's IndexedDB. Fallback when the backend is offline (no audio there).
 */
import { createStore, del, get, keys, set } from "idb-keyval";
import { projectDuration } from "@toonstudio/animation-engine";
import { ASSET_CATALOG } from "@toonstudio/character-assets";
import { newId, parseProject, validateReferences, type Project } from "@toonstudio/scene-schema";
import type { ProjectSummary } from "@toonstudio/shared-types";
import { api, API_BASE, apiUrl, backendAvailable, projectFileUrl } from "./api";

export interface ProjectService {
  list(): Promise<ProjectSummary[]>;
  get(id: string): Promise<Project>;
  save(project: Project, thumbnail?: string | null): Promise<void>;
  rename(id: string, name: string): Promise<void>;
  duplicate(id: string): Promise<Project>;
  remove(id: string): Promise<void>;
  /** Where projects are stored: on disk through the backend, or in this browser. */
  readonly kind: "disk" | "browser";
  /** Serialise a project and its media to a portable file. */
  exportFile(id: string): Promise<{ blob: Blob; extension: string }>;
  importFile(file: File): Promise<Project>;
  /** Store an imported image for a project; returns the relative asset reference. */
  saveAsset(projectId: string, file: File): Promise<string>;
  /** URLs (or data URLs) of every media file of a project, keyed by relative reference. */
  loadAssets(projectId: string): Promise<Record<string, string>>;
}

export class ProjectValidationError extends Error {
  constructor(
    message: string,
    readonly issues: { path: string; message: string }[],
  ) {
    super(message);
  }
}

interface StoredProject {
  project: Project;
  thumbnail: string | null;
}

interface ExportBundle {
  format: "toonstudio-project";
  version: 1;
  project: Project;
  thumbnail: string | null;
  assets: Record<string, string>;
}

const ALLOWED_IMAGE_TYPES: Record<string, string> = { "image/svg+xml": "svg", "image/png": "png", "image/jpeg": "jpg" };
export const MAX_ASSET_BYTES = 8 * 1024 * 1024;

function checked(input: unknown): Project {
  const parsed = parseProject(input);
  if (!parsed.ok) throw new ProjectValidationError("This file is not a valid ToonStudio project.", parsed.issues);
  const issues = validateReferences(parsed.project, ASSET_CATALOG);
  if (issues.length) throw new ProjectValidationError("The project references assets that do not exist.", issues);
  return parsed.project;
}

async function readAsDataUrl(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${file.type};base64,${btoa(binary)}`;
}

class IndexedDbProjectService implements ProjectService {
  readonly kind = "browser" as const;
  private projects = createStore("toonstudio-projects", "projects");
  private assets = createStore("toonstudio-assets", "assets");

  async list(): Promise<ProjectSummary[]> {
    const ids = (await keys(this.projects)) as string[];
    const rows = await Promise.all(ids.map((id) => get<StoredProject>(id, this.projects)));
    return rows
      .filter((r): r is StoredProject => !!r)
      .map(({ project, thumbnail }) => ({
        id: project.id,
        name: project.name,
        aspectRatio: project.aspectRatio,
        duration: projectDuration(project),
        sceneCount: project.scenes.length,
        thumbnail,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
      }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async get(id: string): Promise<Project> {
    const row = await get<StoredProject>(id, this.projects);
    if (!row) throw new Error("Project not found");
    return checked(row.project);
  }

  async save(project: Project, thumbnail?: string | null): Promise<void> {
    const valid = checked(project);
    const existing = await get<StoredProject>(valid.id, this.projects);
    await set(valid.id, { project: valid, thumbnail: thumbnail === undefined ? (existing?.thumbnail ?? null) : thumbnail }, this.projects);
  }

  async rename(id: string, name: string): Promise<void> {
    const row = await get<StoredProject>(id, this.projects);
    if (!row) throw new Error("Project not found");
    const trimmed = name.trim().slice(0, 160);
    if (!trimmed) throw new Error("Name cannot be empty");
    await set(id, { ...row, project: { ...row.project, name: trimmed, updatedAt: new Date().toISOString() } }, this.projects);
  }

  async duplicate(id: string): Promise<Project> {
    const row = await get<StoredProject>(id, this.projects);
    if (!row) throw new Error("Project not found");
    const now = new Date().toISOString();
    const copy: Project = { ...structuredClone(row.project), id: newId("proj"), name: `${row.project.name} (copy)`, createdAt: now, updatedAt: now };
    await set(copy.id, { project: copy, thumbnail: row.thumbnail }, this.projects);
    const assets = await this.loadAssets(id);
    await Promise.all(Object.entries(assets).map(([ref, data]) => set(`${copy.id}/${ref}`, data, this.assets)));
    return copy;
  }

  async remove(id: string): Promise<void> {
    await del(id, this.projects);
    const all = (await keys(this.assets)) as string[];
    await Promise.all(all.filter((k) => k.startsWith(`${id}/`)).map((k) => del(k, this.assets)));
  }

  async exportFile(id: string): Promise<{ blob: Blob; extension: string }> {
    const row = await get<StoredProject>(id, this.projects);
    if (!row) throw new Error("Project not found");
    const bundle: ExportBundle = { format: "toonstudio-project", version: 1, project: row.project, thumbnail: row.thumbnail, assets: await this.loadAssets(id) };
    return { blob: new Blob([JSON.stringify(bundle)], { type: "application/json" }), extension: "toonstudio.json" };
  }

  async importFile(file: File): Promise<Project> {
    if (file.size > 200 * 1024 * 1024) throw new Error("File is too large to import.");
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      throw new Error("The file is not valid JSON.");
    }
    const bundle = data as Partial<ExportBundle>;
    // Accept both an export bundle and a bare project.json document.
    const raw = bundle && bundle.format === "toonstudio-project" ? bundle.project : data;
    const project = checked(raw);
    const now = new Date().toISOString();
    const imported: Project = { ...project, id: newId("proj"), updatedAt: now };
    const thumbnail = typeof bundle.thumbnail === "string" && bundle.thumbnail.startsWith("data:image/") ? bundle.thumbnail : null;
    await set(imported.id, { project: imported, thumbnail }, this.projects);
    if (bundle.assets && typeof bundle.assets === "object") {
      for (const [ref, value] of Object.entries(bundle.assets)) {
        if (!/^assets\/[a-z0-9-]+\.(svg|png|jpg)$/.test(ref)) continue;
        if (typeof value !== "string" || !/^data:image\/(svg\+xml|png|jpeg);base64,/.test(value)) continue;
        await set(`${imported.id}/${ref}`, value, this.assets);
      }
    }
    return imported;
  }

  async saveAsset(projectId: string, file: File): Promise<string> {
    const ext = ALLOWED_IMAGE_TYPES[file.type];
    if (!ext) throw new Error("Only SVG, PNG and JPEG images can be imported.");
    if (file.size > MAX_ASSET_BYTES) throw new Error("Image is larger than 8 MB.");
    const ref = `assets/${newId("img")}.${ext}`;
    await set(`${projectId}/${ref}`, await readAsDataUrl(file), this.assets);
    return ref;
  }

  async loadAssets(projectId: string): Promise<Record<string, string>> {
    const all = (await keys(this.assets)) as string[];
    const mine = all.filter((k) => k.startsWith(`${projectId}/`));
    const out: Record<string, string> = {};
    await Promise.all(
      mine.map(async (k) => {
        const v = await get<string>(k, this.assets);
        if (v) out[k.slice(projectId.length + 1)] = v;
      }),
    );
    return out;
  }
}

class ApiProjectService implements ProjectService {
  readonly kind = "disk" as const;
  /** Ids known to exist on the server, so a first save can POST instead of probing with PUT. */
  private known = new Set<string>();

  async list(): Promise<ProjectSummary[]> {
    const rows = await api<ProjectSummary[]>("/projects");
    for (const r of rows) this.known.add(r.id);
    return rows.map((r) => ({ ...r, thumbnail: r.thumbnail ? apiUrl(r.thumbnail) : null }));
  }

  async get(id: string): Promise<Project> {
    const { project } = await api<{ project: unknown }>(`/projects/${encodeURIComponent(id)}`);
    this.known.add(id);
    return checked(project);
  }

  async save(project: Project, thumbnail?: string | null): Promise<void> {
    const valid = checked(project);
    const body = { project: valid, thumbnail: thumbnail ?? undefined };
    const update = () => api(`/projects/${encodeURIComponent(valid.id)}`, { method: "PUT", json: body });
    if (this.known.has(valid.id)) return void (await update());
    try {
      await api("/projects", { method: "POST", json: body });
    } catch (e) {
      if ((e as { status?: number }).status !== 409) throw e;
      await update(); // it existed after all (e.g. created in another tab)
    }
    this.known.add(valid.id);
  }

  async rename(id: string, name: string): Promise<void> {
    if (!name.trim()) throw new Error("Name cannot be empty");
    await api(`/projects/${encodeURIComponent(id)}`, { method: "PATCH", json: { name: name.trim().slice(0, 160) } });
  }

  async duplicate(id: string): Promise<Project> {
    const { project } = await api<{ project: unknown }>(`/projects/${encodeURIComponent(id)}/duplicate`, { method: "POST" });
    return checked(project);
  }

  async remove(id: string): Promise<void> {
    await api(`/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  async exportFile(id: string): Promise<{ blob: Blob; extension: string }> {
    const res = await fetch(`${API_BASE}/api/v1/projects/${encodeURIComponent(id)}/export`);
    if (!res.ok) throw new Error("The project could not be exported.");
    return { blob: await res.blob(), extension: "toonstudio.zip" };
  }

  async importFile(file: File): Promise<Project> {
    if (file.name.toLowerCase().endsWith(".json")) {
      // Check the document against the full schema before the server stores it.
      let data: unknown;
      try {
        data = JSON.parse(await file.text());
      } catch {
        throw new Error("The file is not valid JSON.");
      }
      const bundle = data as Partial<ExportBundle>;
      checked(bundle && bundle.format === "toonstudio-project" ? bundle.project : data);
    }
    const form = new FormData();
    form.append("file", file);
    const { project } = await api<{ project: unknown }>("/projects/import", { method: "POST", body: form });
    try {
      return checked(project);
    } catch (e) {
      // The archive held a document the editor cannot open: do not leave it behind.
      await this.remove((project as { id: string }).id).catch(() => {});
      throw e;
    }
  }

  async saveAsset(projectId: string, file: File): Promise<string> {
    const form = new FormData();
    form.append("projectId", projectId);
    form.append("kind", "image");
    form.append("file", file);
    return (await api<{ ref: string }>("/media/upload", { method: "POST", body: form })).ref;
  }

  async loadAssets(projectId: string): Promise<Record<string, string>> {
    const { files } = await api<{ files: string[] }>(`/projects/${encodeURIComponent(projectId)}/files`);
    return Object.fromEntries(files.map((ref) => [ref, projectFileUrl(projectId, ref)]));
  }
}

export const browserProjectService = new IndexedDbProjectService();
export const apiProjectService = new ApiProjectService();

/** The backend when it is running, otherwise browser storage. */
export async function activeService(): Promise<ProjectService> {
  return (await backendAvailable()) ? apiProjectService : browserProjectService;
}

/** Facade used by the UI: every call goes to whichever store is active. */
export const projectService = {
  kind: async () => (await activeService()).kind,
  list: async () => (await activeService()).list(),
  get: async (id: string) => (await activeService()).get(id),
  save: async (project: Project, thumbnail?: string | null) => (await activeService()).save(project, thumbnail),
  rename: async (id: string, name: string) => (await activeService()).rename(id, name),
  duplicate: async (id: string) => (await activeService()).duplicate(id),
  remove: async (id: string) => (await activeService()).remove(id),
  exportFile: async (id: string) => (await activeService()).exportFile(id),
  importFile: async (file: File) => (await activeService()).importFile(file),
  saveAsset: async (projectId: string, file: File) => (await activeService()).saveAsset(projectId, file),
  loadAssets: async (projectId: string) => (await activeService()).loadAssets(projectId),
};

/**
 * Copy projects created in the browser (Phase 1 storage) into the backend.
 * Returns how many were moved; the browser copies are removed once stored on disk.
 */
export async function migrateBrowserProjects(): Promise<number> {
  const rows = await browserProjectService.list();
  let moved = 0;
  for (const row of rows) {
    const { blob } = await browserProjectService.exportFile(row.id);
    await apiProjectService.importFile(new File([blob], "browser-project.json", { type: "application/json" }));
    await browserProjectService.remove(row.id);
    moved++;
  }
  return moved;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function safeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9-_ ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "project";
}
