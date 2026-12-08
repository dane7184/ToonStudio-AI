// The set of the lake short: the lake with its hidden pit, shore, trees, canal and waterfall, the drilling rig, the
// tugboat and barges, the fisherman's boat, the mine headframe, the salt mine and a kitchen sink. Our own layout;
// only primitives and textures painted in code (engine/paint.ts). show.ts poses these per frame.
import * as THREE from "three";
import { twoTone } from "../../engine/shade";
import { NOINK } from "../../engine/ink";
import { dabs, painted, ripples, rng, seams } from "../../engine/paint";
import type { V3 } from "../../engine/types";
import { FOREGROUND, GY, HEAD, KITCHEN, LAKE_R, MINE } from "./story";

type Mat = THREE.MeshLambertMaterial;
export const lam = (color: string, map?: THREE.Texture): Mat => twoTone(new THREE.MeshLambertMaterial(map ? { map, color: "#ffffff" } : { color }));
export function put<T extends THREE.Object3D>(parent: THREE.Object3D, o: T, p: V3 = [0, 0, 0], shadow = true): T {
  o.position.set(...p);
  o.traverse((c) => { c.castShadow = shadow; c.receiveShadow = true; });
  parent.add(o);
  return o;
}
export const box = (parent: THREE.Object3D, s: V3, mat: THREE.Material, p: V3, shadow = true) => put(parent, new THREE.Mesh(new THREE.BoxGeometry(...s), mat), p, shadow);
export const cyl = (parent: THREE.Object3D, rt: number, rb: number, h: number, mat: THREE.Material, p: V3, seg = 12) => put(parent, new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat), p);
/** Cylinder between two points (pipes, ropes, rods, braces). */
export function rod(parent: THREE.Object3D, a: V3, b: V3, r: number, mat: THREE.Material, seg = 6) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, seg), mat);
  setRod(mesh, A, B);
  mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh);
  return mesh;
}
const UP = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
export function setRod(mesh: THREE.Mesh, A: THREE.Vector3, B: THREE.Vector3) {
  dir.subVectors(B, A); const len = dir.length() || 1e-3;
  mesh.position.addVectors(A, B).multiplyScalar(0.5); mesh.scale.set(1, len, 1); mesh.quaternion.setFromUnitVectors(UP, dir.divideScalar(len));
}

const TEX = {
  grass: () => painted("grass", 512, 512, "#5f9848", dabs("#5f9848", 900, 26, 7, Math.PI / 2, 0.5, 0.16), [260, 260]),
  mud: () => painted("mud", 512, 512, "#8c6b4e", dabs("#8c6b4e", 500, 40, 10, 0.3, 0.9, 0.14), [10, 3]),
  water: () => painted("water", 1024, 512, "#2a7db2", ripples("#2a7db2", 240, 0)),
  canal: () => painted("canal", 1024, 256, "#2a7db2", ripples("#2a7db2", 160, 0), [22, 1]),
  fall: () => painted("fall", 256, 1024, "#8fd4ee", ripples("#8fd4ee", 200, Math.PI / 2), [1, 1]),
  leaf: () => painted("leaf", 256, 256, "#4e9a47", dabs("#4e9a47", 220, 30, 12, 0.6, 1, 0.2), [2, 2]),
  bark: () => painted("bark", 128, 256, "#6d4c36", dabs("#6d4c36", 120, 60, 6, Math.PI / 2, 0.15, 0.22)),
  rust: () => painted("rust", 256, 256, "#b4543b", dabs("#b4543b", 260, 34, 8, Math.PI / 2, 0.3, 0.16)),
  hull: () => painted("hull", 512, 128, "#8f5d49", seams("#8f5d49", 5, 2)),
  deck: () => painted("deck", 512, 512, "#a7a39b", seams("#a7a39b", 4, 4, false)),
  planks: () => painted("planks", 512, 256, "#b98a58", seams("#b98a58", 1, 5)),
  salt: () => painted("salt", 512, 512, "#e6ddd6", dabs("#e6ddd6", 420, 46, 12, 0.9, 1, 0.09), [3, 3]),
  saltBlock: () => painted("saltBlock", 512, 512, "#ddd3ca", seams("#ddd3ca", 2, 5)),
  saltFloor: () => painted("saltFloor", 512, 512, "#cbbfb4", dabs("#cbbfb4", 500, 40, 10, 0, 1, 0.1), [8, 8]),
  tiles: () => painted("tiles", 512, 512, "#efe4c8", seams("#efe4c8", 5, 5, false), [2.4, 1.6]),
  wall: () => painted("wall", 256, 256, "#d9c7a3", dabs("#d9c7a3", 160, 40, 12, 0.4, 1, 0.07), [3, 2]),
  roof: () => painted("roof", 256, 256, "#6b5560", seams("#6b5560", 6, 5)),
};

function tree(parent: THREE.Object3D, x: number, y: number, z: number, s: number, mats: { leaf: Mat; leaf2: Mat; bark: Mat }) {
  const g = new THREE.Group();
  put(g, new THREE.Mesh(new THREE.CylinderGeometry(0.16 * s, 0.26 * s, 2.4 * s, 7), mats.bark), [0, 1.2 * s, 0]);
  put(g, new THREE.Mesh(new THREE.IcosahedronGeometry(1.6 * s, 1), mats.leaf), [0, 3.3 * s, 0]);
  put(g, new THREE.Mesh(new THREE.IcosahedronGeometry(1.05 * s, 1), mats.leaf2), [0.75 * s, 4.2 * s, 0.3 * s]);
  put(g, new THREE.Mesh(new THREE.IcosahedronGeometry(0.9 * s, 1), mats.leaf2), [-0.8 * s, 3.9 * s, -0.4 * s]);
  g.position.set(x, y, z); g.rotation.y = x * 1.7 + z; g.userData.cull = true;
  parent.add(g);
  return g;
}

function reeds(parent: THREE.Object3D, at: V3, h: number, stem: Mat, tip: Mat) {
  const g = new THREE.Group(), r = rng(Math.round(at[0] * 31 + at[2] * 17));
  for (let i = 0; i < 9; i++) {
    const x = (r() - 0.5) * 0.9, z = (r() - 0.5) * 0.5, hh = h * (0.6 + 0.4 * r()), lean = (r() - 0.5) * 0.25;
    rod(g, [x, 0, z], [x + lean * hh, hh, z], 0.022, stem, 5);
    if (i % 2 === 0) rod(g, [x + lean * hh * 0.86, hh * 0.86, z], [x + lean * hh, hh, z], 0.05, tip, 6);
  }
  g.position.set(...at);
  parent.add(g);
  return g;
}

export type LakeSet = ReturnType<typeof buildSet>;
export function buildSet() {
  const root = new THREE.Group(), lake = new THREE.Group(), mine = new THREE.Group(), kitchen = new THREE.Group();
  root.add(lake, mine, kitchen);
  const leaf = lam("#fff", TEX.leaf()), leaf2 = lam("#d8f0c0", TEX.leaf()), bark = lam("#fff", TEX.bark());
  leaf2.color.set("#e2f3c8");
  const treeMats = { leaf, leaf2, bark };

  // ---- lake: shore, pit under the water, water surface ----
  const shore = put(lake, new THREE.Mesh(new THREE.RingGeometry(LAKE_R + 0.5, 1000, 96, 1).rotateX(-Math.PI / 2), lam("#fff", TEX.grass())), [0, GY, 0], false);
  shore.userData.keep = true;
  const pit = new THREE.Mesh(new THREE.LatheGeometry([[0.01, -58], [92, -56], [LAKE_R - 1, -46], [LAKE_R + 0.2, -6], [LAKE_R + 0.6, GY]].map(([x, y]) => new THREE.Vector2(x, y)), 72), lam("#fff", TEX.mud()));
  (pit.material as Mat).side = THREE.DoubleSide;
  put(lake, pit, [0, 0, 0], false);
  // water: polar grid, finer toward the drain; show.ts moves its vertices every frame
  const NR = 44, NS = 72, radii = Array.from({ length: NR + 1 }, (_, i) => (LAKE_R + 0.4) * Math.pow(i / NR, 1.7));
  const wg = new THREE.BufferGeometry(), pos = new Float32Array((NR + 1) * (NS + 1) * 3), uv = new Float32Array((NR + 1) * (NS + 1) * 2), col = new Float32Array((NR + 1) * (NS + 1) * 3), idx: number[] = [];
  for (let i = 0; i < NR; i++) for (let j = 0; j < NS; j++) { const a = i * (NS + 1) + j, b = a + NS + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  wg.setAttribute("position", new THREE.BufferAttribute(pos, 3)); wg.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); wg.setAttribute("color", new THREE.BufferAttribute(col, 3)); wg.setIndex(idx);
  const waterMat = lam("#fff", TEX.water()); waterMat.vertexColors = true;
  const water = put(lake, new THREE.Mesh(wg, waterMat), [0, 0, 0], false);
  water.frustumCulled = false;

  // ---- clouds: soft painted cards far out, tinted per light in show.ts ----
  const cloudTex = painted("cloud", 512, 256, "rgba(0,0,0,0)", (g, w, h, rr) => {
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) { const x = 90 + rr() * 330, y = 120 + rr() * 60, r0 = 46 + rr() * 50, gr = g.createRadialGradient(x, y, r0 * 0.2, x, y, r0); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.7, "rgba(255,255,255,0.9)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, w, h); }
    g.clearRect(0, 178, w, h);
  });
  cloudTex.wrapS = cloudTex.wrapT = THREE.ClampToEdgeWrapping;
  const cloudMat = new THREE.MeshBasicMaterial({ map: cloudTex, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
  const clouds = new THREE.Group();
  for (let i = 0; i < 11; i++) { const th = i * 0.571 + 0.3, c = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cloudMat), s = 150 + (i % 3) * 70; c.position.set(Math.cos(th) * 760, 130 + (i % 4) * 55, Math.sin(th) * 760); c.scale.set(s * 2, s, 1); c.lookAt(0, 60, 0); c.layers.set(NOINK); c.renderOrder = -0.5; clouds.add(c); }
  lake.add(clouds);

  // ---- trees and far houses; one slab of shore that can slide into the lake ----
  const trees: THREE.Object3D[] = [], r = rng(77);
  for (let i = 0; i < 64; i++) {
    const th = r() * Math.PI * 2, rr = LAKE_R + 9 + r() * r() * 90, x = Math.cos(th) * rr, z = Math.sin(th) * rr;
    if (Math.abs(z) < 12 && x > 0) continue;                                  // the canal
    if (Math.hypot(x + 46, z + 110) < 34) continue;                           // the slab has its own trees
    trees.push(tree(lake, x, GY, z, 1.1 + r() * 1.5, treeMats));
  }
  const wallM = lam("#fff", TEX.wall()), roofM = lam("#fff", TEX.roof());
  for (let i = 0; i < 7; i++) {
    const th = -2.4 + i * 0.33, rr = LAKE_R + 46 + (i % 3) * 16, g = new THREE.Group(), w = 7 + (i % 3), h = 5 + (i % 2) * 1.6;
    box(g, [w, h, 7], wallM, [0, h / 2, 0]);
    const roof = put(g, new THREE.Mesh(new THREE.CylinderGeometry(0.01, (w + 1) / Math.SQRT2, 2.6, 4, 1), roofM), [0, h + 1.3, 0]); roof.rotation.y = Math.PI / 4; roof.scale.z = 8 / (w + 1);
    box(g, [1.3, 2.3, 0.14], lam("#4a3327"), [0, 1.15, 3.55]);
    g.position.set(Math.cos(th) * rr, GY, Math.sin(th) * rr); g.rotation.y = -th + Math.PI / 2; g.userData.cull = true;
    lake.add(g);
  }
  const slab = new THREE.Group();
  box(slab, [46, 5, 30], lam("#fff", TEX.grass().clone()), [0, -2.5, 0], false);
  box(slab, [46.2, 4, 30.2], lam("#fff", TEX.mud()), [0, -3.1, 0], false);
  for (let i = 0; i < 9; i++) tree(slab, -18 + (i % 5) * 9 + (i % 2) * 3, 0, -9 + Math.floor(i / 5) * 12 + (i % 3) * 2, 1.2 + (i % 3) * 0.5, treeMats).userData.cull = false;
  lake.add(slab);

  // ---- canal (east) and the waterfall it becomes ----
  const canalTex = TEX.canal();
  const canal = box(lake, [520, 0.1, 12], lam("#fff", canalTex), [LAKE_R + 260, GY + 0.03, 0], false);
  for (const s of [-1, 1]) box(lake, [520, 0.5, 1.4], lam("#fff", TEX.mud()), [LAKE_R + 260, GY + 0.1, s * 6.7], false);
  const fallTex = TEX.fall();
  const fall = put(lake, new THREE.Mesh(new THREE.PlaneGeometry(12, 1, 1, 1).translate(0, -0.5, 0), lam("#fff", fallTex)), [LAKE_R - 0.6, GY + 0.05, 0], false);
  (fall.material as Mat).side = THREE.DoubleSide; fall.rotation.y = -Math.PI / 2;
  const post = cyl(lake, 0.16, 0.2, 1.9, bark, [205, GY + 0.95, -7.6], 8);

  // ---- drilling rig: pivot at the lake bed under the platform ----
  const rig = new THREE.Group(), rust = lam("#fff", TEX.rust()), steel = lam("#9aa3ad"), deckM = lam("#fff", TEX.deck());
  box(rig, [11, 0.6, 11], deckM, [0, 3.7, 0]);
  for (const [x, z] of [[-4.6, -4.6], [4.6, -4.6], [-4.6, 4.6], [4.6, 4.6]] as const) cyl(rig, 0.4, 0.4, 7.4, steel, [x, 0, z], 8);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) rod(rig, [sx * 3, 4, sz * 3], [sx * 0.6, 25, sz * 0.6], 0.2, rust, 6);
  for (let k = 0; k < 5; k++) {
    const y = 6.5 + k * 4, w = 3 - (2.4 * (y - 4)) / 21;
    for (const s of [-1, 1]) { rod(rig, [-w, y, s * w], [w, y, s * w], 0.11, rust, 5); rod(rig, [s * w, y, -w], [s * w, y, w], 0.11, rust, 5); }
    const y2 = y + 4, w2 = 3 - (2.4 * (Math.min(25, y2) - 4)) / 21;
    if (k < 4) for (const s of [-1, 1]) { rod(rig, [-w, y, s * w], [w2, y2, s * w2], 0.08, rust, 5); rod(rig, [s * w, y, w], [s * w2, y2, -w2], 0.08, rust, 5); }
  }
  box(rig, [1.9, 0.9, 1.9], lam("#f2b632"), [0, 25.4, 0]);
  const pipe = cyl(rig, 0.2, 0.2, 30, steel, [0, 10, 0], 8);
  box(rig, [3.2, 2.4, 2.6], lam("#e9dcc0"), [-3.4, 5.2, -3.2]);
  box(rig, [3.4, 0.25, 2.8], lam("#b4543b"), [-3.4, 6.5, -3.2]);
  cyl(rig, 0.9, 0.9, 2.6, lam("#3f6fc4"), [3.6, 5.3, -3.4], 12);
  for (let i = -2; i <= 2; i++) cyl(rig, 0.06, 0.06, 1.0, steel, [i * 2.6, 4.5, -5.3], 5); // back rail only: a front rail would cross the crew at chest height
  rod(rig, [-5.3, 5, -5.3], [5.3, 5, -5.3], 0.05, steel, 5);
  lake.add(rig);

  // ---- tugboat (0) and eleven barges ----
  const hullM = lam("#fff", TEX.hull()), floaters: THREE.Group[] = [];
  const tug = new THREE.Group();
  box(tug, [8.5, 1.7, 3.4], lam("#c8443a"), [0, 0.4, 0]); box(tug, [3.4, 1.9, 2.5], lam("#f1ead8"), [-0.8, 2.1, 0]);
  box(tug, [3.8, 0.25, 2.9], lam("#3f6fc4"), [-0.8, 3.15, 0]); cyl(tug, 0.42, 0.5, 1.8, lam("#2c2c34"), [1.4, 2.3, 0], 10);
  lake.add(tug); floaters.push(tug);
  for (let i = 0; i < 11; i++) {
    const b = new THREE.Group();
    box(b, [13, 1.8, 5], hullM, [0, 0.4, 0]);
    box(b, [10.5, 1.1, 3.8], lam(["#d9c7a3", "#c99a4b", "#9aa3ad"][i % 3]), [0, 1.7, 0]);
    lake.add(b); floaters.push(b);
  }
  const hardhat = put(lake, new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), lam("#f2b632")));

  // ---- the fisherman's boat with rod, line and float ----
  const boat = new THREE.Group(), planks = lam("#fff", TEX.planks());
  const outline = (k: number) => { const sh = new THREE.Shape(); sh.moveTo(-1.6 * k, -0.62 * k); sh.lineTo(0.7 * k, -0.62 * k); sh.quadraticCurveTo(1.6 * k, -0.4 * k, 2.1 * k, 0); sh.quadraticCurveTo(1.6 * k, 0.4 * k, 0.7 * k, 0.62 * k); sh.lineTo(-1.6 * k, 0.62 * k); sh.closePath(); return sh; };
  const hullGeo = (k: number, h: number) => new THREE.ExtrudeGeometry(outline(k), { depth: h, bevelEnabled: false }).rotateX(Math.PI / 2);
  put(boat, new THREE.Mesh(hullGeo(1, 0.62), lam("#b0683c")), [0, 0.5, 0]);
  put(boat, new THREE.Mesh(hullGeo(0.88, 0.05), lam("#6f4a30")), [0, 0.52, 0], false);
  box(boat, [0.2, 0.08, 1.2], planks, [-0.9, 0.5, 0]); box(boat, [0.2, 0.08, 1.1], planks, [0.6, 0.5, 0]);
  const fishRod = rod(boat, [0, 0, 0], [0, 1, 0], 0.022, lam("#5a3d2b"), 5), fishLine = rod(boat, [0, 0, 0], [0, 1, 0], 0.008, lam("#f4f0e6"), 4);
  const bob = put(boat, new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), lam("#e5483b")));
  const rope = rod(lake, [0, 0, 0], [0, 1, 0], 0.03, lam("#c9b48a"), 5);
  lake.add(boat);

  // ---- mine headframe on the west shore ----
  const head = new THREE.Group();
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) rod(head, [sx * 2.4, 0, sz * 2.4], [sx * 1.1, 13, sz * 1.1], 0.2, steel, 6);
  for (let k = 1; k < 4; k++) { const w = 2.4 - k * 0.42, y = k * 4.2; for (const s of [-1, 1]) { rod(head, [-w, y, s * w], [w, y, s * w], 0.1, steel, 5); rod(head, [s * w, y, -w], [s * w, y, w], 0.1, steel, 5); } }
  const wheel = put(head, new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.14, 6, 20), lam("#2c2c34")), [0, 13.6, 0]);
  box(head, [9, 4.4, 7], wallM, [0, 2.2, -1]); box(head, [9.6, 0.5, 7.6], roofM, [0, 4.6, -1]); box(head, [2.6, 3, 0.16], lam("#1d1a22"), [0, 1.5, 2.56]);
  head.position.set(...HEAD); lake.add(head);

  // ---- bath plug for the last shot ----
  const plug = new THREE.Group(), black = twoTone(new THREE.MeshLambertMaterial({ color: "#3a3640" }), 0.15);
  cyl(plug, 0.2, 0.26, 0.13, black, [0, 0.065, 0], 16); put(plug, new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.018, 6, 14), steel), [0, 0.2, 0]);
  for (let i = 0; i < 12; i++) put(plug, new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 5), steel), [0.12 + i * 0.075, 0.05 + 0.1 * Math.exp(-i / 1.5), 0.05 * Math.sin(i * 0.9)]);
  plug.scale.setScalar(1.7); lake.add(plug);

  // ---- foreground reeds, one group per entry of story.FOREGROUND ----
  const stem = lam("#5f9442"), tip = lam("#6d4c36");
  const fg = FOREGROUND.map((e) => ({ shot: e.shot, obj: reeds(lake, e.at, e.h, stem, tip) }));

  // ---- salt mine: a room-and-pillar hall; roof and walls cast no shadow so the light still reaches the floor ----
  const salt = lam("#fff", TEX.salt()), block = lam("#fff", TEX.saltBlock());
  box(mine, [70, 0.4, 70], lam("#fff", TEX.saltFloor()), [0, -0.2, 0], false);
  const roofTex = TEX.saltBlock().clone(); roofTex.repeat.set(9, 9); roofTex.needsUpdate = true;
  const roofSlab = box(mine, [70, 1, 70], lam("#fff", roofTex), [0, 8.5, 0], false);
  for (const [x, z, w, d] of [[0, -35, 70, 1], [0, 35, 70, 1], [-35, 0, 1, 70], [35, 0, 1, 70]] as const) box(mine, [w, 9, d], salt, [x, 4, z], false);
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 0; j++) { if (Math.abs(i) <= 1 && j === 0) continue; box(mine, [3.2, 8.2, 3.2], block, [i * 9, 4, j * 9 - 3]); }
  for (const [x, z] of [[-3.5, 1.5], [4.5, -2], [-1, -6]] as const) { cyl(mine, 0.05, 0.05, 2.2, steel, [x, 1.1, z], 5); put(mine, new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.6, 1.2) })), [x, 2.3, z], false); }
  const cart = new THREE.Group(); box(cart, [1.8, 0.9, 1.1], rust, [0, 0.75, 0]); box(cart, [1.5, 0.3, 0.9], salt, [0, 1.25, 0]);
  for (const [x, z] of [[-0.6, -0.56], [0.6, -0.56], [-0.6, 0.56], [0.6, 0.56]] as const) { const w = cyl(cart, 0.22, 0.22, 0.1, black, [x, 0.22, z], 10); w.rotation.x = Math.PI / 2; }
  cart.position.set(3.4, 0, 2.6); cart.rotation.y = 0.5; mine.add(cart);
  const hole = put(mine, new THREE.Mesh(new THREE.CircleGeometry(1, 28).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#0b0a12" })), [0, 7.985, 0], false);
  const waterTex2 = TEX.fall().clone(); waterTex2.repeat.set(1, 2); waterTex2.needsUpdate = true;
  const stream = put(mine, new THREE.Mesh(new THREE.CylinderGeometry(1, 1.15, 1, 16, 1, true).translate(0, -0.5, 0), lam("#fff", waterTex2)), [0, 8, 0], false);
  const minePipe = cyl(mine, 0.2, 0.2, 4, steel, [0, 10, 0], 8);
  const bit = put(minePipe, new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.5, 8).rotateX(Math.PI), lam("#6b7480")), [0, -2.2, 0]);
  const flood = box(mine, [69, 0.1, 69], lam("#fff", TEX.water().clone()), [0, 0, 0], false);
  const helmets = [0, 1, 2, 3].map(() => put(mine, new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), lam("#d9d2c4"))));
  mine.position.set(...MINE);
  void roofSlab; void bit;

  // ---- kitchen: a sink, a tap, a sugar cube on a saucer ----
  box(kitchen, [7, 5, 0.2], lam("#fff", TEX.tiles()), [0, 2.5, -1.3], false);
  box(kitchen, [7, 1.0, 1.5], lam("#fff", TEX.planks().clone()), [0, 0.5, -0.45]);
  box(kitchen, [7.1, 0.07, 1.6], lam("#e9e2d6"), [0, 1.03, -0.45]);
  box(kitchen, [1.2, 0.03, 0.9], lam("#aab2bb"), [0, 1.075, -0.25], false);
  cyl(kitchen, 0.04, 0.05, 0.62, steel, [0, 1.38, -0.78], 10);
  rod(kitchen, [0, 1.68, -0.78], [0, 1.68, -0.02], 0.038, steel, 10); cyl(kitchen, 0.045, 0.05, 0.1, steel, [0, 1.63, 0], 10);
  box(kitchen, [0.2, 0.05, 0.05], lam("#e5483b"), [0, 1.74, -0.78]);
  cyl(kitchen, 0.2, 0.14, 0.03, lam("#f6f2ea"), [0, 1.1, 0], 20);
  const tapStream = put(kitchen, new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.5, 8), lam("#9fd8f0")), [0, 1.35, 0], false);
  const cube = put(kitchen, new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.17, 0.17).translate(0, 0.085, 0), lam("#fff", painted("sugar", 128, 128, "#fbf7ef", dabs("#fbf7ef", 260, 5, 3, 0, 3, 0.07)))), [0, 1.115, 0]);
  const puddle = put(kitchen, new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.012, 20), lam("#cfeaf6")), [0, 1.118, 0], false);
  for (const [x, c] of [[-1.7, "#4c9a6a"], [1.9, "#e0a02f"]] as const) { cyl(kitchen, 0.14, 0.11, 0.3, lam(c), [x, 1.22, -0.6], 12); }
  kitchen.position.set(...KITCHEN);

  for (const o of [water, fall, canal, flood, stream, tapStream, hole]) o.layers.set(NOINK); // water carries no ink lines
  return { root, lake, mine, kitchen, cloudMat, water, radii, NR, NS, trees, slab, canal, canalTex, fall, fallTex, post, rig, pipe, floaters, hardhat, boat, fishRod, fishLine, bob, rope, head, wheel, plug, fg, hole, stream, streamTex: waterTex2, minePipe, flood, helmets, tapStream, cube, puddle };
}
