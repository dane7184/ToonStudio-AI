"use client";

import { useEditor, useSelectedObject } from "@/stores/editor-store";
import { ClipInspector } from "./properties/ClipInspector";
import { ObjectProperties } from "./properties/ObjectProperties";
import { SceneProperties } from "./properties/SceneProperties";

/** The right sidebar. Its sections live in ./properties. */
export function PropertiesPanel() {
  const obj = useSelectedObject();
  const checkpoint = useEditor((s) => s.checkpoint);
  // One undo step per interaction: snapshot when a control is grabbed or focused.
  return (
    <div className="flex h-full flex-col bg-sidebar" onPointerDownCapture={checkpoint} onFocusCapture={checkpoint}>
      <div className="flex h-9 shrink-0 items-center border-b px-3 font-medium">{obj ? "Properties" : "Scene"}</div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ClipInspector />
        {obj ? <ObjectProperties key={obj.id} obj={obj} /> : <SceneProperties />}
      </div>
    </div>
  );
}
