"use client";

import { useQuery } from "@tanstack/react-query";
import { Clapperboard, Loader2, RefreshCw, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import type { AspectRatio } from "@toonstudio/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { StoryResult } from "@/lib/story/plan";
import { aiStatus, createStoryProject, generateStory, voiceSummary, type FlowStep } from "@/services/ai-service";
import { SCENE_COUNTS, SourceNote, statusLine, StoryPreview } from "./StoryPreview";

const ASPECTS: AspectRatio[] = ["9:16", "16:9", "1:1"];
const EXAMPLES = ["A shy girl who learns to read aloud in class", "A young man who never gives up on becoming a developer", "Two friends who learn to share in the park"];

function stepText(step: FlowStep | null): string {
  if (!step || step.step === "project") return "Creating the project…";
  if (step.step === "voices") return `Recording voices and lip-sync: ${Math.min(step.done + 1, step.total)} of ${step.total}`;
  return "Timing the scenes to the voices…";
}

/** Prompt -> story -> review -> project with voices -> studio. */
export function GenerateDialog({ open, onOpenChange, defaultAspect }: { open: boolean; onOpenChange: (open: boolean) => void; defaultAspect: AspectRatio }) {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [sceneCount, setSceneCount] = useState(4);
  const [chosenAspect, setAspect] = useState<AspectRatio | null>(null);
  const [voices, setVoices] = useState(true);
  const [useModel, setUseModel] = useState(true);
  const [result, setResult] = useState<StoryResult | null>(null);
  const [phase, setPhase] = useState<"idle" | "writing" | "building">("idle");
  const [step, setStep] = useState<FlowStep | null>(null);
  const abort = useRef<AbortController | null>(null);
  const aspect = chosenAspect ?? defaultAspect;

  const status = useQuery({ queryKey: ["ai-status"], queryFn: aiStatus, enabled: open, staleTime: 5000 });
  const model = statusLine(status.data, status.isLoading);
  const busy = phase !== "idle";

  async function write() {
    const idea = prompt.trim();
    if (!idea || busy) return;
    const controller = (abort.current = new AbortController());
    setPhase("writing");
    try {
      setResult(await generateStory({ prompt: idea, sceneCount, mode: useModel ? "auto" : "template" }, controller.signal));
    } catch (e) {
      if (!controller.signal.aborted) toast.error(e instanceof Error ? e.message : "The story could not be written.");
    } finally {
      setPhase("idle");
      void status.refetch();
    }
  }

  async function build() {
    if (!result || busy) return;
    const controller = (abort.current = new AbortController());
    setPhase("building");
    setStep(null);
    try {
      const { project, voices: outcome } = await createStoryProject({ story: result.story, aspectRatio: aspect, voices, onStep: setStep, signal: controller.signal });
      const summary = voiceSummary(outcome);
      if (summary) toast[summary.level](summary.text);
      router.push(`/studio/${project.id}`);
    } catch (e) {
      if (!controller.signal.aborted) toast.error(e instanceof Error ? e.message : "The video could not be created.");
      setPhase("idle");
    }
  }

  function close(next: boolean) {
    if (!next) {
      abort.current?.abort();
      setPhase("idle");
    }
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[88vh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Generate video with AI</DialogTitle>
          <DialogDescription>Describe a story. It becomes scenes with characters, speech, voices and lip-sync that you can edit afterwards.</DialogDescription>
        </DialogHeader>

        {phase === "building" ? (
          <div className="flex h-40 flex-col items-center justify-center gap-3" data-testid="ai-progress">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
            <p>{stepText(step)}</p>
            {step?.step === "voices" && step.total > 0 ? (
              <div className="h-1.5 w-64 overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-primary transition-all" style={{ width: `${(step.done / step.total) * 100}%` }} />
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ai-prompt">Story idea</Label>
              <Textarea id="ai-prompt" data-testid="ai-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={1000} rows={3} disabled={busy} placeholder="A boy who dreams of becoming a developer and never gives up" autoFocus />
              {!prompt ? (
                <div className="flex flex-wrap gap-1.5">
                  {EXAMPLES.map((example) => (
                    <button key={example} type="button" onClick={() => setPrompt(example)} className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                      {example}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <label className="flex items-center gap-2">
                <span className="text-muted-foreground">Scenes</span>
                <select data-testid="ai-scenes" className="h-7 rounded-md border border-input bg-background px-1.5" value={sceneCount} disabled={busy} onChange={(e) => setSceneCount(Number(e.target.value))}>
                  {SCENE_COUNTS.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex items-center gap-1.5">
                <span className="mr-0.5 text-muted-foreground">Format</span>
                {ASPECTS.map((a) => (
                  <Button key={a} type="button" size="sm" variant={aspect === a ? "default" : "outline"} aria-pressed={aspect === a} disabled={busy} onClick={() => setAspect(a)}>
                    {a}
                  </Button>
                ))}
              </div>
              <label className="flex items-center gap-2">
                <Switch size="sm" checked={voices} onCheckedChange={setVoices} disabled={busy} aria-label="Generate voices" />
                Voices and lip-sync
              </label>
              <label className="flex items-center gap-2">
                <Switch size="sm" checked={useModel} onCheckedChange={setUseModel} disabled={busy} aria-label="Use the AI model" data-testid="ai-use-model" />
                Use the AI model
              </label>
            </div>
            <p className="text-xs text-muted-foreground" data-testid="ai-status">
              {useModel ? model.text : "The built-in story templates will be used. The same idea always gives the same story."}
            </p>

            {result ? (
              <div className="flex flex-col gap-2 border-t pt-3">
                <SourceNote result={result} />
                <StoryPreview result={result} />
              </div>
            ) : null}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => close(false)}>
            Cancel
          </Button>
          {phase === "building" ? null : result ? (
            <>
              <Button type="button" variant="outline" disabled={busy || !prompt.trim()} onClick={() => void write()}>
                {phase === "writing" ? <Loader2 className="animate-spin" /> : <RefreshCw />} Write again
              </Button>
              <Button type="button" data-testid="ai-create" disabled={busy} onClick={() => void build()}>
                <Clapperboard /> Create video
              </Button>
            </>
          ) : (
            <Button type="button" data-testid="ai-generate" disabled={busy || !prompt.trim()} onClick={() => void write()}>
              {phase === "writing" ? <Loader2 className="animate-spin" /> : <Wand2 />} {phase === "writing" ? "Writing the story…" : "Write story"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
