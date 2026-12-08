// Contract between a short (src/videos/<name>/) and the engine. A short is data plus a scene builder; the engine
// owns the look (sky, light, ink, lens, grade). Changing a field here means touching every short.
import type * as THREE from "three";

export type V3 = [number, number, number];
export type Light = "day" | "golden";
export type Cam = { pos: V3; look: V3; fov: number; roll: number };
export type Shot = { id: number; a: number; b: number; light: Light; sunAz?: number; sunEl?: number };
export type Dof = { cInf: number; focus?: V3 };
export type Layer = { id: number; alpha: number };

export interface ShowScene {
  root: THREE.Object3D;
  /** Pose everything for shot `id` at frame `f`. Must be a pure function of (id, f). */
  update(id: number, f: number, cam: THREE.PerspectiveCamera): void;
}

export interface Show {
  id: string;
  fps: number;
  total: number;
  shots: Shot[];
  /** First frame of the 4-frame white flash after the hook, if any. */
  flashAt?: number;
  /** Shots visible at frame f: one normally, two during a crossfade (the second is drawn on top with alpha). */
  layersAt(f: number): Layer[];
  camAt(id: number, f: number): Cam;
  dofAt(f: number): Dof;
  create(): ShowScene;
}
