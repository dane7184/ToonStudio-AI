// Per-frame posing of the lake short: reads the story clock (story.ts) and moves the set (build.ts) and the cast.
// update(id, f) is a pure function of the shot and the frame.
import * as THREE from "three";
import { Cast, lidAt, walk } from "../../engine/cast";
import { INK, type Expr, type Look } from "../../engine/toon";
import type { Show, ShowScene, V3 } from "../../engine/types";
import { buildSet, setRod } from "./build";
import {
  BOAT, CAMS, CANAL_BOAT, END, FLASH_AT, FLOATERS, FPS, GY, HEAD, KITCHEN, LAKE_R, MINE, SHORE, SHOTS, TOTAL, T_STORY, W, WE,
  camAt, cubeAt, dofAt, floater, landAt, layersAt, lin, mineAt, popAt, smooth, stateAt, waterY, type State,
} from "./story";

// ---------------- cast ----------------
const SKIN = ["#f6cfa6", "#c98f62", "#8d5a3b", "#f2d6b8", "#e0aa7c", "#b9784c", "#f0c090"];
const CREW: Look[] = SKIN.map((skin, i) => ({ skin, shirt: ["#d4483b", "#e0782f", "#d4483b", "#c9433a", "#e0782f", "#d4483b", "#b8402f"][i], hair: "hardhat", hairCol: i === 0 ? "#f4f0e6" : "#f2b632", stripe: "#f4e9d0" }));
const MINERS: Look[] = SKIN.map((skin, i) => ({ skin, shirt: ["#6b7480", "#5a6b7a", "#7a7468", "#6b7480", "#586470", "#7d7466", "#6b7480"][i], hair: "helmet", hairCol: "#d9d2c4" }));
const FISHER: Look = { skin: "#e0aa7c", shirt: "#4c9a6a", hair: "cap", hairCol: "#2f6f8f" };
const COOK: Look = { skin: "#f2d6b8", shirt: "#7d5aa6", hair: "bob", hairCol: "#a4532a" };

// ---------------- effect drawings ----------------
type G = CanvasRenderingContext2D;
const splash = (g: G) => {
  g.lineJoin = "round"; g.translate(128, 150);
  g.beginPath();
  for (let i = 0; i <= 14; i++) { const a = Math.PI + (i / 14) * Math.PI, r = i % 2 ? 60 : 118 + (i % 4) * 8; g.lineTo(Math.cos(a) * r, Math.sin(a) * r * 1.05); }
  g.closePath(); g.fillStyle = "#e8f7ff"; g.fill(); g.strokeStyle = INK; g.lineWidth = 7; g.stroke();
  g.beginPath(); g.ellipse(0, 0, 70, 16, 0, 0, 7); g.fillStyle = "#8fd4ee"; g.fill(); g.stroke();
};
const bubbles = (g: G) => { for (const [x, y, r] of [[60, 150, 26], [120, 110, 18], [150, 170, 30], [200, 120, 22], [100, 60, 12], [180, 60, 15]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = "#dff3fc"; g.fill(); g.strokeStyle = INK; g.lineWidth = 6; g.stroke(); } };
const mist = (g: G) => { const r = g.createRadialGradient(128, 128, 6, 128, 128, 124); r.addColorStop(0, "rgba(255,255,255,0.95)"); r.addColorStop(0.6, "rgba(240,250,255,0.5)"); r.addColorStop(1, "rgba(240,250,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 256, 256); };
const crab = (g: G) => {
  g.lineCap = g.lineJoin = "round"; g.strokeStyle = INK; g.lineWidth = 8;
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(128 + s * 50, 150 + i * 14); g.lineTo(128 + s * (92 + i * 6), 176 + i * 20); g.stroke(); }
    g.beginPath(); g.moveTo(128 + s * 46, 120); g.quadraticCurveTo(128 + s * 90, 96, 128 + s * 84, 62); g.stroke();
    g.beginPath(); g.arc(128 + s * 84, 46, 24, 0, 7); g.fillStyle = "#e8552e"; g.fill(); g.stroke();
    g.beginPath(); g.moveTo(128 + s * 84, 46); g.lineTo(128 + s * 84, 22); g.stroke();
    g.beginPath(); g.moveTo(128 + s * 18, 100); g.lineTo(128 + s * 22, 70); g.stroke();
    g.beginPath(); g.arc(128 + s * 22, 64, 9, 0, 7); g.fillStyle = "#fff"; g.fill(); g.stroke(); g.beginPath(); g.arc(128 + s * 22, 64, 3, 0, 7); g.fillStyle = INK; g.fill();
  }
  g.beginPath(); g.ellipse(128, 140, 62, 44, 0, 0, 7); g.fillStyle = "#e8552e"; g.fill(); g.stroke();
  g.beginPath(); g.moveTo(108, 152); g.quadraticCurveTo(128, 142, 148, 152); g.stroke();
};

const A = new THREE.Vector3(), B = new THREE.Vector3();
const off = (o: V3, x: number, y: number, z: number) => ({ x: o[0] + x, y: o[1] + y, z: o[2] + z });

function create(): ShowScene {
  const set = buildSet(), cast = new Cast(set.root);
  const wpos = set.water.geometry.getAttribute("position") as THREE.BufferAttribute, wuv = set.water.geometry.getAttribute("uv") as THREE.BufferAttribute, wcol = set.water.geometry.getAttribute("color") as THREE.BufferAttribute;

  // sight lines: a tree or house standing between a shot's camera and its target is hidden for that shot
  const hidden = new Map<number, Set<THREE.Object3D>>();
  const cullable: THREE.Object3D[] = [];
  set.lake.traverse((o) => { if (o.userData.cull) cullable.push(o); });
  for (const s of SHOTS) {
    const h = new Set<THREE.Object3D>();
    for (let f = s.a; f < s.b; f += 4) {
      const c = camAt(s.id, f), dx = c.look[0] - c.pos[0], dz = c.look[2] - c.pos[2], len2 = dx * dx + dz * dz || 1;
      for (const o of cullable) {
        const px = o.position.x - c.pos[0], pz = o.position.z - c.pos[2], u = (px * dx + pz * dz) / len2;
        const d = Math.hypot(px - dx * Math.max(0, Math.min(1, u)), pz - dz * Math.max(0, Math.min(1, u)));
        if ((u > -0.02 && u < 0.97 && d < 4.2) || Math.hypot(px, pz) < 34) h.add(o);
      }
    }
    hidden.set(s.id, h);
  }

  function poseWater(s: State) {
    const { radii, NR, NS } = set, twist = s.whirl * 2.6;
    for (let i = 0; i <= NR; i++) {
      const r = radii[i], y = waterY(r, s), dip = (s.whirl * 15) / (1 + (r / 9) ** 2), shade = 1 - 0.55 * Math.min(1, dip / 11);
      for (let j = 0; j <= NS; j++) {
        const th = (j / NS) * Math.PI * 2, k = i * (NS + 1) + j;
        wpos.setXYZ(k, Math.cos(th) * r, y, Math.sin(th) * r);
        wuv.setXY(k, (j / NS) * 10 + twist * Math.log(1 + r / 9), r / 13);
        wcol.setXYZ(k, shade, shade, Math.min(1, shade + 0.08));
      }
    }
    wpos.needsUpdate = wuv.needsUpdate = wcol.needsUpdate = true;
    set.water.geometry.computeVertexNormals();
    set.water.rotation.y = -s.spin;
  }

  const fisher = (f: number, at: V3, expr: Expr, arms: [number, number]) => cast.person(FISHER, { expr, blink: lidAt(f, 5), arms }, { ...off(at, -0.3, 0.12, 0), scale: 0.92, noBlob: true });
  function poseRod(base: V3, bend: number, lineEnd: V3) {
    const tip: V3 = [base[0] + 1.25, base[1] + 2.25 - bend, base[2] + 0.3];
    setRod(set.fishRod, A.set(base[0] + 0.35 - set.boat.position.x, base[1] + 1.05 - set.boat.position.y, base[2] + 0.12 - set.boat.position.z), B.set(tip[0] - set.boat.position.x, tip[1] - set.boat.position.y, tip[2] - set.boat.position.z));
    setRod(set.fishLine, A.copy(B), B.set(lineEnd[0] - set.boat.position.x, lineEnd[1] - set.boat.position.y, lineEnd[2] - set.boat.position.z));
    set.bob.position.copy(B);
  }

  return {
    root: set.root,
    update(id, f, cam) {
      const s = stateAt(id, f), shot = SHOTS[id - 1], inMine = [10, 12, 13, 15].includes(id), inKitchen = id === 14, t = f / FPS;
      const tint: [number, number, number] = shot.light === "golden" ? [1, 0.82, 0.66] : [1, 1, 1];
      set.lake.visible = !inMine && !inKitchen; set.mine.visible = inMine; set.kitchen.visible = inKitchen;
      cast.begin(cam);
      set.cloudMat.color.setRGB(...(shot.light === "golden" ? [1.25, 0.86, 0.66] : [1.12, 1.12, 1.14]) as [number, number, number]);
      for (const o of cullable) o.visible = !hidden.get(id)!.has(o);
      for (const e of set.fg) e.obj.visible = e.shot === id;

      if (set.lake.visible) {
        poseWater(s);
        // rig
        set.rig.visible = s.rig;
        set.rig.rotation.z = s.tilt; set.rig.position.set(s.hook ? 1.5 : 0, -3 - s.sink, 0);
        set.pipe.position.y = 10 + (f < T_STORY.stuck && id === 3 ? 0.25 * Math.sin(f * 0.5) : 0);
        // tugboat and barges
        for (let i = 0; i < FLOATERS; i++) {
          const o = set.floaters[i], p = floater(i, f, s);
          if (s.after) {
            const k = id === 18 && i >= 1 && i <= 9 ? popAt(i - 1, f) : id === 19 && i >= 1 && i <= 9 ? 1 : -1;
            o.visible = k > 0;
            if (o.visible) { const th = i * 0.7 + 0.4, r = 7 + i * 2.3; o.position.set(Math.cos(th) * r - 2, (k - 1) * 2.2 + 0.05 * Math.sin(t * 2 + i), Math.sin(th) * r); o.rotation.set(0.05 * Math.sin(t * 1.7 + i), th * 3, (k - 1) * 0.5); }
            continue;
          }
          o.visible = !!p;
          if (!p) continue;
          const th = p.th - s.spin * (s.hook ? 0 : 0.35);
          o.position.set(Math.cos(th) * p.r, waterY(p.r, s) + 0.1, Math.sin(th) * p.r);
          o.rotation.set(0, -th + Math.PI / 2, 0); o.rotateX(-Math.min(1.1, p.k * p.k * 1.2 + (s.whirl * 9) / (9 + p.r)) * 0.6); o.scale.setScalar(1 - 0.55 * Math.max(0, p.k - 0.75) * 4);
        }
        // the slab of shore
        const land = landAt(f, s), la = -1.97;
        set.slab.visible = land < 0.995;
        set.slab.position.set(Math.cos(la) * (LAKE_R + 15 - land * 96), GY - land * land * 26, Math.sin(la) * (LAKE_R + 15 - land * 96));
        set.slab.rotation.set(0, -la + Math.PI / 2, 0); set.slab.rotateX(land * 0.75);
        // canal and waterfall: the canal flows out to sea until the lake drops, then back in
        const back = s.level < -1 && !s.after;
        set.canalTex.offset.x = (back ? 1 : -0.25) * t * 0.55;
        const drop = Math.max(0, GY - s.level - 0.3);
        set.fall.visible = back && drop > 1; set.fall.scale.set(1, drop, 1); set.fallTex.offset.y = t * 1.4; set.fallTex.repeat.set(1, Math.max(1, drop / 14));
        if (set.fall.visible && id === 9) for (let i = 0; i < 5; i++) cast.card("mist", 256, 256, mist, { x: LAKE_R - 4 - (i % 2) * 3, y: s.level + 3 + (i % 3) * 2 + Math.sin(t * 3 + i), z: -5 + i * 2.5, w: 11, h: 9, soft: true, opacity: 0.75 });
        set.plug.visible = id === 19; set.plug.position.set(END[0], END[1], END[2] + 0.7); set.plug.rotation.y = 0.5;
        set.wheel.rotation.z = t * 2.4;

        // floating hard hat and bubbles where the rig went down
        const gone = id === 6 && f > T_STORY.vanish + 22;
        set.hardhat.visible = gone;
        if (gone) { set.hardhat.position.set(1.6, waterY(2, s) + 0.02 + 0.04 * Math.sin(t * 5), 2.2); set.hardhat.rotation.z = 0.25 * Math.sin(t * 3); cast.card("bubbles", 256, 256, bubbles, { x: -0.6, y: 0.5 + 0.1 * Math.sin(t * 7), z: 0.8, w: 2.6, h: 2.6 }); }
        if (id === 6 && f >= T_STORY.vanish - 2 && f < T_STORY.vanish + 26) { const u = (f - T_STORY.vanish + 2) / 28; cast.card("splash", 256, 256, splash, { x: 3, y: 2 + 5 * Math.sin(u * Math.PI), z: 3, w: 16 * (0.6 + u), h: 12 * (0.6 + u) * (1 - u * 0.5) }); }

        // the fisherman's boat
        const boatShot = id === 2 || id === 16 || id === 17 || id === 9;
        set.boat.visible = boatShot; set.rope.visible = set.post.visible = id === 9;
        if (id === 9) {
          const taut = W("backwards"), drift = Math.min(0.03 * (f - shot.a), 0.03 * (taut - shot.a)) + (f >= taut ? 0.12 * Math.exp(-(f - taut) / 5) * Math.cos((f - taut) * 1.1) : 0);
          const bx = CANAL_BOAT[0] - drift + 1.3, by = GY + 0.08;
          set.boat.position.set(bx, by, 0.6); set.boat.rotation.set(0.02 * Math.sin(t * 6), 0, 0.03 * Math.sin(t * 5));
          const row = Math.sin(f * 0.55) * 38;
          fisher(f, [bx, by, 0.6], f < W("starts", 3) ? "confused" : f < taut ? "panic" : "gulp", f < taut ? [80 + row, 80 - row] : [150, 150]);
          setRod(set.rope, A.set(bx - 1.5, by + 0.5, 0.2), B.set(205, GY + 1.7, -7.6));
          set.fishRod.visible = set.fishLine.visible = set.bob.visible = false;
        } else if (boatShot) {
          const by = 0.02 + 0.03 * Math.sin(t * 1.6);
          set.boat.position.set(BOAT[0], by, BOAT[2]); set.boat.rotation.set(0.015 * Math.sin(t * 1.3), 0.2, 0.02 * Math.sin(t * 1.1));
          set.fishRod.visible = set.fishLine.visible = set.bob.visible = true;
          const bite = id === 17 ? W("is", 3) : 1e9, up = id === 17 ? W("and", 8) - 2 : 1e9;
          const pull = f >= bite && f < up ? 0.5 + 0.2 * Math.sin(f * 1.3) : 0, rise = smooth((f - up) / 9);
          const end: V3 = [BOAT[0] + 1.25, f >= up ? 0.25 + rise * 1.3 : 0.03 - pull * 0.2, BOAT[2] + 0.3];
          poseRod([BOAT[0], by, BOAT[2]], pull * 0.7 - rise * 0.2, end);
          set.bob.visible = f < up;
          if (id === 17 && f >= up) cast.card("crab", 256, 256, crab, { x: end[0], y: end[1] - 0.2, z: end[2], w: 0.75, h: 0.75, tint, spin: 0.25 * Math.sin((f - up) * 0.6) * Math.exp(-(f - up) / 14) });
          fisher(f, [BOAT[0], by, BOAT[2]], id === 2 ? (f < W("barely") ? "sleepy" : "smile") : f < bite ? "smile" : f < up ? "worried" : f < up + 10 ? "shock" : "confused", pull || f >= up ? [20, 78] : [10, 62]);
        }

        // crew on the rig
        if (id === 3 || id === 4) {
          const stuck = f >= T_STORY.stuck, c = Math.cos(s.tilt), sn = Math.sin(s.tilt);
          ([[-0.75, 4.3], [0.5, 4.8], [1.65, 4.2]] as const).forEach(([x, z], i) => {
            const y = 4.0, shake = id === 4 ? 0.04 * Math.sin(f * 1.7 + i * 2) : 0;
            cast.person(CREW[i], { expr: id === 4 ? (i === 1 ? "panic" : "shock") : stuck ? (i === 0 ? "confused" : "shock") : i === 2 ? "smug" : "neutral", blink: lidAt(f, i + 10), arms: id === 4 ? [140 + 20 * Math.sin(f * 0.9 + i), 140 - 20 * Math.sin(f * 0.9 + i)] : stuck ? [30, 30] : i === 0 ? [6, 70] : [6, 6], gaze: i === 0 ? 0.6 : -0.5 },
              { x: x * c - (y + 3) * sn + shake, y: -3 + x * sn + (y + 3) * c, z, lean: (-s.tilt * 180) / Math.PI, noBlob: id === 4 });
          });
        }
        // seven men run for shore, then turn and stare
        if (id === 5) {
          const stop = W("turn"), run = Math.min(f, stop) - shot.a;
          CREW.forEach((look, i) => {
            const d = run * 0.135, w = walk(d + i * 0.31, 0.8), going = f < stop, lane = (i - 3) * 0.78, back = ((i * 3) % 7) * 0.42;
            cast.person(look, { expr: going ? (i % 2 ? "panic" : "gulp") : i % 3 === 0 ? "shock" : "gulp", blink: lidAt(f, i + 20), phase: going ? w.phase : undefined, arms: going ? [40, 40] : i === 3 ? [100, 6] : [8, 8], gaze: going ? 0 : lane > 0 ? -0.6 : 0.6 },
              { ...off(SHORE, lane, going ? w.bob : 0, -3.4 - back + d), lean: going ? 5 * (i % 2 ? 1 : -1) * 0.4 : 0 });
          });
        }
        // 55 miners come out
        if (id === 11) {
          for (let i = 0; i < 55; i++) {
            const col = i % 11, row = Math.floor(i / 11), d = (f - shot.a) * 0.07, w = walk(d + (i % 3) * 0.4, 0.8);
            cast.person(MINERS[(i * 3 + row) % 7], { expr: (["grin", "smile", "gulp", "laugh", "smile"] as Expr[])[(i + row) % 5], blink: lidAt(f, 30 + (i % 6)), phase: w.phase, arms: i % 9 === 0 ? [150, 150] : [20, 20] },
              { ...off(HEAD, (col - 5) * 0.86 + (row % 2) * 0.4, w.bob, 3.4 - row * 1.25 + d + ((i * 7) % 5) * 0.12), lean: 2 });
          }
        }
        // who pulled the plug: the oil man and the mine man blame each other
        if (id === 19) {
          const beat = Math.floor((f - shot.a) / 14) % 2, down = f >= W("who") - 4;
          cast.person(CREW[0], { expr: down ? "confused" : beat ? "angry" : "stern", blink: lidAt(f, 41), arms: down ? [6, 6] : [6, 92 + 8 * Math.sin(f * 0.8)], gaze: down ? 0.4 : 0.9 }, off(END, -1.05, 0, 0));
          cast.person(MINERS[1], { expr: down ? "gulp" : beat ? "stern" : "angry", blink: lidAt(f, 42), arms: down ? [6, 6] : [92 - 8 * Math.sin(f * 0.8), 6], gaze: down ? -0.4 : -0.9 }, off(END, 1.05, 0, 0));
        }
        // nine barges come back up
        if (id === 18) for (let i = 0; i < 9; i++) { const t0 = W("popped") - 6 + i * 6, u = (f - t0) / 16; if (u >= 0 && u < 1) { const o = set.floaters[i + 1]; cast.card("splash", 256, 256, splash, { x: o.position.x, y: 1 + 3 * Math.sin(u * Math.PI), z: o.position.z, w: 17 * (0.5 + u), h: 11 * (1 - u * 0.6), tint }); } }
      }

      if (inMine) {
        const mn = mineAt(id, f), M = MINE;
        set.hole.scale.setScalar(mn.hole); set.hole.visible = id !== 10 || f >= W("roof") - 1;
        set.stream.visible = mn.stream > 0; set.stream.scale.set(mn.stream, 8 - mn.water, mn.stream); set.streamTex.offset.y = t * 2.2;
        set.minePipe.visible = id === 10; set.minePipe.position.y = 10.2 - mn.pipe;
        set.flood.visible = mn.water > 0.02; set.flood.position.y = mn.water;
        set.helmets.forEach((h, i) => { h.visible = id === 12; h.position.set(-4 + i * 2.6 + Math.sin(t + i), mn.water + 0.03 + 0.05 * Math.sin(t * 4 + i), 3 - i * 1.4 + Math.cos(t * 0.8 + i)); h.rotation.z = 0.3 * Math.sin(t * 2 + i); });
        if (mn.stream > 0) cast.card("splash", 256, 256, splash, { x: M[0], y: mn.water + 0.5 * Math.max(0.5, mn.stream) + 0.1, z: M[2] + 0.3, w: 1.6 + mn.stream * 2.6, h: 0.9 + mn.stream * 1.5, spin: 0.04 * Math.sin(f * 2) });
        if (id === 13) cast.person(MINERS[2], { expr: f < W("shouldn't") ? "confused" : "smug", blink: lidAt(f, 55), arms: [6, 118], gaze: -0.3 }, off(M, 0.75, 0, 0.6));
        if (id === 10) {
          const see = f >= W("drilled") + 6;
          ([[-0.95, 0.6, 0], [0.2, 1.6, 1], [1.25, 0.7, 2], [-0.4, -1.4, 3], [2.3, -2.4, 4]] as const).forEach(([x, z, i]) =>
            cast.person(MINERS[i], { expr: see ? (i % 2 ? "shock" : "gulp") : i === 1 ? "smile" : "neutral", blink: lidAt(f, 50 + i), arms: see ? [20, 20] : i % 2 ? [6, 60 + 30 * Math.sin(f * 0.4 + i)] : [6, 6], gaze: x > 0 ? -0.5 : 0.5 }, off(M, x, 0, z)));
        }
      }

      if (inKitchen) {
        const k = cubeAt(f), K = KITCHEN, wet = f >= W("tap") - 4;
        set.cube.scale.set(0.35 + 0.65 * k, k, 0.35 + 0.65 * k); set.cube.rotation.y = 0.5;
        set.tapStream.visible = wet; set.puddle.visible = wet; set.puddle.scale.set(0.3 + (1 - k) * 0.9, 1, 0.3 + (1 - k) * 0.9);
        cast.person(COOK, { expr: f < W("tap") ? "smile" : f < W("eats") ? "confused" : "shock", blink: lidAt(f, 60), arms: [6, 6], gaze: 0.7 }, off(K, -0.8, 0.22, -1.0));
      }
      cast.end();
    },
  };
}

export const lake: Show = { id: "Lake", fps: FPS, total: TOTAL, shots: SHOTS, flashAt: FLASH_AT, layersAt, camAt, dofAt, create };
void CAMS; void WE; void lin;
