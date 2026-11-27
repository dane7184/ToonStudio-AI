"use client";

import {
  ArrowDown, ArrowUp, Bot, Clapperboard, Copy, Image as ImageIcon, ImagePlus, Lamp, Music, PersonStanding, Plus, Smile, Sparkles, Trash2, Type, Users,
} from "lucide-react";
import { useRef } from "react";
import { toast } from "sonner";
import { CLIPS, EXPRESSIONS, getClip } from "@toonstudio/animation-engine";
import { BACKGROUNDS, CHARACTERS, getBackground, getCharacter, PROPS } from "@toonstudio/character-assets";
import { newId, type AnimationId, type ExpressionId, type TextObject } from "@toonstudio/scene-schema";
import { Tip } from "@/components/tip";
import { Button } from "@/components/ui/button";
import { AiPanel } from "@/features/ai/AiPanel";
import { AudioPanel } from "@/features/audio/AudioPanel";
import { CharacterThumb, svgDataUrl } from "@/features/characters/CharacterThumb";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { makeCharacter, makeImageProp, makeProp, makeText, TEXT_PRESETS } from "@/lib/factories";
import { EXTRA_TEXT_PRESETS, SCENE_TEMPLATES, sceneCast } from "@/lib/presets";
import { cn } from "@/lib/utils";
import { projectService } from "@/services/project-service";
import { projectAssets } from "@/stores/assets";
import { activeSceneTime, useActiveScene, useEditor, useSelectedObject, type LeftPanel } from "@/stores/editor-store";
import { formatTime } from "@/stores/playback";
import { DRAG_MIME } from "./CanvasStage";

const TABS: { id: LeftPanel; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "scenes", label: "Scenes", icon: Clapperboard },
  { id: "characters", label: "Characters", icon: Users },
  { id: "backgrounds", label: "Backgrounds", icon: ImageIcon },
  { id: "props", label: "Props", icon: Lamp },
  { id: "animations", label: "Animations", icon: PersonStanding },
  { id: "expressions", label: "Expressions", icon: Smile },
  { id: "text", label: "Text", icon: Type },
  { id: "audio", label: "Audio", icon: Music },
  { id: "ai", label: "AI Assistant", icon: Bot },
];

export function LeftRail() {
  const panel = useEditor((s) => s.leftPanel);
  const open = useEditor((s) => s.leftOpen);
  return (
    <nav className="flex w-[60px] shrink-0 flex-col items-center gap-0.5 border-r bg-sidebar py-2" aria-label="Asset panels">
      {TABS.map(({ id, label, icon: Icon }) => {
        const active = open && panel === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            onClick={() => (active ? useEditor.getState().setUi({ leftOpen: false }) : useEditor.getState().setLeftPanel(id))}
            className={cn(
              "flex w-[52px] flex-col items-center gap-0.5 rounded-md py-1.5 text-[10px] leading-tight text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
              active && "bg-accent text-accent-foreground",
            )}
          >
            <Icon className="size-[18px]" />
            {label.split(" ")[0]}
          </button>
        );
      })}
    </nav>
  );
}

export function LeftPanelContent() {
  const panel = useEditor((s) => s.leftPanel);
  const title = TABS.find((t) => t.id === panel)?.label ?? "";
  return (
    <div className="flex h-full min-w-0 flex-col bg-sidebar">
      <div className="flex h-9 shrink-0 items-center border-b px-3 font-medium">{title}</div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {panel === "scenes" && <ScenesPanel />}
        {panel === "characters" && <CharactersPanel />}
        {panel === "backgrounds" && <BackgroundsPanel />}
        {panel === "props" && <PropsPanel />}
        {panel === "animations" && <AnimationsPanel />}
        {panel === "expressions" && <ExpressionsPanel />}
        {panel === "text" && <TextPanel />}
        {panel === "audio" && <AudioPanel />}
        {panel === "ai" && <AiPanel />}
      </div>
    </div>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="mb-3 text-xs text-muted-foreground">{children}</p>;
}

function ScenesPanel() {
  const scenes = useEditor((s) => s.project?.scenes ?? []);
  const activeId = useEditor((s) => s.activeSceneId);
  const e = useEditor.getState;
  return (
    <div className="flex flex-col gap-2">
      {scenes.map((scene, i) => {
        const bg = scene.backgroundId ? getBackground(scene.backgroundId) : undefined;
        const active = scene.id === activeId;
        return (
          <div
            key={scene.id}
            className={cn("group rounded-lg border bg-card p-1.5 transition-colors", active ? "border-primary" : "hover:border-primary/50")}
          >
            <button type="button" onClick={() => e().setActiveScene(scene.id)} className="flex w-full items-center gap-2 text-left" aria-current={active}>
              <span className="flex h-12 w-[72px] shrink-0 items-center justify-center overflow-hidden rounded" style={{ background: scene.backgroundColor }}>
                {bg ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={svgDataUrl(bg.svg)} alt="" className="h-full w-full object-cover" />
                ) : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {i + 1}. {scene.name}
                </span>
                <span className="text-xs text-muted-foreground">
                  {formatTime(scene.duration)} · {scene.objects.length} object{scene.objects.length === 1 ? "" : "s"}
                </span>
              </span>
            </button>
            <div className={cn("mt-1 flex justify-end gap-0.5", !active && "hidden group-hover:flex")}>
              <Tip label="Move up">
                <Button variant="ghost" size="icon-xs" disabled={i === 0} onClick={() => e().moveScene(scene.id, -1)} aria-label="Move scene up">
                  <ArrowUp />
                </Button>
              </Tip>
              <Tip label="Move down">
                <Button variant="ghost" size="icon-xs" disabled={i === scenes.length - 1} onClick={() => e().moveScene(scene.id, 1)} aria-label="Move scene down">
                  <ArrowDown />
                </Button>
              </Tip>
              <Tip label="Duplicate scene">
                <Button variant="ghost" size="icon-xs" onClick={() => e().duplicateScene(scene.id)} aria-label="Duplicate scene">
                  <Copy />
                </Button>
              </Tip>
              <Tip label="Delete scene">
                <Button variant="ghost" size="icon-xs" disabled={scenes.length <= 1} onClick={() => e().removeScene(scene.id)} aria-label="Delete scene">
                  <Trash2 />
                </Button>
              </Tip>
            </div>
          </div>
        );
      })}
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" data-testid="add-scene" />}>
          <Plus /> Add scene
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          {SCENE_TEMPLATES.map((template) => (
            <DropdownMenuItem key={template.id} onClick={() => addFromTemplate(template.id)} className="flex-col items-start gap-0">
              <span className="font-medium">{template.name}</span>
              <span className="text-xs text-muted-foreground">{template.description}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** Add a scene from a template after the active scene, reusing that scene's background and cast. */
function addFromTemplate(templateId: string) {
  const s = useEditor.getState();
  const template = SCENE_TEMPLATES.find((t) => t.id === templateId);
  if (!s.project || !template) return;
  const active = s.project.scenes.find((sc) => sc.id === s.activeSceneId) ?? s.project.scenes[s.project.scenes.length - 1];
  const scene = template.build({ portrait: s.project.aspectRatio === "9:16", cast: sceneCast(active), backgroundId: active?.backgroundId ?? null, backgroundColor: active?.backgroundColor ?? "#1e1b2e" });
  s.addScene(template.id === "blank" ? { ...scene, name: `Scene ${s.project.scenes.length + 1}` } : scene);
}

function dragPayload(kind: "character" | "prop", id: string) {
  return (ev: React.DragEvent) => {
    ev.dataTransfer.setData(DRAG_MIME, JSON.stringify({ kind, id }));
    ev.dataTransfer.effectAllowed = "copy";
  };
}

function CharactersPanel() {
  return (
    <>
      <Hint>Click to add to the scene, or drag onto the stage.</Hint>
      <div className="grid grid-cols-2 gap-2">
        {CHARACTERS.map((rig) => (
          <button
            key={rig.id}
            type="button"
            draggable
            onDragStart={dragPayload("character", rig.id)}
            onClick={() => useEditor.getState().addObject(makeCharacter(rig.id))}
            className="flex flex-col items-center gap-1 rounded-lg border bg-card p-2 transition-colors hover:border-primary"
          >
            <CharacterThumb rig={rig} height={110} />
            <span className="text-xs">{rig.name}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function useImageImport(onRef: (ref: string, name: string) => void) {
  const input = useRef<HTMLInputElement>(null);
  const element = (
    <input
      ref={input}
      type="file"
      accept="image/svg+xml,image/png,image/jpeg"
      className="hidden"
      onChange={async (ev) => {
        const file = ev.target.files?.[0];
        ev.target.value = "";
        const projectId = useEditor.getState().project?.id;
        if (!file || !projectId) return;
        try {
          const ref = await projectService.saveAsset(projectId, file);
          const assets = await projectService.loadAssets(projectId);
          projectAssets.set(ref, assets[ref]);
          onRef(ref, file.name.replace(/\.[^.]+$/, "").slice(0, 60) || "Image");
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Could not import the image");
        }
      }}
    />
  );
  return { element, open: () => input.current?.click() };
}

function BackgroundsPanel() {
  const scene = useActiveScene();
  const importer = useImageImport((ref) =>
    useEditor.getState().mutateScene((s) => {
      s.backgroundId = null;
      s.backgroundSrc = ref;
    }),
  );
  const set = (id: string | null) =>
    useEditor.getState().mutateScene((s) => {
      s.backgroundId = id;
      s.backgroundSrc = null;
    });
  return (
    <>
      <Hint>Sets the background of the current scene.</Hint>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => set(null)}
          className={cn("flex h-[66px] items-center justify-center rounded-lg border text-xs text-muted-foreground hover:border-primary", !scene?.backgroundId && !scene?.backgroundSrc && "border-primary")}
        >
          Plain colour
        </button>
        <button type="button" onClick={importer.open} className="flex h-[66px] flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-xs text-muted-foreground hover:border-primary">
          <ImagePlus className="size-4" /> Import image
        </button>
        {BACKGROUNDS.map((bg) => (
          <button
            key={bg.id}
            type="button"
            onClick={() => set(bg.id)}
            className={cn("overflow-hidden rounded-lg border bg-card text-left transition-colors hover:border-primary", scene?.backgroundId === bg.id && "border-primary ring-1 ring-primary")}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={svgDataUrl(bg.svg)} alt="" loading="lazy" className="aspect-video w-full object-cover" />
            <span className="block px-1.5 py-1 text-xs">{bg.name}</span>
          </button>
        ))}
      </div>
      {importer.element}
    </>
  );
}

function PropsPanel() {
  const importer = useImageImport((ref, name) => useEditor.getState().addObject(makeImageProp(ref, name)));
  return (
    <>
      <Hint>Click to add, or drag onto the stage. SVG, PNG and JPEG images can be imported.</Hint>
      <div className="grid grid-cols-3 gap-2">
        {PROPS.map((prop) => (
          <button
            key={prop.id}
            type="button"
            draggable
            onDragStart={dragPayload("prop", prop.id)}
            onClick={() => useEditor.getState().addObject(makeProp(prop.id))}
            className="flex flex-col items-center gap-1 rounded-lg border bg-card p-1.5 transition-colors hover:border-primary"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={svgDataUrl(prop.svg)} alt="" loading="lazy" className="h-14 w-full object-contain" />
            <span className="w-full truncate text-center text-[11px]">{prop.name}</span>
          </button>
        ))}
        <button type="button" onClick={importer.open} className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-[11px] text-muted-foreground hover:border-primary">
          <ImagePlus className="size-4" /> Import
        </button>
      </div>
      {importer.element}
    </>
  );
}

const CATEGORY_LABEL = { basic: "Basic", movement: "Movement", gesture: "Gestures", emotion: "Emotions" } as const;

function AnimationsPanel() {
  const selected = useSelectedObject();
  const scene = useActiveScene();
  const character = selected?.type === "character" ? selected : null;
  const rig = character ? getCharacter(character.characterId) : (CHARACTERS[0] ?? null);

  function addSegment(clip: AnimationId) {
    if (!character || !scene) return;
    const t = activeSceneTime();
    const def = getClip(clip);
    const start = t >= scene.duration - 0.2 ? 0 : Math.round(t * 100) / 100;
    const wanted = Math.max(1.2, Math.min(3, def.duration * Math.ceil(2 / def.duration)));
    useEditor.getState().mutateObject(character.id, (o) => {
      if (o.type !== "character") return;
      o.animations.push({ id: newId("anim"), clip, start, duration: Math.max(0.3, Math.min(wanted, scene.duration - start)), speed: 1, loop: true });
    });
  }

  return (
    <>
      <Hint>
        {character
          ? `Click a clip to place it on ${character.name}'s animation track at the playhead. Use the star to make it the default pose.`
          : "Select a character on the stage, then click a clip to place it at the playhead."}
      </Hint>
      {(Object.keys(CATEGORY_LABEL) as (keyof typeof CATEGORY_LABEL)[]).map((cat) => (
        <div key={cat} className="mb-3">
          <div className="mb-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{CATEGORY_LABEL[cat]}</div>
          <div className="grid grid-cols-3 gap-1.5">
            {Object.values(CLIPS)
              .filter((c) => c.category === cat)
              .map((c) => (
                <div key={c.id} className={cn("relative rounded-lg border bg-card", character?.animation === c.id && "border-primary")}>
                  <button
                    type="button"
                    disabled={!character}
                    onClick={() => addSegment(c.id as AnimationId)}
                    className="flex w-full flex-col items-center rounded-lg p-1 transition-colors hover:bg-muted disabled:opacity-60"
                  >
                    {rig ? <CharacterThumb rig={rig} height={78} input={{ baseClip: c.id, time: c.duration * 0.3 }} palette={character?.customization} /> : null}
                    <span className="text-[11px]">{c.name}</span>
                  </button>
                  {character ? (
                    <button
                      type="button"
                      title="Use as default pose"
                      aria-label={`Use ${c.name} as default pose`}
                      onClick={() => useEditor.getState().mutateObject(character.id, (o) => { if (o.type === "character") o.animation = c.id as AnimationId; })}
                      className={cn("absolute top-0.5 right-0.5 rounded p-0.5 text-muted-foreground hover:text-primary", character.animation === c.id && "text-primary")}
                    >
                      <Sparkles className="size-3" />
                    </button>
                  ) : null}
                </div>
              ))}
          </div>
        </div>
      ))}
    </>
  );
}

function ExpressionsPanel() {
  const selected = useSelectedObject();
  const scene = useActiveScene();
  const character = selected?.type === "character" ? selected : null;
  const rig = character ? getCharacter(character.characterId) : (CHARACTERS[0] ?? null);
  return (
    <>
      <Hint>
        {character ? `Click to change ${character.name}'s expression from the playhead onwards (2 s). Shift-click sets the default expression.` : "Select a character on the stage first."}
      </Hint>
      <div className="grid grid-cols-3 gap-1.5">
        {Object.values(EXPRESSIONS).map((ex) => (
          <button
            key={ex.id}
            type="button"
            disabled={!character}
            onClick={(ev) => {
              if (!character || !scene) return;
              const t = Math.round(activeSceneTime() * 100) / 100;
              useEditor.getState().mutateObject(character.id, (o) => {
                if (o.type !== "character") return;
                if (ev.shiftKey || t <= 0.01) o.expression = ex.id as ExpressionId;
                else o.expressions.push({ id: newId("expr"), expression: ex.id as ExpressionId, start: Math.min(t, scene.duration - 0.2), duration: Math.max(0.2, Math.min(2, scene.duration - t)) });
              });
            }}
            className={cn("flex flex-col items-center overflow-hidden rounded-lg border bg-card p-1 transition-colors hover:border-primary disabled:opacity-60", character?.expression === ex.id && "border-primary")}
          >
            <span className="flex h-[58px] w-full items-start justify-center overflow-hidden">
              {rig ? <CharacterThumb rig={rig} height={170} input={{ baseExpression: ex.id }} palette={character?.customization} className="max-w-none" /> : null}
            </span>
            <span className="text-[11px]">{ex.name}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function TextPanel() {
  const selected = useSelectedObject();
  const scene = useActiveScene();
  function add(style: TextObject["style"], preset: Partial<TextObject> = {}) {
    const patch: Partial<TextObject> = { ...preset };
    const t = activeSceneTime();
    if (scene && t > 0.05 && t < scene.duration - 0.3) patch.start = Math.round(t * 100) / 100;
    if ((style === "speech" || style === "thought") && selected?.type === "character") {
      patch.targetId = selected.id;
      patch.x = Math.min(0.8, Math.max(0.2, selected.x));
      patch.y = Math.max(0.12, selected.y - 0.5 * selected.scale);
    }
    useEditor.getState().addObject(makeText(style, patch));
  }
  return (
    <>
      <Hint>Bubbles added while a character is selected point at that character and make it talk.</Hint>
      <div className="flex flex-col gap-2">
        {(Object.keys(TEXT_PRESETS) as TextObject["style"][]).map((style) => (
          <button key={style} type="button" onClick={() => add(style)} className="flex items-center gap-3 rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary">
            <TextPreview style={style} />
            <span className="font-medium">{TEXT_PRESETS[style].label}</span>
          </button>
        ))}
      </div>
      <div className="mt-4 mb-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Presets</div>
      <div className="grid grid-cols-2 gap-1.5">
        {EXTRA_TEXT_PRESETS.map((preset) => (
          <button key={preset.id} type="button" onClick={() => add(preset.style, preset.patch)} className="rounded-lg border bg-card px-2 py-2 text-left text-xs transition-colors hover:border-primary" data-testid={`text-preset-${preset.id}`}>
            {preset.label}
          </button>
        ))}
      </div>
    </>
  );
}

function TextPreview({ style }: { style: TextObject["style"] }) {
  const base = "flex h-9 w-16 shrink-0 items-center justify-center text-[11px]";
  if (style === "title") return <span className={cn(base, "text-base font-extrabold")}>Aa</span>;
  if (style === "subtitle") return <span className={cn(base, "rounded bg-black/60 text-white")}>sub</span>;
  if (style === "speech") return <span className={cn(base, "rounded-xl rounded-bl-none border-2 border-[#2b2440] bg-white text-[#2b2440]")}>Hi!</span>;
  if (style === "thought") return <span className={cn(base, "rounded-full border-2 border-[#2b2440] bg-white text-[#2b2440]")}>...</span>;
  return <span className={cn(base, "font-medium")}>Text</span>;
}
