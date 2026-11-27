/** Types shared by the web app, the API contract and the renderer. No runtime dependencies. */

export type AspectRatio = "9:16" | "16:9" | "1:1";

/** Logical stage size (authoring space) per aspect ratio. Export resolutions scale this. */
export const STAGE_SIZES: Record<AspectRatio, { width: number; height: number }> = {
  "9:16": { width: 1080, height: 1920 },
  "16:9": { width: 1920, height: 1080 },
  "1:1": { width: 1080, height: 1080 },
};

export const FRAME_RATES = [24, 30] as const;
export type FrameRate = (typeof FRAME_RATES)[number];

export const RESOLUTIONS = { "480p": 480, "720p": 720, "1080p": 1080 } as const;
export type ResolutionId = keyof typeof RESOLUTIONS;

/** Output pixel size for a resolution id: the id names the short edge. */
export function outputSize(aspect: AspectRatio, res: ResolutionId): { width: number; height: number } {
  const short = RESOLUTIONS[res];
  const even = (n: number) => Math.round(n / 2) * 2;
  if (aspect === "9:16") return { width: short, height: even((short * 16) / 9) };
  if (aspect === "16:9") return { width: even((short * 16) / 9), height: short };
  return { width: short, height: short };
}

/** Rhubarb Lip Sync mouth shapes (A-F basic, G/H/X extended). */
export const VISEMES = ["A", "B", "C", "D", "E", "F", "G", "H", "X"] as const;
export type Viseme = (typeof VISEMES)[number];

export interface MouthCue {
  start: number;
  end: number;
  value: Viseme;
}

export interface BackgroundManifestEntry {
  id: string;
  name: string;
  file: string;
  category: "indoor" | "outdoor";
  /** 0..1 fraction of the height where the floor / ground line sits. */
  floorY: number;
}

export interface PropManifestEntry {
  id: string;
  name: string;
  file: string;
  width: number;
  height: number;
}

/** Envelope used by the local REST API (Phase 2). */
export interface ApiResponse<T> {
  success: boolean;
  data: T | null;
  error: { code: string; message: string; details?: unknown } | null;
}

export interface ProjectSummary {
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  duration: number;
  sceneCount: number;
  thumbnail: string | null;
  createdAt: string;
  updatedAt: string;
}
