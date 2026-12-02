import { Composition } from "remotion";
import { projectDuration } from "@toonstudio/animation-engine";
import { createProject } from "@toonstudio/scene-schema";
import { ProjectVideo, type ProjectVideoProps } from "./ProjectVideo";

export const COMPOSITION_ID = "Project";

/** Whole frames needed to show `seconds` of video (at least one). */
export function frameCount(seconds: number, fps: number): number {
  return Math.max(1, Math.round(seconds * fps));
}

const placeholder: ProjectVideoProps = { project: createProject("Preview"), assets: {}, width: 720, height: 1280 };

/** One composition whose size, frame rate and length come from the project being exported. */
export function Root() {
  return (
    <Composition
      id={COMPOSITION_ID}
      component={ProjectVideo}
      defaultProps={placeholder}
      width={placeholder.width}
      height={placeholder.height}
      fps={30}
      durationInFrames={150}
      calculateMetadata={({ props }) => ({
        width: props.width,
        height: props.height,
        fps: props.project.fps,
        durationInFrames: frameCount(projectDuration(props.project), props.project.fps),
      })}
    />
  );
}
