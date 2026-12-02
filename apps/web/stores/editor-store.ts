import { produce } from "immer";
import { create } from "zustand";
import { projectDuration, sceneStartTimes } from "@toonstudio/animation-engine";
import { audioClipSchema, createScene, newId, type AudioClip, type Project, type Scene, type SceneObject } from "@toonstudio/scene-schema";
import { playback } from "./playback";

const HISTORY_LIMIT = 100;

export type LeftPanel = "scenes" | "characters" | "backgrounds" | "props" | "animations" | "expressions" | "text" | "audio" | "ai";

interface EditorState {
  project: Project | null;
  activeSceneId: string | null;
  selectedId: string | null;
  past: Project[];
  future: Project[];
  /** Incremented on every document change; drives autosave. */
  revision: number;
  savedRevision: number;
  leftPanel: LeftPanel;
  leftOpen: boolean;
  rightOpen: boolean;
  lowResPreview: boolean;

  load(project: Project): void;
  unload(): void;
  /** Push an undo point. Call once before a drag, then mutate with `history: false`. */
  checkpoint(): void;
  mutate(recipe: (draft: Project) => void, options?: { history?: boolean }): void;
  mutateScene(recipe: (scene: Scene, draft: Project) => void, options?: { history?: boolean }): void;
  mutateObject(id: string, recipe: (obj: SceneObject, scene: Scene) => void, options?: { history?: boolean }): void;
  undo(): void;
  redo(): void;
  markSaved(revision: number): void;
  select(id: string | null): void;
  setActiveScene(id: string, seek?: boolean): void;
  setLeftPanel(panel: LeftPanel): void;
  setUi(patch: Partial<Pick<EditorState, "leftOpen" | "rightOpen" | "lowResPreview">>): void;

  addObject(obj: SceneObject): void;
  /** Add an audio clip to the active scene on a free track; the scene grows to fit it. */
  addAudioClip(clip: Partial<AudioClip> & Pick<AudioClip, "kind" | "name" | "src" | "start" | "duration">): string;
  removeObject(id: string): void;
  duplicateObject(id: string): void;
  reorderObject(id: string, direction: "front" | "back" | "forward" | "backward"): void;
  /** Add a scene after the active one: a blank one, or a prepared one (a scene template). */
  addScene(prepared?: Scene): void;
  duplicateScene(id: string): void;
  removeScene(id: string): void;
  moveScene(id: string, delta: number): void;
}

function touch(draft: Project): void {
  draft.updatedAt = new Date().toISOString();
}

export const useEditor = create<EditorState>((set, get) => ({
  project: null,
  activeSceneId: null,
  selectedId: null,
  past: [],
  future: [],
  revision: 0,
  savedRevision: 0,
  leftPanel: "characters",
  leftOpen: true,
  rightOpen: true,
  lowResPreview: false,

  load(project) {
    set({ project, activeSceneId: project.scenes[0].id, selectedId: null, past: [], future: [], revision: 0, savedRevision: 0 });
    playback.pause();
    playback.setDuration(projectDuration(project));
    playback.seek(0);
  },

  unload() {
    playback.pause();
    set({ project: null, activeSceneId: null, selectedId: null, past: [], future: [] });
  },

  checkpoint() {
    const { project, past } = get();
    if (!project || past[past.length - 1] === project) return;
    set({ past: [...past.slice(-(HISTORY_LIMIT - 1)), project], future: [] });
  },

  mutate(recipe, options) {
    const { project } = get();
    if (!project) return;
    const next = produce(project, (draft) => {
      recipe(draft);
      touch(draft);
    });
    if (next === project) return;
    if (options?.history !== false) get().checkpoint();
    const state = get();
    // Keep selection / active scene valid after structural edits.
    const activeSceneId = next.scenes.some((s) => s.id === state.activeSceneId) ? state.activeSceneId : next.scenes[0].id;
    const scene = next.scenes.find((s) => s.id === activeSceneId);
    const selectedId = scene?.objects.some((o) => o.id === state.selectedId) ? state.selectedId : null;
    set({ project: next, revision: state.revision + 1, activeSceneId, selectedId });
    playback.setDuration(projectDuration(next));
    playback.refresh();
  },

  mutateScene(recipe, options) {
    const id = get().activeSceneId;
    get().mutate((draft) => {
      const scene = draft.scenes.find((s) => s.id === id);
      if (scene) recipe(scene, draft);
    }, options);
  },

  mutateObject(id, recipe, options) {
    get().mutateScene((scene) => {
      const obj = scene.objects.find((o) => o.id === id);
      if (obj) recipe(obj, scene);
    }, options);
  },

  undo() {
    const { future, project, revision } = get();
    // Drop no-op checkpoints (a control was focused but nothing changed).
    let past = get().past;
    while (past.length && past[past.length - 1] === project) past = past.slice(0, -1);
    if (!project || past.length === 0) {
      set({ past });
      return;
    }
    const previous = past[past.length - 1];
    set({ project: previous, past: past.slice(0, -1), future: [project, ...future], revision: revision + 1 });
    fixSelection();
  },

  redo() {
    const { past, future, project, revision } = get();
    if (!project || future.length === 0) return;
    set({ project: future[0], past: [...past, project], future: future.slice(1), revision: revision + 1 });
    fixSelection();
  },

  markSaved(revision) {
    set({ savedRevision: revision });
  },

  select(id) {
    if (get().selectedId !== id) set({ selectedId: id });
  },

  setActiveScene(id, seek = true) {
    const { project, activeSceneId } = get();
    if (!project) return;
    const index = project.scenes.findIndex((s) => s.id === id);
    if (index < 0) return;
    if (activeSceneId !== id) set({ activeSceneId: id, selectedId: null });
    if (seek) {
      playback.pause();
      playback.seek(sceneStartTimes(project)[index]);
    }
  },

  setLeftPanel(panel) {
    set({ leftPanel: panel, leftOpen: true });
  },

  setUi(patch) {
    set(patch);
  },

  addObject(obj) {
    get().mutateScene((scene) => {
      const top = scene.objects.reduce((m, o) => Math.max(m, o.z), 0);
      scene.objects.push({ ...obj, z: top + 1 });
    });
    set({ selectedId: obj.id });
  },

  addAudioClip(input) {
    const id = newId("aud");
    get().mutateScene((scene) => {
      const end = input.start + input.duration;
      // First track where nothing overlaps the new clip.
      let track = 0;
      while (scene.audio.some((a) => a.track === track && a.start < end && input.start < a.start + a.duration)) track++;
      scene.audio.push(audioClipSchema.parse({ ...input, id, track: Math.min(track, 16), sourceDuration: input.sourceDuration ?? input.duration }));
      if (end > scene.duration) scene.duration = Math.min(600, Math.ceil(end * 10) / 10 + 0.3);
    });
    return id;
  },

  removeObject(id) {
    get().mutateScene((scene) => {
      scene.objects = scene.objects.filter((o) => o.id !== id);
      for (const o of scene.objects) {
        if (o.type === "text" && o.targetId === id) o.targetId = null;
        if (o.type === "prop" && o.holderId === id) o.holderId = null;
      }
      for (const a of scene.audio) if (a.characterObjectId === id) a.characterObjectId = null;
    });
  },

  duplicateObject(id) {
    const copyId = newId("obj");
    get().mutateScene((scene) => {
      const src = scene.objects.find((o) => o.id === id);
      if (!src) return;
      const top = scene.objects.reduce((m, o) => Math.max(m, o.z), 0);
      const copy = JSON.parse(JSON.stringify(src)) as SceneObject;
      copy.id = copyId;
      copy.name = `${src.name} copy`;
      copy.x = Math.min(0.95, src.x + 0.06);
      copy.z = top + 1;
      if (copy.type === "character") {
        copy.animations.forEach((a) => (a.id = newId("anim")));
        copy.expressions.forEach((e) => (e.id = newId("expr")));
      }
      scene.objects.push(copy);
    });
    set({ selectedId: copyId });
  },

  reorderObject(id, direction) {
    get().mutateScene((scene) => {
      const sorted = [...scene.objects].sort((a, b) => a.z - b.z);
      const i = sorted.findIndex((o) => o.id === id);
      if (i < 0) return;
      const [item] = sorted.splice(i, 1);
      const target =
        direction === "front" ? sorted.length : direction === "back" ? 0 : direction === "forward" ? Math.min(sorted.length, i + 1) : Math.max(0, i - 1);
      sorted.splice(target, 0, item);
      sorted.forEach((o, index) => {
        const real = scene.objects.find((x) => x.id === o.id);
        if (real) real.z = index + 1;
      });
    });
  },

  addScene(prepared) {
    const id = prepared?.id ?? newId("scene");
    get().mutate((draft) => {
      const active = draft.scenes.findIndex((s) => s.id === get().activeSceneId);
      const previous = draft.scenes[active] ?? draft.scenes[draft.scenes.length - 1];
      const scene = prepared ?? createScene({
        id,
        name: `Scene ${draft.scenes.length + 1}`,
        backgroundId: previous?.backgroundId ?? null,
        backgroundColor: previous?.backgroundColor,
        transition: { type: "fade", duration: 0.5 },
      });
      draft.scenes.splice(active + 1, 0, scene);
    });
    get().setActiveScene(id);
  },

  duplicateScene(sceneId) {
    const id = newId("scene");
    get().mutate((draft) => {
      const index = draft.scenes.findIndex((s) => s.id === sceneId);
      if (index < 0) return;
      const copy = JSON.parse(JSON.stringify(draft.scenes[index])) as Scene;
      copy.id = id;
      copy.name = `${copy.name} copy`;
      // Fresh ids, keeping bubble / voice links inside the copy intact.
      const map = new Map<string, string>();
      for (const o of copy.objects) {
        const fresh = newId("obj");
        map.set(o.id, fresh);
        o.id = fresh;
      }
      for (const o of copy.objects) {
        if (o.type === "text" && o.targetId) o.targetId = map.get(o.targetId) ?? null;
        if (o.type === "prop" && o.holderId) o.holderId = map.get(o.holderId) ?? null;
        if (o.type === "character") {
          o.animations.forEach((a) => (a.id = newId("anim")));
          o.expressions.forEach((e) => (e.id = newId("expr")));
        }
      }
      for (const a of copy.audio) {
        a.id = newId("aud");
        if (a.characterObjectId) a.characterObjectId = map.get(a.characterObjectId) ?? null;
      }
      draft.scenes.splice(index + 1, 0, copy);
    });
    get().setActiveScene(id);
  },

  removeScene(sceneId) {
    const project = get().project;
    if (!project || project.scenes.length <= 1) return;
    const index = project.scenes.findIndex((s) => s.id === sceneId);
    get().mutate((draft) => {
      draft.scenes = draft.scenes.filter((s) => s.id !== sceneId);
    });
    const next = get().project;
    if (next) get().setActiveScene(next.scenes[Math.max(0, Math.min(index, next.scenes.length - 1))].id);
  },

  moveScene(sceneId, delta) {
    get().mutate((draft) => {
      const index = draft.scenes.findIndex((s) => s.id === sceneId);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= draft.scenes.length) return;
      const [scene] = draft.scenes.splice(index, 1);
      draft.scenes.splice(target, 0, scene);
    });
  },
}));

function fixSelection(): void {
  const state = useEditor.getState();
  const project = state.project;
  if (!project) return;
  const activeSceneId = project.scenes.some((s) => s.id === state.activeSceneId) ? state.activeSceneId : project.scenes[0].id;
  const scene = project.scenes.find((s) => s.id === activeSceneId);
  const selectedId = scene?.objects.some((o) => o.id === state.selectedId) ? state.selectedId : null;
  useEditor.setState({ activeSceneId, selectedId });
  playback.setDuration(projectDuration(project));
  playback.refresh();
}

export function useActiveScene(): Scene | null {
  return useEditor((s) => s.project?.scenes.find((sc) => sc.id === s.activeSceneId) ?? null);
}

export function useSelectedObject(): SceneObject | null {
  return useEditor((s) => {
    if (!s.selectedId) return null;
    const scene = s.project?.scenes.find((sc) => sc.id === s.activeSceneId);
    return scene?.objects.find((o) => o.id === s.selectedId) ?? null;
  });
}

/** Start time (global seconds) of the active scene. */
export function activeSceneStart(): number {
  const { project, activeSceneId } = useEditor.getState();
  if (!project) return 0;
  const index = project.scenes.findIndex((s) => s.id === activeSceneId);
  return index < 0 ? 0 : sceneStartTimes(project)[index];
}

/** Playhead position inside the active scene, clamped to it. */
export function activeSceneTime(): number {
  const { project, activeSceneId } = useEditor.getState();
  const scene = project?.scenes.find((s) => s.id === activeSceneId);
  if (!scene) return 0;
  return Math.min(Math.max(0, playback.getTime() - activeSceneStart()), scene.duration);
}
