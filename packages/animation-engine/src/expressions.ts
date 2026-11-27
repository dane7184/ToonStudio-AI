/** Facial expressions: slot variants for eyes / mouth / face effects plus eyebrow offsets. */

export interface BrowPose {
  rotation: number;
  y: number;
}

export interface Expression {
  id: string;
  name: string;
  eyes: string;
  mouth: string;
  /** Variant of the "faceFx" slot ("none" hides it). */
  fx: string;
  browL: BrowPose;
  browR: BrowPose;
  /** Automatic blinking only applies when the eyes are open. */
  blink: boolean;
}

const e = (
  id: string,
  name: string,
  eyes: string,
  mouth: string,
  browL: [number, number],
  browR: [number, number],
  blink = true,
  fx = "none",
): Expression => ({
  id,
  name,
  eyes,
  mouth,
  fx,
  blink,
  browL: { rotation: browL[0], y: browL[1] },
  browR: { rotation: browR[0], y: browR[1] },
});

// L / R are screen left / right. Positive rotation lowers the right end of a brow.
export const EXPRESSIONS: Record<string, Expression> = Object.fromEntries(
  [
    e("neutral", "Neutral", "open", "smile", [0, 0], [0, 0]),
    e("happy", "Happy", "happy", "grin", [-4, -3], [4, -3], false),
    e("sad", "Sad", "sad", "frown", [-16, -1], [16, -1]),
    e("angry", "Angry", "open", "frown", [20, 5], [-20, 5]),
    e("surprised", "Surprised", "wide", "oh", [-4, -9], [4, -9], false),
    e("thinking", "Thinking", "open", "flat", [-8, -7], [-6, 2]),
    e("laughing", "Laughing", "happy", "laugh", [-8, -4], [8, -4], false),
    e("crying", "Crying", "closed", "cry", [-20, -1], [20, -1], false, "tears"),
    e("sleepy", "Sleepy", "closed", "flat", [-6, 2], [6, 2], false),
  ].map((x) => [x.id, x]),
);

export function getExpression(id: string): Expression {
  return EXPRESSIONS[id] ?? EXPRESSIONS.neutral;
}

/** Mouth variants every rig must draw: Rhubarb visemes + expression mouths. */
export const MOUTH_VARIANTS = ["A", "B", "C", "D", "E", "F", "G", "H", "smile", "grin", "frown", "flat", "oh", "laugh", "cry"] as const;
export const EYE_VARIANTS = ["open", "closed", "happy", "sad", "wide"] as const;
