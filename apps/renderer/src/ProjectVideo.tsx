import { useEffect, useRef, useState } from "react";
import { cancelRender, continueRender, delayRender, useCurrentFrame, useVideoConfig } from "remotion";
import type { Project } from "@toonstudio/scene-schema";
import { StageRenderer } from "@/lib/stage/stage-renderer";

/** Start of the error raised when WebGL is not available; the worker retries with software rendering. */
export const STAGE_START_ERROR = "The stage renderer could not start";

export interface ProjectVideoProps extends Record<string, unknown> {
  project: Project;
  /** Imported images of the project: relative reference -> URL. */
  assets: Record<string, string>;
  /** Output size in pixels. */
  width: number;
  height: number;
}

/**
 * A frame of the video is the editor's own stage renderer drawn at
 * frame / fps. Remotion waits (delayRender) until the renderer exists and
 * until every texture the frame needs has loaded, so no frame is captured
 * half-drawn.
 */
export function ProjectVideo({ project, assets, width, height }: ProjectVideoProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const host = useRef<HTMLDivElement>(null);
  const [renderer, setRenderer] = useState<StageRenderer | null>(null);

  useEffect(() => {
    const handle = delayRender("Starting the stage renderer");
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "display:block;width:100%;height:100%";
    host.current?.appendChild(canvas);
    let cancelled = false;
    let created: StageRenderer | null = null;
    StageRenderer.create({ canvas, width, height, resolveAsset: (ref) => assets[ref] ?? null, preserveDrawingBuffer: true })
      .then((r) => {
        if (cancelled) return r.destroy();
        created = r;
        r.setProject(project);
        setRenderer(r);
        continueRender(handle);
      })
      // Fail the render at once instead of letting Remotion wait for a frame that will never come.
      .catch((err) => cancelRender(new Error(`${STAGE_START_ERROR}: ${err instanceof Error ? err.message : err}`)));
    return () => {
      cancelled = true;
      created?.destroy();
      canvas.remove();
    };
  }, [project, assets, width, height]);

  useEffect(() => {
    if (!renderer) return;
    const handle = delayRender(`Drawing frame ${frame}`);
    let cancelled = false;
    void (async () => {
      const time = frame / fps;
      // A draw can ask for textures that are not loaded yet, and a loaded texture can change the layout.
      for (let pass = 0; pass < 8 && !cancelled; pass++) {
        renderer.render(time);
        if (renderer.textures.pending === 0) break;
        await renderer.textures.settle();
      }
      continueRender(handle);
    })();
    return () => {
      cancelled = true;
    };
  }, [renderer, frame, fps]);

  return <div ref={host} style={{ width, height, background: "#000" }} />;
}
