import gsap from "gsap";

export type EaseFn = (t: number) => number;

const linear: EaseFn = (t) => t;
const cache = new Map<string, EaseFn>();

/**
 * Resolve a GSAP ease name ("power2.inOut", "sine.inOut", "back.out(1.7)",
 * "none", "steps(1)", ...) to a pure function. GSAP eases are stateless, so
 * evaluating them at any timestamp is deterministic.
 */
export function getEase(name: string | undefined): EaseFn {
  if (!name || name === "linear" || name === "none") return linear;
  let fn = cache.get(name);
  if (!fn) {
    const parsed = gsap.parseEase(name) as EaseFn | undefined;
    fn = typeof parsed === "function" ? parsed : linear;
    cache.set(name, fn);
  }
  return fn;
}

export const DEFAULT_EASE = "sine.inOut";

export const EASE_OPTIONS = [
  "none",
  "sine.inOut",
  "power1.inOut",
  "power2.in",
  "power2.out",
  "power2.inOut",
  "power3.out",
  "back.out(1.7)",
  "elastic.out(1,0.5)",
  "bounce.out",
  "steps(1)",
] as const;
