"use client";

import { useQuery } from "@tanstack/react-query";
import { Loader2, Plus, ServerOff, Wand2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { newId } from "@toonstudio/scene-schema";
import { Button } from "@/components/ui/button";
import type { StoryResult } from "@/lib/story/plan";
import { aiStatus, createStoryScenes, generateStory, voiceSummary, type VoiceProgress } from "@/services/ai-service";
import { backendAvailable } from "@/services/api";
import { projectService } from "@/services/project-service";
import { projectAssets } from "@/stores/assets";
import { useEditor } from "@/stores/editor-store";
import { SCENE_COUNTS, SourceNote, statusLine, StoryPreview } from "./StoryPreview";

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** Studio side panel: write a story and add it to the open project as new scenes. */
export function AiPanel() {
  const online = useQuery({ queryKey: ["backend"], queryFn: () => backendAvailable(true), staleTime: 10_000 });
  if (online.isLoading) return <p className="text-muted-foreground">Checking the local server…</p>;
  if (!online.data)
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-4 text-center">
        <ServerOff className="size-6 text-muted-foreground" />
        <p className="font-medium">The local server is not running</p>
        <p className="text-muted-foreground">Story generation runs there. Start ToonStudio with scripts/start, then try again.</p>
        <Button variant="outline" size="sm" onClick={() => online.refetch()}>
          Check again
        </Button>
      </div>
    );
  return <StoryTools />;
}

function StoryTools() {
  const [prompt, setPrompt] = useState("");
  const [sceneCount, setSceneCount] = useState(3);
  const [voices, setVoices] = useState(true);
  const [result, setResult] = useState<StoryResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const running = useRef(false);
  const status = useQuery({ queryKey: ["ai-status"], queryFn: aiStatus, staleTime: 5000 });

  async function run(label: string, task: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(label);
    try {
      await task();
    } catch (e) {
      toast.error(message(e));
    } finally {
      running.current = false;
      setBusy(null);
    }
  }

  const write = () =>
    run("Writing the story…", async () => {
      setResult(await generateStory({ prompt: prompt.trim(), sceneCount }));
      void status.refetch();
    });

  const add = () =>
    run("Adding scenes…", async () => {
      const project = useEditor.getState().project;
      if (!project || !result) return;
      // Speech files are stored in the project's folder, so the project must be on disk first.
      if (voices) await projectService.save(project);
      const onProgress = (p: VoiceProgress) => setBusy(p.done < p.total ? `Recording voice ${p.done + 1} of ${p.total}…` : "Adding scenes…");
      const { scenes, voices: outcome } = await createStoryScenes({ projectId: project.id, story: result.story, aspectRatio: project.aspectRatio, voices, idPrefix: newId("story"), onProgress });
      const e = useEditor.getState();
      if (e.project?.id !== project.id) return; // the project was closed while the voices were recorded
      for (const [ref, url] of Object.entries(outcome?.urls ?? {})) projectAssets.set(ref, url);
      e.mutate((draft) => void draft.scenes.push(...scenes)); // one undo step
      e.setActiveScene(scenes[0].id);
      const summary = voiceSummary(outcome);
      if (summary) toast[summary.level](summary.text);
      else toast.success(`Added ${scenes.length} scenes.`);
      setResult(null);
      setPrompt("");
    });

  return (
    <div className="flex flex-col gap-2.5">
      <p className="text-xs text-muted-foreground">Describe what happens next. The story is added after the last scene as new scenes you can edit.</p>
      <textarea
        data-testid="ai-panel-prompt"
        className="min-h-20 w-full rounded-md border border-input bg-background/60 p-2 text-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        maxLength={1000}
        disabled={!!busy}
        placeholder="Years later, she teaches her own class"
        aria-label="Story idea"
      />
      <div className="flex items-center gap-3 text-xs">
        <label className="flex items-center gap-1.5">
          Scenes
          <select className="h-6 rounded-md border border-input bg-background px-1" value={sceneCount} disabled={!!busy} onChange={(e) => setSceneCount(Number(e.target.value))}>
            {SCENE_COUNTS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={voices} disabled={!!busy} onChange={(e) => setVoices(e.target.checked)} /> Voices
        </label>
      </div>
      <Button size="sm" variant={result ? "outline" : "default"} data-testid="ai-panel-write" disabled={!!busy || !prompt.trim()} onClick={() => void write()}>
        {busy && !result ? <Loader2 className="animate-spin" /> : <Wand2 />} {result ? "Write again" : "Write story"}
      </Button>
      <p className="text-[11px] text-muted-foreground">{busy ?? statusLine(status.data, status.isLoading).text}</p>

      {result ? (
        <div className="flex flex-col gap-2 border-t pt-2.5 text-xs">
          <SourceNote result={result} />
          <StoryPreview result={result} compact />
          <Button size="sm" data-testid="ai-panel-add" disabled={!!busy} onClick={() => void add()}>
            {busy ? <Loader2 className="animate-spin" /> : <Plus />} Add {result.story.scenes.length} scenes
          </Button>
        </div>
      ) : null}
    </div>
  );
}
