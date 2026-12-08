// Look-development set: a neutral street used to tune the engine (sky, light, ink, lens, grade) and to take
// before/after stills. It tells no story. Shot 1 is day, shot 2 the same view at golden hour, shot 3 a close view
// with depth of field.
import * as THREE from "three";
import { twoTone } from "../../engine/shade";
import { Cast, lidAt, walk } from "../../engine/cast";
import { EXPRESSIONS, type Look } from "../../engine/toon";
import type { Cam, Show, ShowScene, V3 } from "../../engine/types";

/** Test cast: one of each hair and hat, on our skin and shirt palettes. */
const PEOPLE: Look[] = [
  { skin: "#f6cfa6", shirt: "#d4483b", hair: "hardhat", hairCol: "#f2b632", stripe: "#f4e9d0" },
  { skin: "#c98f62", shirt: "#3f6fc4", hair: "tuft", hairCol: "#2b2030" },
  { skin: "#8d5a3b", shirt: "#e0a02f", hair: "curls", hairCol: "#2b2030" },
  { skin: "#f2d6b8", shirt: "#4c9a6a", hair: "bob", hairCol: "#a4532a" },
  { skin: "#e0aa7c", shirt: "#7d5aa6", hair: "cap", hairCol: "#2f6f8f" },
  { skin: "#f6cfa6", shirt: "#6b7480", hair: "helmet", hairCol: "#d9d2c4" },
  { skin: "#b9784c", shirt: "#d9d2c4", hair: "none" },
];

const mat = (c: string) => twoTone(new THREE.MeshLambertMaterial({ color: c }));
function add(parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, p: V3, ry = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(...p); o.rotation.y = ry; o.castShadow = true; o.receiveShadow = true;
  parent.add(o);
  return o;
}

const WALLS = ["#b9654a", "#e6d7b4", "#c99a4b", "#c4775a", "#d9c7a3", "#a9705c"];
const ROOFS = ["#5d5a6b", "#7a4a3c", "#4f5b66"];

function house(parent: THREE.Object3D, x: number, z: number, i: number) {
  const w = 6 + (i % 3), h = [7, 8.4, 9.8][i % 3], d = 7;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  add(g, new THREE.BoxGeometry(w, h, d), mat(WALLS[i % WALLS.length]), [0, h / 2, 0]);
  add(g, new THREE.BoxGeometry(w + 0.3, 0.5, d + 0.3), mat("#8d8478"), [0, 0.25, 0]);
  const roof = add(g, new THREE.CylinderGeometry(0.01, (w + 0.8) / Math.SQRT2, 2.6, 4, 1), mat(ROOFS[i % ROOFS.length]), [0, h + 1.3, 0], Math.PI / 4);
  roof.scale.z = (d + 0.8) / (w + 0.8);
  add(g, new THREE.BoxGeometry(0.9, 2.2, 0.9), mat("#8a5a48"), [w * 0.25, h + 2.2, 0]);
  const side = x < 0 ? 1 : -1; // door and windows face the street
  add(g, new THREE.BoxGeometry(0.12, 2.3, 1.2), mat("#4a3327"), [side * (w / 2 + 0.03), 1.15, 0]);
  for (const zz of [-2.1, 2.1]) for (const yy of [1.9, h - 2.2]) add(g, new THREE.BoxGeometry(0.1, 1.5, 1.1), mat("#33435e"), [side * (w / 2 + 0.03), yy, zz]);
  parent.add(g);
}

function tree(parent: THREE.Object3D, x: number, z: number, s: number) {
  add(parent, new THREE.CylinderGeometry(0.16 * s, 0.24 * s, 2.2 * s, 7), mat("#6b4a35"), [x, 1.1 * s, z]);
  add(parent, new THREE.IcosahedronGeometry(1.5 * s, 1), mat("#4f9a45"), [x, 3.1 * s, z]);
  add(parent, new THREE.IcosahedronGeometry(1.0 * s, 1), mat("#5cab4c"), [x + 0.7 * s, 3.9 * s, z + 0.3 * s]);
}

function create(): ShowScene {
  const root = new THREE.Group();
  const ground = add(root, new THREE.PlaneGeometry(1200, 1200), mat("#6fae55"), [0, 0, 0]);
  ground.rotation.x = -Math.PI / 2; ground.castShadow = false;
  const road = add(root, new THREE.BoxGeometry(7, 0.06, 400), mat("#b9ad9c"), [0, 0.03, -150]);
  road.castShadow = false;
  for (const sx of [-1, 1]) add(root, new THREE.BoxGeometry(1.6, 0.16, 400), mat("#d8cfbf"), [sx * 4.3, 0.08, -150]).castShadow = false;
  for (let i = 0; i < 12; i++) {
    house(root, -10.5, -6 - i * 11, i);
    house(root, 10.5, -11 - i * 11, i + 2);
    tree(root, i % 2 ? -5.6 : 5.6, -2 - i * 9, 0.9 + (i % 3) * 0.15);
  }
  const cast = new Cast(root);
  return {
    root,
    update(id, f, cam) {
      cast.begin(cam);
      if (id <= 3) {
        cast.person(PEOPLE[0], { expr: "worried", blink: lidAt(f, 1), arms: [6, 120] }, { x: -0.7, y: 0, z: -3 });
        cast.person(PEOPLE[1], { expr: "smug", blink: lidAt(f, 2) }, { x: 0.8, y: 0, z: -4.2 });
        cast.person(PEOPLE[3], { expr: "shock", blink: lidAt(f, 3), arms: [70, 70] }, { x: 2.0, y: 0, z: -2.6 });
      } else if (id === 4) {
        // expression sheet: 14 faces in two rows
        EXPRESSIONS.forEach((expr, i) => cast.person(PEOPLE[i % PEOPLE.length], { expr }, { x: ((i % 5) - 2) * 1.3, y: 4.4 - Math.floor(i / 5) * 2.2, z: -40 }));
      } else {
        // walk strip: eight phases of one cycle, with the bob and lean the walk uses
        for (let i = 0; i < 8; i++) { const w = walk(i * 0.2); cast.person(PEOPLE[i % 2], { expr: "smile", phase: w.phase }, { x: ((i % 4) - 1.5) * 1.3, y: w.bob + (i < 4 ? 2.3 : 0), z: -40, lean: w.lean }); }
      }
      cast.end();
    },
  };
}

const SHOTS = [
  { id: 1, a: 0, b: 60, light: "day" as const },
  { id: 2, a: 60, b: 120, light: "golden" as const },
  { id: 3, a: 120, b: 180, light: "day" as const },
  { id: 4, a: 180, b: 183, light: "day" as const },
  { id: 5, a: 183, b: 186, light: "day" as const },
];
const lerp = (a: V3, b: V3, u: number): V3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
function camAt(id: number, f: number): Cam {
  const s = SHOTS[id - 1], u = (f - s.a) / (s.b - s.a);
  if (id >= 4) return { pos: [0, 3.2, -26.5], look: [0, 3.2, -40], fov: 40, roll: 0 };
  if (id === 3) return { pos: lerp([1.6, 1.35, 0.6], [1.45, 1.33, 0.3], u), look: [-0.4, 0.95, -3.2], fov: 34, roll: 0 };
  return { pos: lerp([2.2, 2.4, 9], [2.1, 2.35, 8.4], u), look: [0, 2.6, -14], fov: 40, roll: 0 };
}

export const lookdev: Show = {
  id: "Lookdev",
  fps: 30,
  total: 186,
  shots: SHOTS,
  layersAt: (f) => [{ id: SHOTS.find((s) => f >= s.a && f < s.b)?.id ?? 5, alpha: 1 }],
  camAt,
  dofAt: (f) => (f >= 120 && f < 180 ? { cInf: 13, focus: [-0.7, 1.3, -3] } : { cInf: 0 }),
  create,
};
