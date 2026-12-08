// Puts drawn people into the 3D world as upright cards that turn to face the camera. Cards are lit by the scene
// light (cardshade.ts), cast a real sun shadow, get a soft contact shadow under the feet, and sit on the NOINK
// layer because they carry their own plum outline. Drawings are cached by look + pose, so a blink or a walk frame
// is drawn once. Card technique follows claude-animated-shorts (templates/bridge/cast.ts), MIT, (c) 2026 Mr omi.
import * as THREE from "three";
import { NOINK } from "./ink";
import { cardShade, blobMaterial, CARD_K } from "./cardshade";
import { CARD_H, CARD_W, SOLE_Y, drawPerson, type Look, type Pose } from "./toon";

/** Metres per design unit: a 780-unit adult stands 1.7 m tall. */
export const UNIT = 1.7 / 780;
const BODY = new THREE.PlaneGeometry(CARD_W * UNIT, CARD_H * UNIT).translate(0, (SOLE_Y - CARD_H / 2) * UNIT, 0);
const FLAT = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const MAX_TEXTURES = 320;

const cache = new Map<string, THREE.CanvasTexture>();
function texture(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, mip = true) {
  let t = cache.get(key);
  if (t) { cache.delete(key); cache.set(key, t); return t; } // keep recently used at the end
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (!mip) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  cache.set(key, t);
  if (cache.size > MAX_TEXTURES) { const [old, tex] = cache.entries().next().value!; tex.dispose(); cache.delete(old); }
  return t;
}
const blobTex = () => texture("blob", 128, 128, (g) => {
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, 128, 128);
  const r = g.createRadialGradient(64, 64, 4, 64, 64, 60);
  r.addColorStop(0, "#7d7480"); r.addColorStop(0.55, "#a8a0ab"); r.addColorStop(1, "#ffffff");
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
}, false);

class Actor {
  mat = cardShade(new THREE.MeshLambertMaterial({ alphaTest: 0.5, side: THREE.DoubleSide }));
  dmat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaTest: 0.5, side: THREE.DoubleSide });
  mesh = new THREE.Mesh(BODY, this.mat);
  blob = new THREE.Mesh(FLAT, blobMaterial(blobTex()));
  constructor(parent: THREE.Object3D) {
    this.mesh.customDepthMaterial = this.dmat;
    this.mesh.onBeforeRender = (r) => { const rt = r.getRenderTarget(); CARD_K.uPx.value = (rt ? rt.height : r.domElement.height) / 1920; };
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.rotation.order = "YXZ"; this.mesh.renderOrder = 1; this.mesh.layers.set(NOINK);
    this.blob.renderOrder = 0.5; this.blob.layers.set(NOINK);
    parent.add(this.blob, this.mesh);
  }
}

/** Unlit effect card (splash, bubbles, a crab on a line): hard cut-out, or soft and see-through for mist. */
class Fx {
  hard = new THREE.MeshBasicMaterial({ alphaTest: 0.5, side: THREE.DoubleSide });
  soft = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.hard);
  constructor(parent: THREE.Object3D) { this.mesh.layers.set(NOINK); this.mesh.renderOrder = 2; parent.add(this.mesh); }
}
export type FxPlacement = { x: number; y: number; z: number; w: number; h: number; soft?: boolean; opacity?: number; tint?: [number, number, number]; spin?: number };

export type Placement = { x: number; y: number; z: number; scale?: number; mirror?: boolean; /** no contact shadow (standing in a boat, in water) */ noBlob?: boolean; /** lean in degrees, positive = toward screen right */ lean?: number };

export class Cast {
  private actors: Actor[] = [];
  private n = 0;
  private fxs: Fx[] = [];
  private nf = 0;
  private cam!: THREE.PerspectiveCamera;
  constructor(private parent: THREE.Object3D) {}

  begin(cam: THREE.PerspectiveCamera) { this.n = 0; this.nf = 0; this.cam = cam; }

  person(look: Look, pose: Pose, p: Placement) {
    while (this.actors.length <= this.n) this.actors.push(new Actor(this.parent));
    const a = this.actors[this.n++], s = p.scale ?? 1;
    const dist = Math.hypot(this.cam.position.x - p.x, this.cam.position.y - p.y - 1.3 * s, this.cam.position.z - p.z);
    // drawing resolution by how large the card is on screen: close-ups get a 2x canvas
    const k = dist * Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2)) < 2.2 * s ? 2 : 1;
    const q: Pose = { ...pose, blink: pose.blink === undefined ? undefined : Math.round(pose.blink * 2) / 2, phase: pose.phase === undefined ? undefined : Math.round((((pose.phase % 1) + 1) % 1) * 24) / 24 % 1 };
    const tex = texture(JSON.stringify([look, q, k]), CARD_W * k, CARD_H * k, (g) => { g.scale(k, k); drawPerson(g, look, q); });
    a.mat.map = tex; a.dmat.map = tex;
    a.mesh.visible = true; a.blob.visible = !p.noBlob;
    a.mesh.position.set(p.x, p.y, p.z);
    a.mesh.scale.set(p.mirror ? -s : s, s, s);
    a.mesh.rotation.set(0, Math.atan2(this.cam.position.x - p.x, this.cam.position.z - p.z), THREE.MathUtils.degToRad(-(p.lean ?? 0)));
    a.blob.position.set(p.x, p.y + 0.02, p.z);
    a.blob.scale.set(0.95 * s, 1, 0.5 * s);
  }

  /** Camera-facing effect card; `draw` paints a cw x ch canvas once per key. Centre of the card at x, y, z. */
  card(key: string, cw: number, ch: number, draw: (g: CanvasRenderingContext2D) => void, p: FxPlacement) {
    while (this.fxs.length <= this.nf) this.fxs.push(new Fx(this.parent));
    const a = this.fxs[this.nf++], mat = p.soft ? a.soft : a.hard;
    mat.map = texture("fx|" + key, cw, ch, draw); mat.opacity = p.opacity ?? 1; mat.color.setRGB(...(p.tint ?? [1, 1, 1]));
    a.mesh.material = mat; a.mesh.visible = true;
    a.mesh.position.set(p.x, p.y, p.z); a.mesh.scale.set(p.w, p.h, 1);
    a.mesh.quaternion.copy(this.cam.quaternion); a.mesh.rotateZ(p.spin ?? 0);
  }

  end() {
    for (let i = this.n; i < this.actors.length; i++) this.actors[i].mesh.visible = this.actors[i].blob.visible = false;
    for (let i = this.nf; i < this.fxs.length; i++) this.fxs[i].mesh.visible = false;
  }
}

const hash = (i: number, s = 0) => { const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return v - Math.floor(v); };
/** Eyelid 0..1 at a frame (30 fps): a 4-frame blink (half, shut, shut, half) every 0.5-2.3 s, per-character seed. */
export function lidAt(frame: number, seed: number): number {
  let at = Math.round(10 + 40 * hash(seed, 7));
  for (let n = 0; at <= frame; n++) {
    if (frame < at + 4) return [0.5, 1, 1, 0.5][frame - at];
    at += Math.round(15 + 54 * hash(seed * 31 + n, 13));
  }
  return 0;
}

/** Walk values for a planted-foot cycle: bob as a fraction of body height (5 %), lean in degrees, cycle phase. */
export function walk(distance: number, stride = 0.8, speedK = 1) {
  const phase = (distance / (2 * stride)) % 1;
  return { phase, bob: 0.05 * 1.7 * 0.5 * (1 - Math.cos(4 * Math.PI * phase)) * 0.5, lean: 1 + 6 * Math.min(1, speedK) };
}
