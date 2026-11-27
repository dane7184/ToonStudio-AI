import type { MouthCue, Viseme } from "@toonstudio/shared-types";
import { hash01 } from "./math";

/** Viseme active at `time` (seconds from the start of the audio). "X" = mouth at rest. */
export function visemeAt(cues: readonly MouthCue[], time: number): Viseme {
  let lo = 0;
  let hi = cues.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = cues[mid];
    if (time < c.start) hi = mid - 1;
    else if (time >= c.end) lo = mid + 1;
    else return c.value;
  }
  return "X";
}

const FLAP: Viseme[] = ["B", "C", "D", "C", "B", "A", "E", "C", "F", "B"];
const FLAP_RATE = 9; // shapes per second

/**
 * Deterministic "generic talking" mouth used when a line has no lip-sync data
 * (e.g. a speech bubble without audio). Pauses briefly every few syllables.
 */
export function proceduralViseme(time: number, seed: number): Viseme {
  if (time < 0) return "X";
  const step = Math.floor(time * FLAP_RATE);
  const word = Math.floor(step / 5);
  if (hash01(seed, word) < 0.18 && step % 5 === 4) return "X";
  return FLAP[(step + Math.floor(hash01(seed, word) * FLAP.length)) % FLAP.length];
}

/**
 * Amplitude fallback: turn an RMS envelope (one value per `windowSec`) into
 * mouth cues. Used when Rhubarb is unavailable.
 */
export function cuesFromAmplitude(envelope: ArrayLike<number>, windowSec: number): MouthCue[] {
  let peak = 0;
  for (let i = 0; i < envelope.length; i++) peak = Math.max(peak, envelope[i]);
  if (peak <= 1e-6) return envelope.length ? [{ start: 0, end: round(envelope.length * windowSec), value: "X" }] : [];
  const cues: MouthCue[] = [];
  for (let i = 0; i < envelope.length; i++) {
    const level = envelope[i] / peak;
    let v: Viseme;
    if (level < 0.06) v = "X";
    else if (level < 0.2) v = "A";
    else if (level < 0.4) v = "B";
    else if (level < 0.7) v = i % 5 === 0 ? "E" : "C";
    else v = "D";
    const start = round(i * windowSec);
    const end = round((i + 1) * windowSec);
    const last = cues[cues.length - 1];
    if (last && last.value === v) last.end = end;
    else cues.push({ start, end, value: v });
  }
  return cues;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
