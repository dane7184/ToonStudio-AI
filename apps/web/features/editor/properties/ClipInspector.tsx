"use client";

import { CLIPS, EXPRESSIONS } from "@toonstudio/animation-engine";
import type { AnimationId, CharacterObject, ExpressionId, Scene } from "@toonstudio/scene-schema";
import { Button } from "@/components/ui/button";
import { useActiveScene, useEditor } from "@/stores/editor-store";
import { useTimelineSelection, type SegmentRef } from "@/stores/timeline-selection";
import { live, Num, Range, Row, Section, Select } from "./controls";

/** Properties of the clip selected on the timeline (an animation, expression or audio clip). */
export function ClipInspector() {
  const ref = useTimelineSelection((s) => s.segment);
  const scene = useActiveScene();
  if (!ref || !scene) return null;
  const owner = scene.objects.find((o) => o.id === ref.objectId);
  const anim = ref.kind === "anim" && owner?.type === "character" ? owner.animations.find((a) => a.id === ref.id) : undefined;
  const expression = ref.kind === "expr" && owner?.type === "character" ? owner.expressions.find((x) => x.id === ref.id) : undefined;
  const audio = ref.kind === "audio" ? scene.audio.find((a) => a.id === ref.id) : undefined;
  const clip = anim ?? expression ?? audio;
  if (!clip) return null;
  return <ClipFields key={ref.id} segRef={ref} sceneDuration={scene.duration} title={anim ? `Animation clip · ${owner?.name}` : expression ? `Expression clip · ${owner?.name}` : "Audio clip"} anim={anim} expression={expression} audio={audio} />;
}

function ClipFields({ segRef, sceneDuration, title, anim, expression, audio }: { segRef: SegmentRef; sceneDuration: number; title: string; anim?: CharacterObject["animations"][number]; expression?: CharacterObject["expressions"][number]; audio?: Scene["audio"][number] }) {
  const clip = (anim ?? expression ?? audio)!;
  const e = useEditor.getState;
  const editAnim = (recipe: (a: CharacterObject["animations"][number]) => void) => e().mutateObject(segRef.objectId ?? "", (o) => { const a = o.type === "character" ? o.animations.find((x) => x.id === segRef.id) : undefined; if (a) recipe(a); }, live);
  const editExpr = (recipe: (x: CharacterObject["expressions"][number]) => void) => e().mutateObject(segRef.objectId ?? "", (o) => { const x = o.type === "character" ? o.expressions.find((y) => y.id === segRef.id) : undefined; if (x) recipe(x); }, live);
  const editAudio = (recipe: (a: Scene["audio"][number]) => void) => e().mutateScene((s) => { const a = s.audio.find((x) => x.id === segRef.id); if (a) recipe(a); }, live);
  const timing = (recipe: (c: { start: number; duration: number }) => void) => (anim ? editAnim(recipe) : expression ? editExpr(recipe) : editAudio(recipe));
  const maxLength = audio?.sourceDuration ? Math.max(0.1, audio.sourceDuration - audio.offset) : 600;
  return (
    <div data-testid="clip-inspector">
      <Section
        title={title}
        action={
          <Button variant="ghost" size="xs" onClick={() => useTimelineSelection.getState().set(null)}>
            Close
          </Button>
        }
      >
        {anim ? (
          <Row label="Clip">
            <Select value={anim.clip} options={Object.values(CLIPS).map((x) => ({ value: x.id as AnimationId, label: x.name }))} onChange={(v) => editAnim((a) => void (a.clip = v))} />
          </Row>
        ) : null}
        {expression ? (
          <Row label="Expression">
            <Select value={expression.expression} options={Object.values(EXPRESSIONS).map((x) => ({ value: x.id as ExpressionId, label: x.name }))} onChange={(v) => editExpr((x) => void (x.expression = v))} />
          </Row>
        ) : null}
        <Row label="Starts at">
          <Num value={clip.start} min={0} max={Math.max(0, sceneDuration - 0.1)} step={0.05} suffix="s" onChange={(v) => timing((c) => void (c.start = v))} />
        </Row>
        <Row label="Length">
          <Num value={clip.duration} min={0.1} max={maxLength} step={0.05} suffix="s" onChange={(v) => timing((c) => void (c.duration = v))} />
        </Row>
        {anim ? (
          <>
            <Row label="Speed">
              <Range value={anim.speed} min={0.25} max={3} step={0.05} onChange={(v) => editAnim((a) => void (a.speed = v))} />
              <span className="w-10 shrink-0 text-right text-xs tabular-nums" data-testid="clip-speed">{anim.speed.toFixed(2)}x</span>
            </Row>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={anim.loop} onChange={(ev) => editAnim((a) => void (a.loop = ev.target.checked))} /> Repeat for the whole clip
            </label>
          </>
        ) : null}
        {audio ? (
          <>
            <Row label="Volume">
              <Range value={audio.volume} min={0} max={2} step={0.05} onChange={(v) => editAudio((a) => void (a.volume = v))} />
              <span className="w-10 shrink-0 text-right text-xs tabular-nums">{Math.round(audio.volume * 100)}%</span>
            </Row>
            <Row label="Fade in">
              <Num value={audio.fadeIn} min={0} max={audio.duration} step={0.1} suffix="s" onChange={(v) => editAudio((a) => void (a.fadeIn = v))} />
            </Row>
            <Row label="Fade out">
              <Num value={audio.fadeOut} min={0} max={audio.duration} step={0.1} suffix="s" onChange={(v) => editAudio((a) => void (a.fadeOut = v))} />
            </Row>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={audio.muted} onChange={(ev) => editAudio((a) => void (a.muted = ev.target.checked))} /> Muted
            </label>
          </>
        ) : null}
        <p className="text-[11px] text-muted-foreground">Ctrl+C / Ctrl+V copies this clip; pasted clips land at the playhead.</p>
      </Section>
    </div>
  );
}
