"use client";

import { useQuery } from "@tanstack/react-query";
import { memo } from "react";
import { toast } from "sonner";
import { CLIPS, CLOTHING_COLORS, EXPRESSIONS, HAIR_COLORS, mergePalette, SKIN_TONES } from "@toonstudio/animation-engine";
import { getCharacter } from "@toonstudio/character-assets";
import type { AnimationId, CharacterObject, ExpressionId } from "@toonstudio/scene-schema";
import { Button } from "@/components/ui/button";
import { currentOutfit, OUTFIT_PRESETS } from "@/lib/presets";
import { listVoices } from "@/services/audio-service";
import { useEditor } from "@/stores/editor-store";
import { inputClass, live, Range, Row, sameFields, Section, Select, Swatches } from "./controls";

/** Performance defaults, appearance and voice of the selected character. */
export const CharacterProperties = memo(function CharacterProperties({ obj }: { obj: CharacterObject }) {
  const rig = getCharacter(obj.characterId);
  const edit = (recipe: (o: CharacterObject) => void) => useEditor.getState().mutateObject(obj.id, (o) => { if (o.type === "character") recipe(o); }, live);
  const voices = useQuery({ queryKey: ["voices"], queryFn: listVoices, staleTime: 60_000, retry: false });
  if (!rig) return null;
  const palette = mergePalette(rig.palette, obj.customization);
  return (
    <>
      <Section title="Performance">
        <Row label="Expression">
          <Select value={obj.expression} options={Object.values(EXPRESSIONS).map((x) => ({ value: x.id as ExpressionId, label: x.name }))} onChange={(v) => edit((o) => void (o.expression = v))} />
        </Row>
        <Row label="Animation">
          <Select value={obj.animation} options={Object.values(CLIPS).map((x) => ({ value: x.id as AnimationId, label: x.name }))} onChange={(v) => edit((o) => void (o.animation = v))} />
        </Row>
        <p className="text-[11px] text-muted-foreground">Defaults used whenever no clip on the timeline is active. Add timed clips from the Animations and Expressions panels.</p>
      </Section>
      <Section
        title="Appearance"
        action={
          Object.keys(obj.customization).length ? (
            <Button variant="ghost" size="xs" onClick={() => edit((o) => void (o.customization = {}))}>
              Reset
            </Button>
          ) : null
        }
      >
        <Row label="Outfit">
          <select className={inputClass} value={currentOutfit(obj.customization) ?? ""} aria-label="Outfit preset" data-testid="outfit-preset" onChange={(ev) => { const preset = OUTFIT_PRESETS.find((p) => p.id === ev.target.value); if (preset) edit((o) => void Object.assign(o.customization, preset.colors)); }}>
            <option value="">{Object.keys(obj.customization).some((k) => k !== "hairStyle" && k !== "skin" && k !== "hair") ? "Custom colours" : "Original"}</option>
            {OUTFIT_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>
        </Row>
        <Row label={rig.hairLabel ?? "Hairstyle"}>
          <Select value={obj.customization.hairStyle ?? rig.slots.hair} options={rig.hairStyles.map((h) => ({ value: h.id, label: h.name }))} onChange={(v) => edit((o) => void (o.customization.hairStyle = v))} />
        </Row>
        <Row label="Skin">
          <Swatches label="Skin" colors={SKIN_TONES} value={palette.skin} onChange={(c) => edit((o) => void (o.customization.skin = c))} />
        </Row>
        <Row label="Hair">
          <Swatches label="Hair" colors={HAIR_COLORS} value={palette.hair} onChange={(c) => edit((o) => void (o.customization.hair = c))} />
        </Row>
        <Row label="Top">
          <Swatches label="Top" colors={CLOTHING_COLORS} value={palette.top} onChange={(c) => edit((o) => void (o.customization.top = c))} />
        </Row>
        <Row label="Bottom">
          <Swatches label="Bottom" colors={CLOTHING_COLORS} value={palette.bottom} onChange={(c) => edit((o) => void (o.customization.bottom = c))} />
        </Row>
        <Row label="Shoes">
          <Swatches label="Shoes" colors={CLOTHING_COLORS.slice(6)} value={palette.shoes} onChange={(c) => edit((o) => void (o.customization.shoes = c))} />
        </Row>
        <Row label="Accent">
          <Swatches label="Accent" colors={CLOTHING_COLORS.slice(0, 8)} value={palette.accent} onChange={(c) => edit((o) => void (o.customization.accent = c))} />
        </Row>
        <Button
          variant="outline"
          size="sm"
          data-testid="look-everywhere"
          onClick={() => {
            // Every scene has its own copy of a character; this keeps one person looking the same throughout the video.
            let changed = 0;
            useEditor.getState().mutate((draft) => {
              for (const scene of draft.scenes)
                for (const o of scene.objects)
                  if (o.type === "character" && o.characterId === obj.characterId && o.id !== obj.id) {
                    o.customization = { ...obj.customization };
                    changed++;
                  }
            }, live);
            if (changed) toast.success(`Look applied to ${changed} other ${rig.name}${changed === 1 ? "" : "s"} in the project.`);
            else toast.info(`There is no other ${rig.name} in the project.`);
          }}
        >
          Use this look for every {rig.name}
        </Button>
      </Section>
      <Section title="Voice">
        <Row label="Voice">
          <select className={inputClass} value={obj.voiceId ?? ""} onChange={(ev) => edit((o) => void (o.voiceId = ev.target.value || null))} aria-label="Voice">
            <option value="">Automatic ({rig.voice ?? "any"})</option>
            {obj.voiceId && !voices.data?.voices.some((v) => v.id === obj.voiceId) ? <option value={obj.voiceId}>{obj.voiceId} (not installed)</option> : null}
            {(voices.data?.voices ?? []).map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Speed">
          <Range value={obj.voiceSpeed} min={0.5} max={2} step={0.05} onChange={(v) => edit((o) => void (o.voiceSpeed = v))} />
          <span className="w-10 shrink-0 text-right text-xs tabular-nums">{obj.voiceSpeed.toFixed(2)}x</span>
        </Row>
        <p className="text-[11px] text-muted-foreground">Used when you generate speech for this character in the Audio panel.</p>
      </Section>
    </>
  );
}, sameFields<CharacterObject>(["id", "characterId", "customization", "expression", "animation", "voiceId", "voiceSpeed"]));
