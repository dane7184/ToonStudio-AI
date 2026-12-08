// Our cartoon people, drawn in code with Canvas2D on a 600 x 1000 design card (soles at y = 975, head centre at
// y ~ 306, chin at y ~ 418: cardshade.ts lights the head and body zones by these heights).
// Proportions follow the measured targets: about 3.5 head-heights tall, legs 1.4 head-heights, bean head with
// h/w ~ 0.93, stick limbs ~ 0.055 of the head width, ink-dot hands, plum outline that is heavier below and right.
// The designs (faces, hair, hats, palettes) are this project's own.
export const INK = "#241726";
export const CARD_W = 600, CARD_H = 1000, SOLE_Y = 975;
const CX = 300, HEAD_Y = 306, HEAD_W = 238, LIMB = 13;

export type Hair = "none" | "tuft" | "bob" | "curls" | "cap" | "hardhat" | "helmet";
export type Look = { skin: string; shirt: string; hair: Hair; hairCol?: string; stripe?: string };
export const EXPRESSIONS = ["neutral", "smile", "grin", "laugh", "worried", "shock", "panic", "stern", "smug", "sad", "angry", "confused", "sleepy", "gulp"] as const;
export type Expr = (typeof EXPRESSIONS)[number];
export type Pose = {
  expr?: Expr;
  /** Eyelid, 0 open .. 1 shut. */
  blink?: number;
  /** Walk cycle 0..1; undefined = standing. */
  phase?: number;
  /** Arm angles in degrees from hanging straight down (positive = raised outward). [left, right] as seen on screen. */
  arms?: [number, number];
  /** Gaze -1 (screen left) .. 1 (screen right). */
  gaze?: number;
};

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2, rad = (d: number) => (d * Math.PI) / 180;

/** Filled shape with the plum outline: a shifted ink copy underneath makes the line heavier on the lower right. */
function blob(g: Ctx, path: () => void, fill: string, w = 7) {
  g.save(); g.translate(2.5, 4); g.beginPath(); path(); g.fillStyle = INK; g.strokeStyle = INK; g.lineWidth = w + 2; g.fill(); g.stroke(); g.restore();
  g.beginPath(); path(); g.fillStyle = fill; g.fill(); g.strokeStyle = INK; g.lineWidth = w; g.stroke();
}
function stick(g: Ctx, pts: [number, number][], w = LIMB) {
  g.beginPath(); g.moveTo(...pts[0]);
  if (pts.length === 3) g.quadraticCurveTo(pts[1][0] * 2 - (pts[0][0] + pts[2][0]) / 2, pts[1][1] * 2 - (pts[0][1] + pts[2][1]) / 2, ...pts[2]);
  else for (const p of pts.slice(1)) g.lineTo(...p);
  g.strokeStyle = INK; g.lineWidth = w; g.stroke();
}
const dot = (g: Ctx, x: number, y: number, r: number, c = INK) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = c; g.fill(); };

const headPath = (g: Ctx) => () => {
  const hw = HEAD_W / 2, top = HEAD_Y - 111, chin = HEAD_Y + 112;
  g.moveTo(CX, top);
  g.bezierCurveTo(CX + 66, top, CX + hw, HEAD_Y - 62, CX + hw, HEAD_Y - 2);
  g.bezierCurveTo(CX + hw, HEAD_Y + 58, CX + 54, chin, CX, chin);
  g.bezierCurveTo(CX - 54, chin, CX - hw, HEAD_Y + 58, CX - hw, HEAD_Y - 2);
  g.bezierCurveTo(CX - hw, HEAD_Y - 62, CX - 66, top, CX, top);
  g.closePath();
};
const torsoPath = (g: Ctx) => () => {
  const t = 404, b = 672, w = 84, wb = 72;
  g.moveTo(CX - w + 30, t); g.lineTo(CX + w - 30, t);
  g.bezierCurveTo(CX + w, t, CX + w + 4, t + 40, CX + w, t + 80);
  g.lineTo(CX + wb, b - 34);
  g.bezierCurveTo(CX + wb, b, CX + wb - 30, b, CX + wb - 34, b);
  g.lineTo(CX - wb + 34, b);
  g.bezierCurveTo(CX - wb + 30, b, CX - wb, b, CX - wb, b - 34);
  g.lineTo(CX - w, t + 80);
  g.bezierCurveTo(CX - w - 4, t + 40, CX - w, t, CX - w + 30, t);
  g.closePath();
};

function legs(g: Ctx, phase: number | undefined) {
  for (const s of [-1, 1]) {
    const lift = phase === undefined ? 0 : Math.max(0, Math.sin(TAU * phase + (s < 0 ? 0 : Math.PI)));
    const hip: [number, number] = [CX + s * 36, 660], foot: [number, number] = [CX + s * 40, SOLE_Y - 9 - 74 * lift];
    const knee: [number, number] = [CX + s * (38 + 30 * lift), (hip[1] + foot[1]) / 2];
    stick(g, [hip, knee, foot]);
    stick(g, [foot, [foot[0] + s * 30, foot[1] + 2 + 6 * lift]], LIMB + 3); // shoe
  }
}
function arm(g: Ctx, s: number, deg: number, swing: number) {
  const a = rad(deg + swing), sh: [number, number] = [CX + s * 80, 452], L = 100;
  const el: [number, number] = [sh[0] + s * Math.sin(a) * L, sh[1] + Math.cos(a) * L];
  const b = a + rad(deg > 60 ? 25 : 8); // raised arms bend a little more at the elbow
  const hand: [number, number] = [el[0] + s * Math.sin(b) * L, el[1] + Math.cos(b) * L];
  stick(g, [sh, el, hand]);
  dot(g, hand[0], hand[1], 12);
}

function hair(g: Ctx, look: Look) {
  const c = look.hairCol ?? "#4a3327", top = HEAD_Y - 111, hw = HEAD_W / 2;
  const dome = (y0: number, rise: number, inset = 0) => () => {
    g.moveTo(CX - hw - 4 + inset, y0);
    g.bezierCurveTo(CX - hw + inset, top - rise, CX + hw - inset, top - rise, CX + hw + 4 - inset, y0);
    g.closePath();
  };
  switch (look.hair) {
    case "tuft":
      for (const [dx, bend] of [[-22, -26], [2, 4], [24, 30]] as const) stick(g, [[CX + dx, top + 8], [CX + dx + bend * 0.4, top - 20], [CX + dx + bend, top - 38]], 9);
      break;
    case "bob":
      blob(g, () => { g.moveTo(CX - hw - 10, HEAD_Y + 46); g.bezierCurveTo(CX - hw - 24, top - 50, CX + hw + 24, top - 50, CX + hw + 10, HEAD_Y + 46); g.bezierCurveTo(CX + hw - 10, HEAD_Y - 40, CX + 30, top + 44, CX - 10, top + 52); g.bezierCurveTo(CX - 60, top + 58, CX - hw + 6, HEAD_Y - 30, CX - hw - 10, HEAD_Y + 46); g.closePath(); }, c);
      break;
    case "curls":
      for (const [dx, dy, r] of [[-92, 34, 34], [-58, -8, 38], [-10, -24, 40], [42, -18, 38], [86, 16, 34], [104, 56, 26], [-110, 70, 24]] as const) blob(g, () => g.arc(CX + dx, top + dy, r, 0, TAU), c, 6);
      break;
    case "cap":
      blob(g, dome(HEAD_Y - 50, 78), c);
      blob(g, () => { g.moveTo(CX - 30, HEAD_Y - 56); g.lineTo(CX + hw + 58, HEAD_Y - 50); g.quadraticCurveTo(CX + hw + 64, HEAD_Y - 30, CX + hw + 40, HEAD_Y - 30); g.lineTo(CX - 30, HEAD_Y - 38); g.closePath(); }, c, 6);
      break;
    case "hardhat":
      blob(g, dome(HEAD_Y - 44, 96), c);
      blob(g, () => g.roundRect(CX - hw - 26, HEAD_Y - 58, HEAD_W + 52, 24, 12), c, 6);
      stick(g, [[CX, top - 36], [CX, HEAD_Y - 60]], 7);
      break;
    case "helmet":
      blob(g, dome(HEAD_Y - 40, 90), c);
      blob(g, () => g.roundRect(CX - hw - 12, HEAD_Y - 54, HEAD_W + 24, 20, 10), c, 6);
      blob(g, () => g.arc(CX, top + 14, 25, 0, TAU), "#fff6c9", 6);
      break;
  }
}

type Face = { eye: "dot" | "wide" | "arc" | "low"; brow: [number, number, number]; mouth: "smile" | "grin" | "laugh" | "flat" | "frown" | "o" | "big-o" | "wavy" | "smirk" | "teeth"; sweat?: boolean };
const FACES: Record<Expr, Face> = {
  neutral: { eye: "dot", brow: [0, 0, 0], mouth: "flat" },
  smile: { eye: "dot", brow: [-4, 4, -2], mouth: "smile" },
  grin: { eye: "arc", brow: [-6, 6, -6], mouth: "grin" },
  laugh: { eye: "arc", brow: [-10, 10, -10], mouth: "laugh" },
  worried: { eye: "dot", brow: [-18, 18, -4], mouth: "wavy" },
  shock: { eye: "wide", brow: [-6, 6, -22], mouth: "big-o" },
  panic: { eye: "wide", brow: [-22, 22, -16], mouth: "teeth", sweat: true },
  stern: { eye: "low", brow: [14, -14, 8], mouth: "flat" },
  smug: { eye: "low", brow: [-10, -14, -4], mouth: "smirk" },
  sad: { eye: "dot", brow: [-22, 22, 0], mouth: "frown" },
  angry: { eye: "dot", brow: [24, -24, 10], mouth: "frown" },
  confused: { eye: "dot", brow: [-16, -6, -12], mouth: "o" },
  sleepy: { eye: "low", brow: [-6, 6, 4], mouth: "o" },
  gulp: { eye: "wide", brow: [-14, 14, -10], mouth: "wavy", sweat: true },
};

function face(g: Ctx, pose: Pose) {
  const f = FACES[pose.expr ?? "neutral"], lid = Math.min(1, Math.max(0, pose.blink ?? 0)), gz = (pose.gaze ?? 0) * 9;
  const ey = HEAD_Y + 2, ex = 31;
  for (const s of [-1, 1]) {
    const x = CX + s * ex + gz;
    if (f.eye === "arc" || lid > 0.75) {
      g.beginPath();
      if (f.eye === "arc") g.arc(x, ey + 8, 15, Math.PI * 1.15, Math.PI * 1.85); else { g.moveTo(x - 14, ey + 2); g.quadraticCurveTo(x, ey + 9, x + 14, ey + 2); }
      g.strokeStyle = INK; g.lineWidth = 7; g.stroke();
    } else if (f.eye === "wide") {
      blob(g, () => g.ellipse(x, ey, 23, 25 * (1 - lid * 0.8), 0, 0, TAU), "#ffffff", 5);
      dot(g, x + gz * 0.6, ey + 2, 8);
    } else {
      const ry = (f.eye === "low" ? 9 : 15) * (1 - lid * 0.85);
      g.beginPath(); g.ellipse(x, ey + (f.eye === "low" ? 4 : 0), 10, Math.max(2.5, ry), 0, 0, TAU); g.fillStyle = INK; g.fill();
      if (f.eye === "low") stick(g, [[x - 17, ey - 7], [x + 17, ey - 7]], 6); // heavy lid
    }
    const a = rad(s < 0 ? f.brow[0] : f.brow[1]), by = ey - 44 + f.brow[2], bl = 19;
    stick(g, [[x - Math.cos(a) * bl, by - Math.sin(a) * bl], [x + Math.cos(a) * bl, by + Math.sin(a) * bl]], 7);
  }
  const my = HEAD_Y + 58, mx = CX + gz * 0.5;
  g.strokeStyle = INK; g.lineWidth = 7; g.beginPath();
  switch (f.mouth) {
    case "flat": g.moveTo(mx - 20, my); g.lineTo(mx + 20, my); g.stroke(); break;
    case "smile": g.moveTo(mx - 26, my - 6); g.quadraticCurveTo(mx, my + 20, mx + 26, my - 6); g.stroke(); break;
    case "frown": g.moveTo(mx - 24, my + 10); g.quadraticCurveTo(mx, my - 14, mx + 24, my + 10); g.stroke(); break;
    case "smirk": g.moveTo(mx - 20, my + 2); g.quadraticCurveTo(mx + 6, my + 8, mx + 28, my - 12); g.stroke(); break;
    case "wavy": g.moveTo(mx - 28, my); g.bezierCurveTo(mx - 14, my - 14, mx - 6, my + 14, mx + 4, my); g.bezierCurveTo(mx + 12, my - 12, mx + 20, my + 10, mx + 28, my); g.stroke(); break;
    case "o": blob(g, () => g.ellipse(mx, my + 2, 10, 13, 0, 0, TAU), "#5b1e2f", 5); break;
    case "big-o": blob(g, () => g.ellipse(mx, my + 10, 20, 28, 0, 0, TAU), "#5b1e2f", 6); break;
    case "grin": case "laugh": {
      const h = f.mouth === "laugh" ? 44 : 26, w = f.mouth === "laugh" ? 40 : 34;
      blob(g, () => { g.moveTo(mx - w, my - 8); g.lineTo(mx + w, my - 8); g.quadraticCurveTo(mx + w - 4, my - 8 + h, mx, my - 8 + h); g.quadraticCurveTo(mx - w + 4, my - 8 + h, mx - w, my - 8); g.closePath(); }, f.mouth === "laugh" ? "#5b1e2f" : "#ffffff", 6);
      if (f.mouth === "laugh") { g.beginPath(); g.ellipse(mx, my + h - 16, 18, 9, 0, 0, TAU); g.fillStyle = "#ee7186"; g.fill(); }
      break;
    }
    case "teeth":
      blob(g, () => g.roundRect(mx - 32, my - 10, 64, 30, 8), "#ffffff", 6);
      for (const dx of [-11, 11]) stick(g, [[mx + dx, my - 9], [mx + dx, my + 19]], 3);
      break;
  }
  if (f.sweat) blob(g, () => { g.moveTo(CX + 96, HEAD_Y - 64); g.quadraticCurveTo(CX + 116, HEAD_Y - 30, CX + 96, HEAD_Y - 24); g.quadraticCurveTo(CX + 78, HEAD_Y - 30, CX + 96, HEAD_Y - 64); g.closePath(); }, "#9fd8ff", 5);
}

/** Draw one person, front view, onto a context already scaled to the 600 x 1000 design space. */
export function drawPerson(g: Ctx, look: Look, pose: Pose = {}) {
  g.lineCap = "round"; g.lineJoin = "round";
  const swing = pose.phase === undefined ? 0 : Math.sin(TAU * pose.phase) * 16, arms = pose.arms ?? [6, 6];
  legs(g, pose.phase);
  blob(g, torsoPath(g), look.shirt);
  if (look.stripe) { g.save(); g.beginPath(); torsoPath(g)(); g.clip(); g.fillStyle = look.stripe; g.fillRect(CX - 100, 520, 200, 34); g.restore(); g.beginPath(); torsoPath(g)(); g.strokeStyle = INK; g.lineWidth = 7; g.stroke(); }
  arm(g, -1, arms[0], swing); arm(g, 1, arms[1], -swing);
  if (look.hair === "bob" || look.hair === "curls") hair(g, look); // hair behind the face
  blob(g, headPath(g), look.skin);
  if (look.hair !== "bob" && look.hair !== "curls") hair(g, look);
  face(g, pose);
}
