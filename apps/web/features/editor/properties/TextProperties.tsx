"use client";

import { memo } from "react";
import { useShallow } from "zustand/react/shallow";
import { TEXT_ANIMATIONS, TEXT_STYLES, type TextObject } from "@toonstudio/scene-schema";
import { cn } from "@/lib/utils";
import { useEditor } from "@/stores/editor-store";
import { inputClass, live, Num, Range, Row, sameFields, Section, Select, Swatches } from "./controls";

/** Content and style of the selected text or speech bubble. */
export const TextProperties = memo(function TextProperties({ obj }: { obj: TextObject }) {
  const edit = (recipe: (o: TextObject) => void) => useEditor.getState().mutateObject(obj.id, (o) => { if (o.type === "text") recipe(o); }, live);
  // A flat [id, name, id, name, ...] list compared by value, so moving things around the scene does not re-render this section.
  const pairs = useEditor(useShallow((s) => (s.project?.scenes.find((sc) => sc.id === s.activeSceneId)?.objects ?? []).filter((o) => o.type === "character").flatMap((o) => [o.id, o.name])));
  const characters = pairs.flatMap((id, i) => (i % 2 === 0 ? [{ id, name: pairs[i + 1] }] : []));
  const bubble = obj.style === "speech" || obj.style === "thought";
  return (
    <Section title="Text">
      <textarea className={cn(inputClass, "h-20 resize-y py-1.5")} value={obj.text} maxLength={2000} aria-label="Text" onChange={(ev) => edit((o) => void (o.text = ev.target.value))} />
      <Row label="Style">
        <Select value={obj.style} options={TEXT_STYLES.map((x) => ({ value: x, label: { plain: "Plain", title: "Title", subtitle: "Subtitle", speech: "Speech bubble", thought: "Thought bubble" }[x] }))} onChange={(v) => edit((o) => void (o.style = v))} />
      </Row>
      <Row label="Size">
        <Range value={obj.fontSize} min={16} max={200} step={1} onChange={(v) => edit((o) => void (o.fontSize = v))} />
        <span className="w-14 shrink-0">
          <Num value={obj.fontSize} min={8} max={400} onChange={(v) => edit((o) => void (o.fontSize = v))} />
        </span>
      </Row>
      <Row label="Width">
        <Range value={obj.maxWidth} min={0.15} max={1} step={0.01} onChange={(v) => edit((o) => void (o.maxWidth = v))} />
        <span className="w-10 shrink-0 text-right text-xs tabular-nums">{Math.round(obj.maxWidth * 100)}%</span>
      </Row>
      {!bubble ? (
        <Row label="Colour">
          <Swatches label="Text" colors={["#ffffff", "#2b2440", "#ffd166", "#7c5cff", "#e5484d", "#22b8a6"]} value={obj.color} onChange={(c) => edit((o) => void (o.color = c))} />
        </Row>
      ) : null}
      {!bubble ? (
        <Row label="Background">
          <label className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
            <input type="checkbox" checked={obj.background !== null} aria-label="Text background" onChange={(ev) => edit((o) => void (o.background = ev.target.checked ? (o.style === "subtitle" ? "#000000" : "#7c5cff") : null))} /> On
          </label>
          {obj.background !== null ? <Swatches label="Background" colors={["#000000", "#ffffff", "#7c5cff", "#ffd166", "#e5484d"]} value={obj.background} onChange={(c) => edit((o) => void (o.background = c))} /> : null}
        </Row>
      ) : null}
      <Row label="Align">
        <Select value={obj.align} options={["left", "center", "right"] as const} onChange={(v) => edit((o) => void (o.align = v))} />
      </Row>
      <Row label="Entrance">
        <Select value={obj.animation} options={TEXT_ANIMATIONS} onChange={(v) => edit((o) => void (o.animation = v))} />
      </Row>
      {bubble ? (
        <Row label="Speaker">
          <Select value={obj.targetId ?? ""} options={[{ value: "", label: "Nobody (no tail)" }, ...characters.map((c) => ({ value: c.id, label: c.name }))]} onChange={(v) => edit((o) => void (o.targetId = v || null))} />
        </Row>
      ) : null}
    </Section>
  );
}, sameFields<TextObject>(["id", "text", "style", "fontSize", "maxWidth", "color", "background", "align", "animation", "targetId"]));
