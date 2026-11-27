/**
 * Project persistence. Phase 1 stores everything in the browser's IndexedDB
 * (local to this machine, works offline). The interface is what the editor
 * depends on; Phase 2 adds a FastAPI + SQLite + filesystem implementation
 * behind the same interface.
 */
import { createStore, del, get, keys, set } from "idb-keyval";
import { projectDuration } from "@toonstudio/animation-engine";
import { ASSET_CATALOG } from "@toonstudio/character-assets";
import { newId, parseProject, validateReferences, type Project } from "@toonstudio/scene-schema";
import type { ProjectSummary } from "@toonstudio/shared-types";

export interface ProjectService {
  list(): Promise<ProjectSummary[]>;
  get(id: string): Promise<Project>;
  save(project: Project, thumbnail?: string | null): Promise<void>;
  rename(id: string, name: string): Promise<void>;
  duplicate(id: string): Promise<Project>;
  remove(id: string): Promise<void>;
  /** Serialise a project (and its imported assets) to a portable JSON file. */
  exportFile(id: string): Promise<Blob>;
  importFile(file: File): Promise<Project>;
  /** Store an imported image for a project; returns the relative asset reference. */
  saveAsset(projectId: string, file: File): Promise<string>;
  /** Load every imported asset of a project as data URLs keyed by reference. */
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

  async exportFile(id: string): Promise<Blob> {
    const row = await get<StoredProject>(id, this.projects);
    if (!row) throw new Error("Project not found");
    const bundle: ExportBundle = { format: "toonstudio-project", version: 1, project: row.project, thumbnail: row.thumbnail, assets: await this.loadAssets(id) };
    return new Blob([JSON.stringify(bundle)], { type: "application/json" });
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

export const projectService: ProjectService = new IndexedDbProjectService();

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
