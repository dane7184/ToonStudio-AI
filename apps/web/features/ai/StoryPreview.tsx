"use client";

import { Bot, FileText, TriangleAlert } from "lucide-react";
import { getBackground } from "@toonstudio/character-assets";
import { cn } from "@/lib/utils";
import type { AiStatus } from "@/services/ai-service";
import type { StoryResult } from "@/lib/story/plan";

export const SCENE_COUNTS = [2, 3, 4, 5, 6, 7, 8];

/** What will write the story, before asking. */
export function statusLine(status: AiStatus | undefined, loading: boolean): { ready: boolean; text: string } {
  if (loading || !status) return { ready: false, text: "Checking the local AI model…" };
  if (status.provider !== "ollama") return { ready: false, text: "The AI model is switched off; stories come from the built-in templates." };
  if (!status.reachable) return { ready: false, text: `Ollama is not running at ${status.baseUrl}. The built-in story templates will be used.` };
  if (!status.modelInstalled) return { ready: false, text: `${status.detail} Until then the built-in story templates are used.` };
  return { ready: true, text: `Written on this computer by ${status.model} (Ollama). Nothing is sent to the internet.` };
}

/** Who wrote the story, and why the templates stepped in when they did. */
export function SourceNote({ result, className }: { result: StoryResult; className?: string }) {
  const retries = result.attempts.filter((a) => !a.ok).length;
  if (result.source === "ollama")
    return (
      <p data-testid="ai-source" data-source="ollama" className={cn("flex items-start gap-1.5 text-xs text-muted-foreground", className)}>
        <Bot className="mt-px size-3.5 shrink-0" />
        <span>
          Written by {result.model} in {result.seconds.toFixed(1)} s{retries ? `, after ${retries} rejected answer${retries === 1 ? "" : "s"}` : ""}.
        </span>
      </p>
    );
  return (
    <p data-testid="ai-source" data-source="template" className={cn("flex items-start gap-1.5 text-xs", result.fallbackReason ? "text-amber-500" : "text-muted-foreground", className)}>
      {result.fallbackReason ? <TriangleAlert className="mt-px size-3.5 shrink-0" /> : <FileText className="mt-px size-3.5 shrink-0" />}
      <span>Built-in story template{result.fallbackReason ? `, because the AI model could not be used: ${result.fallbackReason}` : "."}</span>
    </p>
  );
}

export function StoryPreview({ result, compact }: { result: StoryResult; compact?: boolean }) {
  const { story } = result;
  const names = new Map(story.characters.map((c) => [c.id, c.name]));
  return (
    <div className="flex flex-col gap-2" data-testid="ai-story">
      <div>
        <div className={cn("font-semibold", !compact && "text-base")}>{story.title}</div>
        <div className="text-xs text-muted-foreground">With {story.characters.map((c) => c.name).join(", ")}</div>
      </div>
      <ol className="flex flex-col gap-1.5">
        {story.scenes.map((scene, i) => (
          <li key={i} className="rounded-lg border bg-background/40 p-2">
            <div className="flex items-baseline gap-2">
              <span className="font-medium">
                {i + 1}. {scene.title}
              </span>
              <span className="text-xs text-muted-foreground">{getBackground(scene.background)?.name ?? scene.background}</span>
            </div>
            {scene.narration ? <p className="mt-0.5 text-muted-foreground italic">{scene.narration}</p> : null}
            {scene.lines.map((line, j) => (
              <p key={j} className="mt-0.5">
                <span className="font-medium">{names.get(line.speaker) ?? line.speaker}:</span> {line.text}
              </p>
            ))}
          </li>
        ))}
      </ol>
    </div>
  );
}
