/** Thin client for the local FastAPI backend (response envelope: {success, data, error}). */
import type { ApiResponse } from "@toonstudio/shared-types";

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

/** Absolute URL for an API path such as "/api/v1/projects/x/files/audio/a.wav". */
export function apiUrl(path: string): string {
  return path.startsWith("http") ? path : `${API_BASE}${path}`;
}

export function projectFileUrl(projectId: string, ref: string): string {
  return `${API_BASE}/api/v1/projects/${encodeURIComponent(projectId)}/files/${ref}`;
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const { json, timeoutMs, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (json !== undefined) headers.set("Content-Type", "application/json");
  const controller = new AbortController();
  const timer = timeoutMs ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/v1${path}`, { ...rest, headers, body: json !== undefined ? JSON.stringify(json) : rest.body, signal: rest.signal ?? controller.signal });
  } catch {
    throw new ApiError("The local ToonStudio server is not reachable. Start it with scripts/start.", 0, "offline");
  } finally {
    if (timer) clearTimeout(timer);
  }
  let body: ApiResponse<T> | null = null;
  try {
    body = (await res.json()) as ApiResponse<T>;
  } catch {
    /* not JSON */
  }
  if (!res.ok || !body || !body.success) {
    const err = body?.error;
    const detail = Array.isArray(err?.details) && err.details[0]?.path ? ` (${err.details[0].path}: ${err.details[0].message})` : "";
    throw new ApiError((err?.message ?? `Request failed (${res.status})`) + detail, res.status, err?.code ?? "http_error", err?.details);
  }
  return body.data as T;
}

let probe: { at: number; result: Promise<boolean> } | null = null;

/** Is the backend up? Cached: a positive answer for the session, a negative one for 5 s. */
export function backendAvailable(force = false): Promise<boolean> {
  const now = Date.now();
  if (!force && probe && (probe.at === Infinity || now - probe.at < 5000)) return probe.result;
  const result = api<{ status: string }>("/health", { timeoutMs: 1500 })
    .then(() => {
      if (probe?.result === result) probe.at = Infinity;
      return true;
    })
    .catch(() => false);
  probe = { at: now, result };
  return result;
}
