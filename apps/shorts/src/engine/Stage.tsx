// Renders a Show. Post chain, in this order: ink (own pass) -> lens blur pre + main -> bloom (threshold 1.0) ->
// NEUTRAL tone map -> colour grade, MSAA 4. Ink runs before the blur so lines defocus with what they outline.
// Every pixel-sized parameter is given at 1080x1920 and scaled by output height / 1920 inside the passes.
// Composer layout adapted from claude-animated-shorts (templates/bridge/Bridge.tsx), MIT, Copyright (c) 2026 Mr omi.
import React, { useEffect, useMemo } from "react";
import * as THREE from "three";
import { AbsoluteFill, getInputProps, useCurrentFrame } from "remotion";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import { EffectComposer } from "@react-three/postprocessing";
import { BlendFunction, BloomEffect, ToneMappingEffect, ToneMappingMode } from "postprocessing";
import { InkPass, noInkFallback } from "./ink";
import { LensBlur } from "./lensblur";
import { GradeEffect, GRADES, GRADE_STRENGTH, gradeFor } from "./grade";
import { WorldRig } from "./rig";
import type { Show } from "./types";

/** A/B switches for test stills: inputProps `{ post: { ink: false, lens: false, bloom: false, grade: false, msaa: 0 } }`. */
type Post = { none?: boolean; ink: boolean; lens: boolean; bloom: boolean; grade: boolean; msaa: number; dpr?: number };
const post = (): Post => ({ ink: true, lens: true, bloom: true, grade: true, msaa: 4, ...((getInputProps() as { post?: Partial<Post> }).post ?? {}) });

/** The bloom MIP chain always starts at 540x960 so the glow keeps its size relative to the frame at any output size. */
const makeBloom = () => {
  const b = new BloomEffect({ blendFunction: BlendFunction.ADD, intensity: 0.5, luminanceThreshold: 1.0, luminanceSmoothing: 0.2, mipmapBlur: true, levels: 6, radius: 0.6 });
  const mip = b.mipmapBlurPass, setSize = mip.setSize.bind(mip);
  mip.setSize = (w: number, h: number) => setSize(Math.round((1920 * w) / Math.max(h, 1)), 1920);
  return b;
};

const fwd = new THREE.Vector3(), fpt = new THREE.Vector3();

const Inner: React.FC<{ show: Show; id: number }> = ({ show, id }) => {
  const f = useCurrentFrame();
  const { camera, scene, advance } = useThree();
  const cam = camera as THREE.PerspectiveCamera;
  const world = useMemo(() => {
    const rig = new WorldRig(show), set = show.create(), root = new THREE.Group();
    root.add(rig.group, set.root);
    return { rig, set, root };
  }, [show]);
  const on = useMemo(post, []);
  const fx = useMemo(() => ({
    ink: new InkPass(scene, cam),
    lens: new LensBlur({ maxCoC: 24, nearScale: 1.2 }),
    bloom: makeBloom(),
    tone: new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL }),
    grade: new GradeEffect(GRADES.day, GRADE_STRENGTH.day),
  }), [cam, scene]);
  useEffect(() => () => fx.ink.dispose(), [fx]);
  const chain = useMemo(() => (
    <EffectComposer multisampling={on.msaa}>
      {on.ink ? <primitive object={fx.ink} dispose={null} /> : <></>}
      {on.lens ? <primitive object={fx.lens.pre} dispose={null} /> : <></>}
      {on.lens ? <primitive object={fx.lens.main} dispose={null} /> : <></>}
      {on.bloom ? <primitive object={fx.bloom} dispose={null} /> : <></>}
      <primitive object={fx.tone} dispose={null} />
      {on.grade ? <primitive object={fx.grade} dispose={null} /> : <></>}
    </EffectComposer>
  ), [fx, on]);

  // Remotion advances R3F from an effect that runs before the composer has attached its passes, which leaves the
  // first frame (every still) blank. Advancing again from this parent effect draws it through the finished chain.
  useEffect(() => { advance(performance.now()); });
  const shot = show.shots.find((s) => s.id === id)!;
  const target = world.rig.apply(shot, show.camAt(id, f), cam, scene);
  world.set.update(id, f, cam);
  noInkFallback(world.root);
  const d = show.dofAt(f);
  cam.getWorldDirection(fwd);
  if (d.focus) fpt.set(...d.focus); else fpt.copy(target);
  fx.lens.focus = Math.max(0.3, fpt.sub(cam.position).dot(fwd));
  fx.lens.cInf = d.cInf;
  gradeFor(fx.grade, shot.light);
  return (
    <>
      <primitive object={world.root} dispose={null} />
      {on.none ? null : chain}
    </>
  );
};

export const Stage: React.FC<{ show: Show }> = ({ show }) => {
  const f = useCurrentFrame();
  const on = useMemo(post, []);
  const flash = show.flashAt !== undefined && f >= show.flashAt && f < show.flashAt + 4 ? [1, 0.75, 0.45, 0.2][f - show.flashAt] : 0;
  return (
    <AbsoluteFill style={{ background: "#cfe3f2" }}>
      {show.layersAt(f).map((l, i) => (
        <AbsoluteFill key={i ? "over" : "base"} style={{ opacity: l.alpha }}>
          <ThreeCanvas width={1080} height={1920} {...(on.dpr ? { dpr: on.dpr } : {})} shadows
            gl={{ antialias: false, stencil: false, powerPreference: "high-performance", toneMappingExposure: 1.0 }} camera={{ fov: 40, near: 0.2, far: 1500 }}>
            <Inner show={show} id={l.id} />
          </ThreeCanvas>
        </AbsoluteFill>
      ))}
      {flash > 0 && <AbsoluteFill style={{ background: "#ffffff", opacity: flash }} />}
    </AbsoluteFill>
  );
};
