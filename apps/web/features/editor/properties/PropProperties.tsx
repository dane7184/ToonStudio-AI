"use client";

import { memo } from "react";
import { useShallow } from "zustand/react/shallow";
import type { HolderHand, PropObject } from "@toonstudio/scene-schema";
import { useEditor } from "@/stores/editor-store";
import { live, Row, sameFields, Section, Select } from "./controls";

/** Which character, if any, holds the selected prop. */
export const PropProperties = memo(function PropProperties({ obj }: { obj: PropObject }) {
  // A flat [id, name, z, ...] list compared by value, so moving things around the scene does not re-render this section.
  const flat = useEditor(useShallow((s) => (s.project?.scenes.find((sc) => sc.id === s.activeSceneId)?.objects ?? []).filter((o) => o.type === "character").flatMap((o) => [o.id, o.name, o.z])));
  const characters: { id: string; name: string; z: number }[] = [];
  for (let i = 0; i < flat.length; i += 3) characters.push({ id: flat[i] as string, name: flat[i + 1] as string, z: flat[i + 2] as number });
  const hold = (holderId: string | null) => {
    const e = useEditor.getState();
    e.mutateObject(obj.id, (o) => { if (o.type === "prop") o.holderId = holderId; }, live);
    // Something in a hand is drawn in front of the body.
    const holder = characters.find((c) => c.id === holderId);
    if (holder && obj.z <= holder.z) e.reorderObject(obj.id, "front");
  };
  return (
    <Section title="Held by">
      <Row label="Character">
        <Select value={obj.holderId ?? ""} options={[{ value: "", label: "Nobody (stands on the stage)" }, ...characters.map((c) => ({ value: c.id, label: c.name }))]} onChange={(v) => hold(v || null)} />
      </Row>
      {obj.holderId ? (
        <Row label="Hand">
          <Select value={obj.holderHand} options={[{ value: "right" as HolderHand, label: "Right of screen" }, { value: "left" as HolderHand, label: "Left of screen" }]} onChange={(v) => useEditor.getState().mutateObject(obj.id, (o) => { if (o.type === "prop") o.holderHand = v; }, live)} />
        </Row>
      ) : null}
      <p className="text-[11px] text-muted-foreground">
        {obj.holderId
          ? "The prop follows this hand through every animation. Scale and rotation still apply; position is taken from the hand. Eating and Drinking use the hand on the right of the screen (the left one if the character is flipped)."
          : characters.length
            ? "Put the prop in a character's hand so it moves with them, e.g. a cup while Drinking."
            : "Add a character to the scene to put this prop in their hand."}
      </p>
    </Section>
  );
}, sameFields<PropObject>(["id", "holderId", "holderHand", "z"]));
