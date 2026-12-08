// Painted textures, drawn in code with Canvas2D so nothing is downloaded and every surface carries brush marks
// instead of flat colour. Each painter starts from a base colour and lays seeded strokes, speckles or seams over it
// as darker and lighter tints of that colour. All textures tile. (Technique after claude-animated-shorts paint.ts.)
import * as THREE from "three";

const cache = new Map<string, THREE.CanvasTexture>();
export function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
export function tint(hex: string, k: number, sat = 1): string {
  const c = new THREE.Color(hex), hsl = { h: 0, s: 0, l: 0 }; c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(1, hsl.s * sat), Math.max(0, Math.min(1, hsl.l * k)));
  return "#" + c.getHexString();
}
export type Painter = (g: CanvasRenderingContext2D, w: number, h: number, r: () => number) => void;

export function painted(key: string, w: number, h: number, base: string, paint: Painter, repeat: [number, number] = [1, 1]) {
  let t = cache.get(key);
  if (!t) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d")!; g.fillStyle = base; g.fillRect(0, 0, w, h); g.lineCap = "round";
    paint(g, w, h, rng(key.length * 7919 + key.charCodeAt(0) * 131 + key.charCodeAt(key.length - 1)));
    t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    cache.set(key, t);
  }
  if (repeat[0] !== 1 || repeat[1] !== 1) { t = t.clone(); t.repeat.set(...repeat); t.needsUpdate = true; }
  return t;
}

/** A stroke drawn at every wrap position, so the texture tiles without a seam. */
function wrapStroke(g: CanvasRenderingContext2D, w: number, h: number, draw: () => void) {
  for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) { g.save(); g.translate(dx, dy); draw(); g.restore(); }
}
/** Short brush dabs along an angle: grass, mud, plaster, salt. */
export const dabs = (base: string, n: number, len: number, width: number, angle = 0, spread = 0.5, contrast = 0.16): Painter => (g, w, h, r) => {
  for (let i = 0; i < n; i++) {
    const x = r() * w, y = r() * h, a = angle + (r() - 0.5) * spread * Math.PI, l = len * (0.5 + r()), k = 1 + (r() - 0.5) * 2 * contrast;
    g.strokeStyle = tint(base, k); g.lineWidth = width * (0.6 + r() * 0.8); g.globalAlpha = 0.55 + r() * 0.4;
    wrapStroke(g, w, h, () => { g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); });
  }
  g.globalAlpha = 1;
};
/** Planks or blocks with near-black seams painted in. */
export const seams = (base: string, cols: number, rows: number, stagger = true): Painter => (g, w, h, r) => {
  const cw = w / cols, rh = h / rows;
  for (let j = 0; j < rows; j++) for (let i = -1; i < cols; i++) {
    const x = i * cw + (stagger && j % 2 ? cw / 2 : 0);
    g.fillStyle = tint(base, 0.9 + r() * 0.2); g.fillRect(x, j * rh, cw, rh);
  }
  dabs(base, cols * rows * 6, Math.max(cw, rh) * 0.4, 3, cols > rows ? Math.PI / 2 : 0, 0.1, 0.1)(g, w, h, r);
  g.strokeStyle = tint(base, 0.28); g.lineWidth = Math.max(3, Math.min(cw, rh) * 0.045);
  for (let j = 0; j <= rows; j++) { g.beginPath(); g.moveTo(0, j * rh); g.lineTo(w, j * rh); g.stroke(); }
  for (let j = 0; j < rows; j++) for (let i = 0; i <= cols; i++) { const x = i * cw + (stagger && j % 2 ? cw / 2 : 0); g.beginPath(); g.moveTo(x, j * rh); g.lineTo(x, (j + 1) * rh); g.stroke(); }
};
/** Water marks: short light and dark dashes that all run the same way (set angle along the flow). */
export const ripples = (base: string, n: number, angle = 0): Painter => (g, w, h, r) => {
  dabs(base, n, w * 0.09, h * 0.012, angle, 0.06, 0.1)(g, w, h, r);
  for (let i = 0; i < n * 0.35; i++) {
    const x = r() * w, y = r() * h, l = w * (0.03 + r() * 0.07);
    g.strokeStyle = r() < 0.6 ? tint(base, 1.45, 0.7) : tint(base, 0.72); g.lineWidth = h * 0.006 * (1 + r());
    wrapStroke(g, w, h, () => { g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(angle) * l / 2, y + Math.sin(angle) * l / 2 - 3, x + Math.cos(angle) * l, y + Math.sin(angle) * l); g.stroke(); });
  }
};
