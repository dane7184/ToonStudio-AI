import React from "react";
import { Composition } from "remotion";
import { Stage } from "./engine/Stage";
import type { Show } from "./engine/types";
import { lookdev } from "./videos/lookdev/show";
import { lake } from "./videos/lake/show";

/** Every short is registered here. The composition id is the show's id. */
const SHOWS: Show[] = [lookdev, lake];

export const Root: React.FC = () => (
  <>
    {SHOWS.map((show) => (
      <Composition key={show.id} id={show.id} component={() => <Stage show={show} />} durationInFrames={show.total} fps={show.fps} width={1080} height={1920} />
    ))}
  </>
);
