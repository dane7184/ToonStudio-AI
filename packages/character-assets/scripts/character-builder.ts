/**
 * Authoring tool for the built-in characters. It draws every layer of a
 * character as an SVG part and emits a rig in the JSON format defined in
 * @toonstudio/animation-engine (rig.ts). The engine never imports this file:
 * it only ever sees the generated JSON, exactly like a hand-made rig.
 */
import type { CharacterRig, RigBone, RigPalette, RigPart } from "@toonstudio/animation-engine";

export interface CharacterSpec {
  id: string;
  name: string;
  description: string;
  voice: "male" | "female" | "child";
  head: { w: number; h: number };
  neck: { w: number; len: number };
  torso: { h: number; shoulder: number; waist: number };
  hips: { h: number };
  arm: { upper: number; lower: number; w: number; hand: number };
  leg: { upper: number; lower: number; w: number; gap: number; foot: number };
  outfit: {
    top: "tee" | "blouse" | "shirtTie" | "sailor" | "cardigan" | "suit" | "plastron" | "belly" | "krama";
    sleeves: "short" | "long" | "none";
    bottom: "pants" | "shorts" | "skirt";
    skirtLength?: number;
    /** A woven band in the accent colour along the hem of a skirt (a sampot). */
    skirtHem?: boolean;
    socks?: boolean;
  };
  face: { lashes?: boolean; blush?: boolean; glasses?: boolean; freckles?: boolean; wrinkles?: boolean };
  hairStyles: HairStyleId[];
  /**
   * Animal characters: upright cartoon animals on the same skeleton as the
   * people, so every clip, expression and mouth shape works on them. The
   * palette is read as: skin = fur (or the turtle's skin), hair = ear insides,
   * markings or shell. `hairStyles` is then a list of ear / headwear styles.
   */
  species?: Species;
  palette: RigPalette;
}

export type Species = "rabbit" | "dog" | "cat" | "turtle" | "lion" | "elephant" | "monkey" | "bird";
type AnimalStyleId =
  | "upright" | "lop" | "bent" | "floppy" | "perky" | "patch" | "pointed" | "tufted" | "striped" | "plain" | "cap" | "bow"
  | "mane" | "cub" | "crown" | "big" | "small" | "flower" | "round" | "tufty" | "crest" | "smooth";

export type HairStyleId = "short" | "swoop" | "spiky" | "bowl" | "long" | "bob" | "ponytail" | "pigtails" | "bun" | "headscarf" | AnimalStyleId;
const HAIR_NAMES: Record<HairStyleId, string> = {
  upright: "Upright ears",
  lop: "Lop ears",
  bent: "One bent ear",
  floppy: "Floppy ears",
  perky: "Perky ears",
  patch: "Eye patch",
  pointed: "Pointed ears",
  tufted: "Fluffy cheeks",
  striped: "Tabby stripes",
  plain: "Plain",
  cap: "Cap",
  bow: "Bow",
  mane: "Full mane",
  cub: "No mane",
  crown: "Crown",
  big: "Big ears",
  small: "Small ears",
  flower: "Flower",
  round: "Round ears",
  tufty: "Head tuft",
  crest: "Feather crest",
  smooth: "Smooth",
  short: "Short",
  swoop: "Side swoop",
  spiky: "Spiky",
  bowl: "Bowl cut",
  long: "Long",
  bob: "Bob",
  ponytail: "Ponytail",
  pigtails: "Pigtails",
  bun: "Bun",
  headscarf: "Krama headscarf",
};

const n = (v: number) => (Math.round(v * 10) / 10).toString();
/** Tagged template that rounds interpolated numbers. */
function s(strings: TemplateStringsArray, ...values: (number | string)[]): string {
  let out = strings[0];
  values.forEach((v, i) => {
    out += (typeof v === "number" ? n(v) : v) + strings[i + 1];
  });
  return out;
}

const OL = `stroke="{{outline}}" stroke-linejoin="round" stroke-linecap="round"`;
const S3 = `${OL} stroke-width="3"`;
const S25 = `${OL} stroke-width="2.5"`;
const MOUTH_DARK = "#5b1e2f";
const TONGUE = "#ee7186";
const WHITE = "#ffffff";

type Box = [x0: number, y0: number, x1: number, y1: number];

function part(id: string, bone: string, z: number, box: Box, body: string, slot?: string, variant?: string): RigPart {
  const [x0, y0, x1, y1] = box.map((v) => Math.round(v)) as Box;
  const w = x1 - x0;
  const h = y1 - y0;
  const p: RigPart = {
    id,
    bone,
    z,
    width: w,
    height: h,
    pivotX: -x0,
    pivotY: -y0,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x0} ${y0} ${w} ${h}">${body}</svg>`,
  };
  if (slot) {
    p.slot = slot;
    p.variant = variant;
  }
  return p;
}

// ---------------------------------------------------------------- hair ----

interface HairArt {
  front: string;
  back?: string;
  /** Drawn on the face, above the head but below the eyes (markings). */
  mark?: string;
}

const NOSE_PINK = "#f08ba0";

/** Ear and headwear styles of the animal characters (they fill the rigs' "hair" slot). */
function animalStyleArt(species: Species, style: HairStyleId, hw: number, h: number, ex: number, ey: number): HairArt {
  const fur = `fill="{{skin}}" ${S3}`;
  const inner = `fill="{{hair}}"`;
  const tuft = s`<path d="M -7 ${-0.98 * h} q 2 -9 6 -1 q 3 -10 7 0" fill="none" stroke="{{skin-dark}}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`;
  const ear = (cx: number, cy: number, rx: number, ry: number, rot: number, innerK = 0.52) =>
    s`<g transform="rotate(${rot} ${cx} ${cy})"><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" ${fur}/><ellipse cx="${cx}" cy="${cy + ry * 0.08}" rx="${rx * innerK}" ry="${ry * 0.74}" ${inner}/></g>`;
  const triangle = (side: -1 | 1, fill: string, innerFill: string) => {
    const base = s`M ${side * hw * 0.98} ${-0.62 * h} L ${side * hw * 0.86} ${-1.3 * h} Q ${side * hw * 0.82} ${-1.36 * h} ${side * hw * 0.74} ${-1.31 * h} L ${side * hw * 0.16} ${-0.94 * h} Z`;
    const core = s`M ${side * hw * 0.84} ${-0.82 * h} L ${side * hw * 0.8} ${-1.17 * h} L ${side * hw * 0.42} ${-0.95 * h} Z`;
    return `<path d="${base}" fill="${fill}" ${S3}/><path d="${core}" fill="${innerFill}"/>`;
  };
  const flop = (side: -1 | 1) =>
    s`<path d="M ${side * hw * 0.5} ${-0.97 * h} C ${side * (hw + 4)} ${-1.08 * h} ${side * (hw + 30)} ${-0.86 * h} ${side * (hw + 24)} ${-0.38 * h} C ${side * (hw + 22)} ${-0.2 * h} ${side * (hw + 2)} ${-0.2 * h} ${side * (hw - 2)} ${-0.4 * h} C ${side * (hw - 4)} ${-0.62 * h} ${side * hw * 0.86} ${-0.8 * h} ${side * hw * 0.5} ${-0.97 * h} Z" fill="{{hair}}" ${S3}/>`;

  if (species === "rabbit") {
    const up = (side: -1 | 1) => ear(side * hw * 0.44, -1.42 * h, 14, 0.5 * h, side * 7);
    if (style === "lop") return { front: tuft, back: ear(-(hw + 8), -0.5 * h, 15, 0.46 * h, 14) + ear(hw + 8, -0.5 * h, 15, 0.46 * h, -14) };
    if (style === "bent") {
      // The right ear folds over half way up.
      const cx = hw * 0.44;
      const fold =
        s`<g transform="rotate(7 ${cx} ${-1.1 * h})"><path d="M ${cx - 14} ${-0.95 * h} L ${cx - 14} ${-1.32 * h} Q ${cx - 14} ${-1.46 * h} ${cx} ${-1.46 * h} L ${cx + 34} ${-1.3 * h} Q ${cx + 44} ${-1.22 * h} ${cx + 34} ${-1.14 * h} L ${cx + 14} ${-1.18 * h} L ${cx + 14} ${-0.95 * h} Z" ${fur}/>` +
        s`<path d="M ${cx - 6} ${-0.98 * h} L ${cx - 6} ${-1.3 * h} Q ${cx - 5} ${-1.38 * h} ${cx + 2} ${-1.38 * h} L ${cx + 6} ${-1.22 * h} L ${cx + 6} ${-0.98 * h} Z" ${inner}/></g>`;
      return { front: tuft, back: up(-1) + fold };
    }
    return { front: tuft, back: up(-1) + up(1) };
  }
  if (species === "dog") {
    if (style === "perky") return { front: tuft, back: triangle(-1, "{{hair}}", "{{skin-light}}") + triangle(1, "{{hair}}", "{{skin-light}}") };
    const ears = flop(-1) + flop(1);
    if (style === "patch") return { front: ears, mark: s`<ellipse cx="${ex}" cy="${ey + 1}" rx="19" ry="21" fill="{{hair}}" transform="rotate(-8 ${ex} ${ey})"/>` };
    return { front: ears };
  }
  if (species === "cat") {
    const ears = triangle(-1, "{{skin}}", "{{hair}}") + triangle(1, "{{skin}}", "{{hair}}");
    if (style === "tufted") {
      const cheek = (side: -1 | 1) =>
        s`<path d="M ${side * (hw - 6)} ${-0.5 * h} L ${side * (hw + 13)} ${-0.44 * h} L ${side * (hw + 2)} ${-0.34 * h} L ${side * (hw + 14)} ${-0.24 * h} L ${side * (hw - 1)} ${-0.18 * h} L ${side * (hw + 7)} ${-0.06 * h} L ${side * (hw - 16)} ${-0.08 * h} Z" fill="{{skin}}" ${S3}/>`;
      // The cheeks are behind the head, so only the fluffy outline shows.
      return { front: tuft, back: ears + cheek(-1) + cheek(1) };
    }
    if (style === "striped") {
      const stripe = (x: number, len: number) => s`<path d="M ${x} ${-0.97 * h} L ${x * 0.86} ${-0.97 * h + len}" fill="none" stroke="{{hair}}" stroke-width="6" stroke-linecap="round"/>`;
      const side = (sd: -1 | 1) => [0, 1].map((i) => s`<path d="M ${sd * (hw - 2)} ${(-0.36 + i * 0.12) * h} l ${-sd * 15} 3" fill="none" stroke="{{hair}}" stroke-width="5" stroke-linecap="round"/>`).join("");
      return { front: tuft, back: ears, mark: stripe(-14, 15) + stripe(0, 21) + stripe(14, 15) + side(-1) + side(1) };
    }
    return { front: tuft, back: ears };
  }
  const capArt =
    s`<path d="M ${-hw - 2} ${-0.66 * h} C ${-hw - 4} ${-1.12 * h} ${hw + 4} ${-1.12 * h} ${hw + 2} ${-0.66 * h} Z" fill="{{accent}}" ${S3}/>` +
    s`<path d="M ${-hw * 0.2} ${-0.66 * h} L ${hw + 30} ${-0.66 * h} Q ${hw + 36} ${-0.6 * h} ${hw + 26} ${-0.56 * h} L ${-hw * 0.2} ${-0.58 * h} Z" fill="{{accent-dark}}" ${S3}/>` +
    s`<circle cx="0" cy="${-1.0 * h}" r="5" fill="{{accent-dark}}" ${S25}/>`;
  const bowArt = (() => {
    const y = -0.96 * h;
    const x = hw * 0.5;
    return (
      s`<path d="M ${x} ${y} L ${x - 22} ${y - 14} L ${x - 22} ${y + 12} Z" fill="{{accent}}" ${S25}/><path d="M ${x} ${y} L ${x + 22} ${y - 14} L ${x + 22} ${y + 12} Z" fill="{{accent}}" ${S25}/>` +
      s`<circle cx="${x}" cy="${y}" r="6.5" fill="{{accent-dark}}" ${S25}/>`
    );
  })();
  const roundEar = (side: -1 | 1, cx: number, cy: number, r: number, innerFill: string) =>
    s`<circle cx="${side * cx}" cy="${cy}" r="${r}" ${fur}/><circle cx="${side * cx}" cy="${cy}" r="${r * 0.55}" fill="${innerFill}"/>`;

  if (species === "lion") {
    const ears = roundEar(-1, hw * 0.72, -0.93 * h, 15, "{{skin-dark}}") + roundEar(1, hw * 0.72, -0.93 * h, 15, "{{skin-dark}}");
    if (style === "cub") return { front: tuft, back: ears };
    // The mane: a ring of rounded locks behind the head.
    const cy = -0.5 * h;
    const locks = 14;
    const outer = hw + 30;
    const innerR = hw + 13;
    let d = "";
    for (let i = 0; i < locks; i++) {
      const a0 = (i / locks) * Math.PI * 2 - Math.PI / 2;
      const a1 = ((i + 0.5) / locks) * Math.PI * 2 - Math.PI / 2;
      const a2 = ((i + 1) / locks) * Math.PI * 2 - Math.PI / 2;
      const pt = (a: number, r: number, ky = 1) => s`${Math.cos(a) * r} ${cy + Math.sin(a) * r * ky}`;
      d += (i === 0 ? `M ${pt(a0, innerR)}` : "") + ` Q ${pt(a1, outer + 9, 1.04)} ${pt(a2, innerR)}`;
    }
    const mane = `<path d="${d} Z" fill="{{hair}}" ${S3}/>` + s`<circle cx="0" cy="${cy}" r="${hw + 6}" fill="{{hair-dark}}"/>`;
    if (style === "crown") {
      const y = -0.98 * h;
      const crown = s`<path d="M -24 ${y + 4} L -27 ${y - 22} L -13 ${y - 9} L 0 ${y - 27} L 13 ${y - 9} L 27 ${y - 22} L 24 ${y + 4} Z" fill="{{accent}}" ${S3}/><circle cx="0" cy="${y - 5}" r="3.6" fill="${WHITE}" ${OL} stroke-width="1.6"/>`;
      return { front: crown, back: mane + ears };
    }
    return { front: tuft, back: mane + ears };
  }
  if (species === "elephant") {
    const flap = (side: -1 | 1, rx: number, ry: number) =>
      s`<ellipse cx="${side * (hw + rx * 0.42)}" cy="${-0.5 * h}" rx="${rx}" ry="${ry}" ${fur}/><ellipse cx="${side * (hw + rx * 0.5)}" cy="${-0.5 * h}" rx="${rx * 0.62}" ry="${ry * 0.72}" ${inner}/>`;
    if (style === "small") return { front: tuft, back: flap(-1, 25, 0.3 * h) + flap(1, 25, 0.3 * h) };
    const big = flap(-1, 38, 0.44 * h) + flap(1, 38, 0.44 * h);
    if (style === "flower") {
      const cx = -hw * 0.5;
      const cy = -0.95 * h;
      let flower = "";
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
        flower += s`<circle cx="${cx + Math.cos(a) * 10}" cy="${cy + Math.sin(a) * 10}" r="8" fill="{{accent}}" ${S25}/>`;
      }
      return { front: flower + s`<circle cx="${cx}" cy="${cy}" r="6" fill="#ffd166" ${S25}/>`, back: big };
    }
    return { front: tuft, back: big };
  }
  if (species === "monkey") {
    const ears = roundEar(-1, hw + 3, -0.46 * h, 18, "{{hair}}") + roundEar(1, hw + 3, -0.46 * h, 18, "{{hair}}");
    if (style === "cap") return { front: capArt, back: ears };
    if (style === "tufty") {
      const top = s`<path d="M -20 ${-0.94 * h} L -13 ${-1.16 * h} L -5 ${-1.0 * h} L 1 ${-1.24 * h} L 8 ${-1.0 * h} L 16 ${-1.14 * h} L 20 ${-0.94 * h} Z" fill="{{skin-dark}}" ${S3}/>`;
      return { front: top, back: ears };
    }
    return { front: tuft, back: ears };
  }
  if (species === "bird") {
    if (style === "bow") return { front: bowArt };
    if (style === "crest") {
      const feather = (x: number, lean: number, len: number) =>
        s`<path d="M ${x - 7} ${-0.95 * h} Q ${x + lean - 9} ${-0.95 * h - len * 0.6} ${x + lean} ${-0.95 * h - len} Q ${x + lean + 9} ${-0.95 * h - len * 0.5} ${x + 7} ${-0.95 * h} Z" fill="{{hair}}" ${S3}/>`;
      return { front: feather(-13, -9, 26) + feather(13, 9, 26) + feather(0, 0, 36) };
    }
    return { front: s`<path d="M -6 ${-0.985 * h} q 3 -10 6 0 q 3 -10 6 0" fill="none" stroke="{{hair}}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` };
  }
  // Turtle: no ears, so the styles are headwear.
  const spots = [[-18, -0.86], [4, -0.92], [22, -0.82], [-4, -0.78]].map(([x, k]) => s`<ellipse cx="${x}" cy="${k * h}" rx="7" ry="4.5" fill="{{skin-dark}}"/>`).join("");
  if (style === "cap") return { front: capArt };
  if (style === "bow") return { front: bowArt, mark: spots };
  return { front: "", mark: spots };
}

function hairArt(style: HairStyleId, hw: number, h: number): HairArt {
  const a = hw + 3;
  const yS = -0.42 * h;
  const yC = -1.17 * h;
  const fill = `fill="{{hair}}" ${S3}`;
  const arc = (y0: number) => s`M ${-a} ${y0} C ${-a - 5} ${yC} ${a + 5} ${yC} ${a} ${y0}`;
  const shine = s`<path d="M ${-hw * 0.55} ${-0.9 * h} Q ${-hw * 0.1} ${-1.02 * h} ${hw * 0.35} ${-0.93 * h}" fill="none" stroke="{{hair-light}}" stroke-width="3.5" stroke-linecap="round"/>`;

  switch (style) {
    case "short": {
      const d =
        arc(yS) +
        s` L ${hw - 6} ${yS} C ${hw - 4} ${-0.66 * h} ${hw * 0.55} ${-0.82 * h} ${hw * 0.1} ${-0.76 * h} C ${-hw * 0.3} ${-0.71 * h} ${-hw * 0.72} ${-0.76 * h} ${-hw + 6} ${-0.6 * h} L ${-hw + 6} ${yS} Z`;
      return { front: `<path d="${d}" ${fill}/>${shine}` };
    }
    case "swoop": {
      const d =
        arc(yS) +
        s` L ${hw - 6} ${yS} C ${hw - 3} ${-0.7 * h} ${hw * 0.75} ${-0.84 * h} ${hw * 0.42} ${-0.86 * h} C ${hw * 0.15} ${-0.66 * h} ${-hw * 0.55} ${-0.58 * h} ${-hw + 1} ${-0.5 * h} L ${-a} ${yS} Z`;
      const strand = s`<path d="M ${hw * 0.3} ${-0.92 * h} C ${-hw * 0.1} ${-0.78 * h} ${-hw * 0.5} ${-0.7 * h} ${-hw * 0.82} ${-0.64 * h}" fill="none" stroke="{{hair-light}}" stroke-width="3.5" stroke-linecap="round"/>`;
      return { front: `<path d="${d}" ${fill}/>${strand}` };
    }
    case "spiky": {
      const cy = -0.5 * h;
      const pts: string[] = [];
      const count = 11;
      for (let i = 0; i <= count; i++) {
        const ang = Math.PI + (Math.PI * i) / count;
        const r = i % 2 === 0 ? 1 : 1.2;
        pts.push(s`${Math.cos(ang) * (a + 1) * r} ${cy + Math.sin(ang) * (0.5 * h + 6) * r}`);
      }
      const bangs = s` L ${hw - 6} ${cy} L ${hw - 6} ${-0.66 * h} L ${hw * 0.55} ${-0.78 * h} L ${hw * 0.32} ${-0.64 * h} L ${hw * 0.02} ${-0.8 * h} L ${-hw * 0.28} ${-0.65 * h} L ${-hw * 0.55} ${-0.79 * h} L ${-hw + 6} ${-0.64 * h} L ${-hw + 6} ${cy} Z`;
      return { front: `<path d="M ${pts.join(" L ")}${bangs}" ${fill}/>` };
    }
    case "bowl": {
      const y0 = -0.4 * h;
      const d =
        arc(y0) +
        s` L ${hw - 7} ${y0} L ${hw - 7} ${-0.63 * h} Q 0 ${-0.74 * h} ${-hw + 7} ${-0.63 * h} L ${-hw + 7} ${y0} Z`;
      return { front: `<path d="${d}" ${fill}/>${shine}` };
    }
    case "long": {
      const y0 = -0.3 * h;
      const front =
        arc(y0) +
        s` L ${hw - 8} ${y0} C ${hw - 3} ${-0.6 * h} ${hw * 0.6} ${-0.82 * h} ${-hw * 0.2} ${-0.88 * h} C ${-hw * 0.5} ${-0.76 * h} ${-hw + 1} ${-0.66 * h} ${-hw + 8} ${y0} Z`;
      const back = s`M ${-a - 4} ${-0.5 * h} C ${-a - 9} ${-1.22 * h} ${a + 9} ${-1.22 * h} ${a + 4} ${-0.5 * h} L ${a + 9} ${0.3 * h} Q ${a + 2} ${0.44 * h} ${hw * 0.5} ${0.42 * h} L ${-hw * 0.5} ${0.42 * h} Q ${-a - 2} ${0.44 * h} ${-a - 9} ${0.3 * h} Z`;
      return { front: `<path d="${front}" ${fill}/>${shine}`, back: `<path d="${back}" fill="{{hair-dark}}" ${S3}/>` };
    }
    case "bob": {
      const y0 = -0.16 * h;
      const front =
        arc(y0) +
        s` L ${hw - 9} ${y0} L ${hw - 7} ${-0.64 * h} Q ${hw * 0.2} ${-0.8 * h} ${-hw * 0.25} ${-0.68 * h} Q ${-hw * 0.7} ${-0.72 * h} ${-hw + 7} ${-0.6 * h} L ${-hw + 9} ${y0} Z`;
      const back = s`M ${-a - 3} ${-0.5 * h} C ${-a - 8} ${-1.2 * h} ${a + 8} ${-1.2 * h} ${a + 3} ${-0.5 * h} L ${a + 6} ${-0.02 * h} Q ${a} ${0.1 * h} ${hw * 0.55} ${0.08 * h} L ${-hw * 0.55} ${0.08 * h} Q ${-a} ${0.1 * h} ${-a - 6} ${-0.02 * h} Z`;
      return { front: `<path d="${front}" ${fill}/>${shine}`, back: `<path d="${back}" fill="{{hair-dark}}" ${S3}/>` };
    }
    case "ponytail": {
      const front =
        arc(yS) +
        s` L ${hw - 6} ${yS} C ${hw - 3} ${-0.64 * h} ${hw * 0.55} ${-0.84 * h} ${-hw * 0.15} ${-0.86 * h} C ${-hw * 0.5} ${-0.74 * h} ${-hw + 2} ${-0.68 * h} ${-hw + 6} ${yS} Z`;
      const tail = s`M ${hw * 0.45} ${-0.98 * h} C ${a + 36} ${-1.12 * h} ${a + 44} ${-0.35 * h} ${a + 18} ${0.16 * h} C ${a + 6} ${-0.05 * h} ${a + 14} ${-0.45 * h} ${hw * 0.7} ${-0.62 * h} Z`;
      const tie = s`<ellipse cx="${hw * 0.82}" cy="${-0.9 * h}" rx="7" ry="9" fill="{{accent}}" ${S25} transform="rotate(35 ${hw * 0.82} ${-0.9 * h})"/>`;
      return { front: `<path d="${front}" ${fill}/>${shine}`, back: `<path d="${tail}" fill="{{hair}}" ${S3}/>${tie}` };
    }
    case "pigtails": {
      const y0 = -0.4 * h;
      const front =
        arc(y0) +
        s` L ${hw - 7} ${y0} L ${hw - 7} ${-0.62 * h} Q ${hw * 0.45} ${-0.76 * h} 0 ${-0.82 * h} Q ${-hw * 0.45} ${-0.76 * h} ${-hw + 7} ${-0.62 * h} L ${-hw + 7} ${y0} Z`;
      const tailR = s`M ${hw - 4} ${-0.64 * h} C ${a + 36} ${-0.74 * h} ${a + 38} ${-0.05 * h} ${a + 14} ${0.14 * h} C ${a + 4} ${-0.1 * h} ${a + 4} ${-0.3 * h} ${hw - 4} ${-0.4 * h} Z`;
      const tailL = s`M ${-hw + 4} ${-0.64 * h} C ${-a - 36} ${-0.74 * h} ${-a - 38} ${-0.05 * h} ${-a - 14} ${0.14 * h} C ${-a - 4} ${-0.1 * h} ${-a - 4} ${-0.3 * h} ${-hw + 4} ${-0.4 * h} Z`;
      const ties = s`<circle cx="${a + 5}" cy="${-0.52 * h}" r="6.5" fill="{{accent}}" ${S25}/><circle cx="${-a - 5}" cy="${-0.52 * h}" r="6.5" fill="{{accent}}" ${S25}/>`;
      return {
        front: `<path d="${front}" ${fill}/>${shine}${ties}`,
        back: `<path d="${tailR}" fill="{{hair}}" ${S3}/><path d="${tailL}" fill="{{hair}}" ${S3}/>`,
      };
    }
    case "bun": {
      const d =
        arc(yS) +
        s` L ${hw - 6} ${yS} C ${hw - 4} ${-0.66 * h} ${hw * 0.5} ${-0.8 * h} 0 ${-0.84 * h} C ${-hw * 0.5} ${-0.8 * h} ${-hw + 4} ${-0.66 * h} ${-hw + 6} ${yS} Z`;
      const bun = s`<circle cx="0" cy="${-1.06 * h}" r="${0.2 * h}" fill="{{hair}}" ${S3}/><path d="M ${-0.1 * h} ${-1.12 * h} Q 0 ${-1.2 * h} ${0.1 * h} ${-1.12 * h}" fill="none" stroke="{{hair-light}}" stroke-width="3" stroke-linecap="round"/>`;
      return { front: `<path d="${d}" ${fill}/>${shine}`, back: bun };
    }
    case "headscarf": {
      // A krama (checked cotton scarf) wrapped over the hair and knotted at the side.
      const d =
        arc(yS) +
        s` L ${hw - 6} ${yS} C ${hw - 4} ${-0.66 * h} ${hw * 0.5} ${-0.8 * h} 0 ${-0.84 * h} C ${-hw * 0.5} ${-0.8 * h} ${-hw + 4} ${-0.66 * h} ${-hw + 6} ${yS} Z`;
      let checks = s`<path d="M ${-hw * 0.84} ${-0.7 * h} Q 0 ${-1.12 * h} ${hw * 0.84} ${-0.7 * h}" fill="none" stroke="${WHITE}" stroke-width="3.5" opacity="0.9"/>`;
      for (const k of [-0.62, -0.32, 0, 0.32, 0.62])
        checks += s`<path d="M ${hw * k * 0.86} ${(-0.86 + Math.abs(k) * 0.14) * h} L ${hw * k * 1.02} ${(-0.985 + Math.abs(k) * 0.2) * h}" fill="none" stroke="${WHITE}" stroke-width="3.5" opacity="0.9" stroke-linecap="round"/>`;
      const kx = hw - 2;
      const ky = -0.56 * h;
      const knot =
        s`<path d="M ${kx} ${ky} q 22 -4 26 14 q -16 4 -26 -14 Z" fill="{{accent}}" ${S25}/><path d="M ${kx} ${ky} q 12 14 4 30 q -12 -10 -4 -30 Z" fill="{{accent}}" ${S25}/>` +
        s`<circle cx="${kx}" cy="${ky}" r="6" fill="{{accent-dark}}" ${S25}/>`;
      return { front: `<path d="${d}" fill="{{accent}}" ${S3}/>${checks}${knot}` };
    }
  }
}

// ---------------------------------------------------------------- face ----

function eyesArt(variant: string, ex: number, ey: number, lashes: boolean): string {
  const one = (cx: number, side: -1 | 1): string => {
    const lash = lashes
      ? s`<path d="M ${cx + side * 8} ${ey - 9} l ${side * 6} -4 M ${cx + side * 10} ${ey - 4} l ${side * 6} -2" fill="none" ${OL} stroke-width="2.4"/>`
      : "";
    switch (variant) {
      case "open":
        return (
          s`<ellipse cx="${cx}" cy="${ey}" rx="9.5" ry="11.5" fill="${WHITE}" ${S25}/>` +
          s`<circle cx="${cx}" cy="${ey + 1}" r="5.6" fill="{{outline}}"/><circle cx="${cx - 2}" cy="${ey - 2}" r="1.9" fill="${WHITE}"/>` +
          lash
        );
      case "wide":
        return (
          s`<ellipse cx="${cx}" cy="${ey}" rx="11" ry="13.5" fill="${WHITE}" ${S25}/>` +
          s`<circle cx="${cx}" cy="${ey}" r="4.4" fill="{{outline}}"/><circle cx="${cx - 1.6}" cy="${ey - 1.8}" r="1.5" fill="${WHITE}"/>` +
          lash
        );
      case "closed":
        return s`<path d="M ${cx - 9} ${ey} Q ${cx} ${ey + 7} ${cx + 9} ${ey}" fill="none" ${OL} stroke-width="3"/>` + (lashes ? s`<path d="M ${cx + side * 8} ${ey + 2} l ${side * 5} 3" fill="none" ${OL} stroke-width="2.4"/>` : "");
      case "happy":
        return s`<path d="M ${cx - 9} ${ey + 3} Q ${cx} ${ey - 9} ${cx + 9} ${ey + 3}" fill="none" ${OL} stroke-width="3.2"/>`;
      case "sad": {
        // Open eye with a drooping lid; the lid is skin coloured so it blends into the face.
        const outer = cx + side * 12;
        const inner = cx - side * 12;
        return (
          s`<ellipse cx="${cx}" cy="${ey + 1}" rx="9.5" ry="10.5" fill="${WHITE}" ${S25}/>` +
          s`<circle cx="${cx}" cy="${ey + 4}" r="5.2" fill="{{outline}}"/><circle cx="${cx - 2}" cy="${ey + 1.5}" r="1.7" fill="${WHITE}"/>` +
          s`<path d="M ${inner} ${ey - 14} L ${outer} ${ey - 14} L ${outer} ${ey - 1} L ${inner} ${ey - 7} Z" fill="{{skin}}"/>` +
          s`<path d="M ${outer - side * 2} ${ey - 1.5} L ${inner + side * 2} ${ey - 6.5}" fill="none" ${OL} stroke-width="2.8"/>`
        );
      }
      default:
        return "";
    }
  };
  return one(-ex, -1) + one(ex, 1);
}

/** An elephant's mouth is beside its trunk, not under it, so that speech stays visible. */
const ELEPHANT_MOUTH_X = -19;

/** How far the beak opens for each mouth variant (0 = shut, 1 = wide). */
const BEAK_OPEN: Record<string, number> = { A: 0, B: 0.12, C: 0.5, D: 1, E: 0.55, F: 0.3, G: 0.2, H: 0.6, smile: 0, grin: 0.3, frown: 0, flat: 0, oh: 0.7, laugh: 1, cry: 0.75 };

/**
 * A bird has a beak where the others have a mouth: an upper half that stays
 * put and a lower half that drops, so speech and expressions open and shut it.
 */
function beakArt(variant: string, my: number): string {
  const open = (BEAK_OPEN[variant] ?? 0) * 9;
  const hinge = my - 1;
  const lowerY = hinge + open;
  const smile = variant === "smile" || variant === "grin" || variant === "laugh" ? -2 : variant === "frown" || variant === "cry" ? 2.5 : 0;
  let out = "";
  if (open > 0.5) out += s`<ellipse cx="0" cy="${hinge + open / 2}" rx="9.5" ry="${open / 2 + 2}" fill="${MOUTH_DARK}"/>`;
  if (open > 5) out += s`<ellipse cx="0" cy="${lowerY - 0.5}" rx="5" ry="2.6" fill="${TONGUE}"/>`;
  out += s`<path d="M -10.5 ${lowerY + smile} Q 0 ${lowerY + 8.5} 10.5 ${lowerY + smile} Q 0 ${lowerY + 2.5} -10.5 ${lowerY + smile} Z" fill="{{accent-dark}}" ${S25}/>`;
  out += s`<path d="M -13 ${hinge + smile} Q 0 ${hinge - 14} 13 ${hinge + smile} Q 0 ${hinge + 4.5} -13 ${hinge + smile} Z" fill="{{accent}}" ${S25}/>`;
  return out;
}

function mouthArt(variant: string, my: number): string {
  const line = (d: string, w = 3) => `<path d="${d}" fill="none" ${OL} stroke-width="${w}"/>`;
  const open = (rx: number, ry: number, teeth: boolean, tongue: "low" | "high" | "none"): string => {
    let out = s`<ellipse cx="0" cy="${my}" rx="${rx}" ry="${ry}" fill="${MOUTH_DARK}"/>`;
    if (tongue === "low") out += s`<ellipse cx="0" cy="${my + ry * 0.52}" rx="${rx * 0.58}" ry="${ry * 0.36}" fill="${TONGUE}"/>`;
    if (tongue === "high") out += s`<ellipse cx="0" cy="${my - ry * 0.28}" rx="${rx * 0.5}" ry="${ry * 0.42}" fill="${TONGUE}"/>`;
    if (teeth)
      out += s`<path d="M ${-rx * 0.82} ${my - ry * 0.5} Q 0 ${my - ry * 1.12} ${rx * 0.82} ${my - ry * 0.5} Q 0 ${my - ry * 0.2} ${-rx * 0.82} ${my - ry * 0.5} Z" fill="${WHITE}"/>`;
    return out + s`<ellipse cx="0" cy="${my}" rx="${rx}" ry="${ry}" fill="none" ${S25}/>`;
  };
  switch (variant) {
    case "A":
      return line(s`M -9 ${my} Q 0 ${my + 2.5} 9 ${my}`);
    case "B":
      return s`<rect x="-10" y="${my - 4.5}" width="20" height="9" rx="4.5" fill="${WHITE}" ${S25}/>` + line(s`M -9 ${my} L 9 ${my}`, 1.6);
    case "C":
      return open(10, 7.5, true, "low");
    case "D":
      return open(12, 11.5, true, "low");
    case "E":
      return open(7.5, 8.5, false, "low");
    case "F":
      return open(4.6, 5.2, false, "none");
    case "G":
      return line(s`M -9 ${my + 2} Q 0 ${my + 5} 9 ${my + 2}`) + s`<rect x="-6.5" y="${my - 3}" width="13" height="5.5" rx="2" fill="${WHITE}" ${OL} stroke-width="2"/>`;
    case "H":
      return open(9.5, 7.5, false, "high");
    case "smile":
      return line(s`M -11 ${my - 2} Q 0 ${my + 9} 11 ${my - 2}`);
    case "grin":
      return s`<path d="M -12.5 ${my - 3} Q 0 ${my} 12.5 ${my - 3} Q 10 ${my + 10} 0 ${my + 10} Q -10 ${my + 10} -12.5 ${my - 3} Z" fill="${WHITE}" ${S25}/>`;
    case "laugh":
      return (
        s`<path d="M -14 ${my - 5} L 14 ${my - 5} Q 13 ${my + 13} 0 ${my + 13} Q -13 ${my + 13} -14 ${my - 5} Z" fill="${MOUTH_DARK}"/>` +
        s`<ellipse cx="0" cy="${my + 8}" rx="7.5" ry="4" fill="${TONGUE}"/>` +
        s`<path d="M -12.5 ${my - 5} L 12.5 ${my - 5} L 11.5 ${my} L -11.5 ${my} Z" fill="${WHITE}"/>` +
        s`<path d="M -14 ${my - 5} L 14 ${my - 5} Q 13 ${my + 13} 0 ${my + 13} Q -13 ${my + 13} -14 ${my - 5} Z" fill="none" ${S25}/>`
      );
    case "frown":
      return line(s`M -10 ${my + 4} Q 0 ${my - 5} 10 ${my + 4}`);
    case "flat":
      return line(s`M -8 ${my} L 8 ${my}`);
    case "oh":
      return open(6, 8, false, "none");
    case "cry":
      return s`<path d="M -11 ${my + 6} Q 0 ${my - 9} 11 ${my + 6} Q 0 ${my + 1} -11 ${my + 6} Z" fill="${MOUTH_DARK}" ${S25}/>`;
    default:
      return "";
  }
}

// ---------------------------------------------------------------- body ----

function torsoArt(spec: CharacterSpec): string {
  const { h, shoulder: sh, waist: wa } = spec.torso;
  const top = -h;
  const shape = s`M ${-wa} 4 L ${-sh} ${top + 20} Q ${-sh} ${top} ${-sh + 20} ${top} L ${sh - 20} ${top} Q ${sh} ${top} ${sh} ${top + 20} L ${wa} 4 Z`;
  let out = `<path d="${shape}" fill="{{top}}" ${S3}/>`;
  const neckline = (w: number, d: number, fill = "{{skin}}") =>
    s`<path d="M ${-w} ${top} Q 0 ${top + d} ${w} ${top} Z" fill="${fill}" ${S25}/>`;
  switch (spec.outfit.top) {
    case "tee":
      out += neckline(15, 20);
      out += s`<path d="M ${-sh * 0.62} ${top + h * 0.42} L ${sh * 0.62} ${top + h * 0.42}" fill="none" stroke="{{accent}}" stroke-width="9" stroke-linecap="round"/>`;
      out += s`<path d="M ${-sh * 0.62} ${top + h * 0.54} L ${sh * 0.62} ${top + h * 0.54}" fill="none" stroke="{{top-light}}" stroke-width="5" stroke-linecap="round"/>`;
      break;
    case "blouse":
      out += neckline(14, 24);
      out += s`<path d="M -15 ${top} L -27 ${top + 5} L -9 ${top + 23} Z" fill="{{top-light}}" ${S25}/><path d="M 15 ${top} L 27 ${top + 5} L 9 ${top + 23} Z" fill="{{top-light}}" ${S25}/>`;
      for (let i = 0; i < 3; i++) out += s`<circle cx="0" cy="${top + h * (0.4 + i * 0.17)}" r="2.6" fill="{{accent}}" ${OL} stroke-width="1.6"/>`;
      break;
    case "shirtTie":
      out += s`<path d="M -15 ${top} L 0 ${top + 18} L 15 ${top} Z" fill="{{skin}}" ${S25}/>`;
      out += s`<path d="M -5 ${top + 15} L 5 ${top + 15} L 8 ${top + h * 0.6} L 0 ${top + h * 0.7} L -8 ${top + h * 0.6} Z" fill="{{accent}}" ${S25}/><path d="M -6 ${top + 12} L 6 ${top + 12} L 4 ${top + 22} L -4 ${top + 22} Z" fill="{{accent-dark}}" ${S25}/>`;
      out += s`<path d="M -16 ${top} L -26 ${top + 6} L -6 ${top + 22} L 0 ${top + 14} Z" fill="${WHITE}" ${S25}/><path d="M 16 ${top} L 26 ${top + 6} L 6 ${top + 22} L 0 ${top + 14} Z" fill="${WHITE}" ${S25}/>`;
      out += s`<rect x="${sh * 0.3}" y="${top + h * 0.36}" width="${sh * 0.36}" height="${sh * 0.34}" rx="2" fill="none" ${OL} stroke-width="2"/>`;
      break;
    case "sailor":
      out += s`<path d="M -15 ${top} L 0 ${top + 26} L 15 ${top} Z" fill="{{skin}}" ${S25}/>`;
      out += s`<path d="M ${-sh + 14} ${top} L -15 ${top} L 0 ${top + 28} L -9 ${top + 40} L ${-sh + 6} ${top + 22} Z" fill="{{bottom}}" ${S25}/><path d="M ${sh - 14} ${top} L 15 ${top} L 0 ${top + 28} L 9 ${top + 40} L ${sh - 6} ${top + 22} Z" fill="{{bottom}}" ${S25}/>`;
      out += s`<path d="M 0 ${top + 34} L -13 ${top + 28} L -13 ${top + 46} Z" fill="{{accent}}" ${S25}/><path d="M 0 ${top + 34} L 13 ${top + 28} L 13 ${top + 46} Z" fill="{{accent}}" ${S25}/><circle cx="0" cy="${top + 35}" r="4.5" fill="{{accent-dark}}" ${OL} stroke-width="2"/>`;
      out += s`<path d="M ${-wa + 1} -5 L ${wa - 1} -5" fill="none" stroke="{{bottom}}" stroke-width="4"/>`;
      break;
    case "cardigan":
      out += s`<path d="M -17 ${top} L 17 ${top} L 11 4 L -11 4 Z" fill="${WHITE}" ${S25}/>`;
      out += s`<path d="M -15 ${top} L 0 ${top + 22} L 15 ${top} Z" fill="{{skin}}" ${S25}/>`;
      out += s`<path d="M -16 ${top} L -27 ${top + 6} L -7 ${top + 24} L 0 ${top + 20} Z" fill="${WHITE}" ${S25}/><path d="M 16 ${top} L 27 ${top + 6} L 7 ${top + 24} L 0 ${top + 20} Z" fill="${WHITE}" ${S25}/>`;
      for (let i = 0; i < 3; i++) out += s`<circle cx="${14 - i * 1.2}" cy="${top + h * (0.45 + i * 0.18)}" r="3" fill="{{accent}}" ${OL} stroke-width="1.6"/>`;
      out += s`<path d="M ${-sh * 0.7} ${top + h * 0.7} l ${sh * 0.36} 0 l 0 ${h * 0.16} l ${-sh * 0.36} 0 Z" fill="{{top-dark}}" ${OL} stroke-width="2"/>`;
      break;
    case "krama": {
      // A plain collarless blouse with a krama (checked scarf) worn across the body, over one shoulder.
      out += neckline(14, 20);
      const band = s`M ${-sh + 3} ${top + 15} L ${-sh + 25} ${top} L ${wa} ${-26} L ${wa - 20} 4 L ${wa - 40} 4 Z`;
      out += `<path d="${band}" fill="{{accent}}" ${S25}/>`;
      const x0 = -sh + 15, y0 = top + 9, x1 = wa - 19, y1 = -6;
      out += s`<path d="M ${x0} ${y0} L ${x1} ${y1}" fill="none" stroke="${WHITE}" stroke-width="3" opacity="0.9"/>`;
      for (let i = 1; i <= 6; i++) {
        const t = i / 7;
        const cx = x0 + (x1 - x0) * t, cy = y0 + (y1 - y0) * t;
        out += s`<path d="M ${cx - 9} ${cy + 6} L ${cx + 9} ${cy - 6}" fill="none" stroke="${WHITE}" stroke-width="3" opacity="0.9" stroke-linecap="round"/>`;
      }
      break;
    }
    case "belly": {
      // A feathered front: a lighter belly with a few feather marks.
      out += s`<ellipse cx="0" cy="${top + h * 0.56}" rx="${wa * 0.78}" ry="${h * 0.42}" fill="{{top-light}}"/>`;
      for (const [x, k] of [[-9, 0.38], [9, 0.38], [0, 0.52], [-9, 0.66], [9, 0.66]])
        out += s`<path d="M ${x - 5} ${top + h * k} q 5 6 10 0" fill="none" stroke="{{top-dark}}" stroke-width="2.4" stroke-linecap="round"/>`;
      break;
    }
    case "plastron": {
      // A turtle's belly plate: the whole front in the "top" colour, divided into plates.
      const line = (d: string) => `<path d="${d}" fill="none" stroke="{{top-dark}}" stroke-width="2.8" stroke-linecap="round"/>`;
      out += line(s`M 0 ${top + 8} L 0 0`);
      for (const k of [0.3, 0.56, 0.82]) out += line(s`M ${-(sh - (sh - wa) * k) + 7} ${top + h * k} Q 0 ${top + h * k + 7} ${sh - (sh - wa) * k - 7} ${top + h * k}`);
      break;
    }
    case "suit":
      out += s`<path d="M -17 ${top} L 17 ${top} L 9 ${top + h * 0.62} L -9 ${top + h * 0.62} Z" fill="${WHITE}" ${S25}/>`;
      out += s`<path d="M -15 ${top} L 0 ${top + 16} L 15 ${top} Z" fill="{{skin}}" ${S25}/>`;
      out += s`<path d="M -5 ${top + 14} L 5 ${top + 14} L 7.5 ${top + h * 0.5} L 0 ${top + h * 0.58} L -7.5 ${top + h * 0.5} Z" fill="{{accent}}" ${S25}/><path d="M -6 ${top + 11} L 6 ${top + 11} L 4 ${top + 21} L -4 ${top + 21} Z" fill="{{accent-dark}}" ${S25}/>`;
      out += s`<path d="M -17 ${top} L ${-sh + 16} ${top} L ${-sh * 0.5} ${top + h * 0.3} L -3 ${top + h * 0.64} L -22 ${top + h * 0.28} Z" fill="{{top-light}}" ${S25}/><path d="M 17 ${top} L ${sh - 16} ${top} L ${sh * 0.5} ${top + h * 0.3} L 3 ${top + h * 0.64} L 22 ${top + h * 0.28} Z" fill="{{top-light}}" ${S25}/>`;
      out += s`<path d="M 0 ${top + h * 0.64} L 0 4" fill="none" ${OL} stroke-width="2.4"/><circle cx="6" cy="${top + h * 0.76}" r="2.8" fill="{{top-dark}}" ${OL} stroke-width="1.6"/><circle cx="6" cy="${top + h * 0.9}" r="2.8" fill="{{top-dark}}" ${OL} stroke-width="1.6"/>`;
      out += s`<path d="M ${-sh * 0.72} ${top + h * 0.4} l ${sh * 0.3} 0" fill="none" stroke="${WHITE}" stroke-width="4" stroke-linecap="round"/>`;
      break;
  }
  return out;
}

function hipsArt(spec: CharacterSpec): { body: string; box: Box } {
  const hh = spec.hips.h;
  const wa = spec.torso.waist;
  const ox = spec.leg.gap + spec.leg.w / 2 + 1;
  if (spec.outfit.bottom === "skirt") {
    const len = spec.outfit.skirtLength ?? 44;
    const sw = ox + 9 + len * 0.12;
    let body = s`<path d="M ${-wa} ${-hh} L ${wa} ${-hh} L ${sw} ${len} Q 0 ${len + 7} ${-sw} ${len} Z" fill="{{bottom}}" ${S3}/>`;
    for (const k of [-0.55, -0.2, 0.2, 0.55])
      body += s`<path d="M ${wa * k} ${-hh + 9} L ${sw * k * 1.05} ${len + 2}" fill="none" stroke="{{bottom-dark}}" stroke-width="2.6" stroke-linecap="round"/>`;
    if (spec.outfit.skirtHem) {
      const k = (len - 13) / len;
      const hx = wa + (sw - wa) * k - 2;
      body += s`<path d="M ${-hx} ${len - 13} Q 0 ${len - 7} ${hx} ${len - 13}" fill="none" stroke="{{accent}}" stroke-width="7"/><path d="M ${-hx} ${len - 13} Q 0 ${len - 7} ${hx} ${len - 13}" fill="none" stroke="${WHITE}" stroke-width="2" stroke-dasharray="5 6" opacity="0.9"/>`;
    }
    body += s`<path d="M ${-wa} ${-hh + 6} L ${wa} ${-hh + 6}" fill="none" stroke="{{bottom-dark}}" stroke-width="5"/><path d="M ${-wa} ${-hh} L ${wa} ${-hh}" fill="none" ${OL} stroke-width="3"/>`;
    return { body, box: [-sw - 4, -hh - 3, sw + 4, len + 10] };
  }
  const fillD = s`M ${-wa} ${-hh} L ${wa} ${-hh} L ${ox} 9 L 3 9 L 0 1 L -3 9 L ${-ox} 9 Z`;
  let body = `<path d="${fillD}" fill="{{bottom}}"/>`;
  body += s`<rect x="${-wa}" y="${-hh}" width="${wa * 2}" height="7" fill="{{bottom-dark}}"/><rect x="-5" y="${-hh - 0.5}" width="10" height="8" rx="1.5" fill="{{accent}}" ${OL} stroke-width="1.8"/>`;
  body += s`<path d="M ${-ox} 9 L ${-wa} ${-hh} L ${wa} ${-hh} L ${ox} 9" fill="none" ${S3}/><path d="M -3 10 L 0 1 L 3 10" fill="none" ${OL} stroke-width="2.4"/>`;
  return { body, box: [-ox - 4, -hh - 3, ox + 4, 13] };
}

function armUpperArt(spec: CharacterSpec): string {
  const { upper, w } = spec.arm;
  const r = w / 2;
  if (spec.outfit.sleeves === "long")
    return s`<rect x="${-r}" y="${-r}" width="${w}" height="${upper + w}" rx="${r}" fill="{{top}}" ${S3}/>`;
  if (spec.outfit.sleeves === "none") return s`<rect x="${-r}" y="${-r}" width="${w}" height="${upper + w}" rx="${r}" fill="{{skin}}" ${S3}/>`;
  const sleeve = upper * 0.52;
  return (
    s`<rect x="${-r + 1.5}" y="${-r + 6}" width="${w - 3}" height="${upper + w - 6}" rx="${r - 1.5}" fill="{{skin}}" ${S3}/>` +
    s`<path d="M ${-r} ${sleeve} L ${-r} 0 A ${r} ${r} 0 0 1 ${r} 0 L ${r} ${sleeve} Z" fill="{{top}}" ${S3}/>` +
    s`<path d="M ${-r} ${sleeve - 5} L ${r} ${sleeve - 5}" fill="none" stroke="{{top-dark}}" stroke-width="3"/>`
  );
}

function armLowerArt(spec: CharacterSpec): string {
  const { lower, w } = spec.arm;
  const r = w / 2 - 1;
  if (spec.outfit.sleeves === "long") {
    const cuff = spec.outfit.top === "suit" || spec.outfit.top === "shirtTie" ? WHITE : "{{top-dark}}";
    return (
      s`<rect x="${-r}" y="${-r}" width="${r * 2}" height="${lower + r}" rx="${r}" fill="{{top}}" ${S3}/>` +
      s`<rect x="${-r - 1}" y="${lower - 9}" width="${r * 2 + 2}" height="9" rx="3" fill="${cuff}" ${S25}/>`
    );
  }
  return s`<rect x="${-r}" y="${-r}" width="${r * 2}" height="${lower + r + 2}" rx="${r}" fill="{{skin}}" ${S3}/>`;
}

function handArt(spec: CharacterSpec, side: -1 | 1): string {
  const r = spec.arm.hand;
  // Thumb points towards the body centre: +x for the screen-left hand.
  const tx = -side * r * 0.82;
  return (
    s`<ellipse cx="${tx}" cy="${r * 0.55}" rx="${r * 0.42}" ry="${r * 0.6}" fill="{{skin}}" ${S25} transform="rotate(${-side * 28} ${tx} ${r * 0.55})"/>` +
    s`<ellipse cx="0" cy="${r * 0.85}" rx="${r}" ry="${r * 1.12}" fill="{{skin}}" ${S3}/>` +
    s`<path d="M ${side * r * 0.2} ${r * 1.5} l 0 ${r * 0.34} M ${side * r * 0.55} ${r * 1.36} l 0 ${r * 0.3}" fill="none" stroke="{{skin-dark}}" stroke-width="2" stroke-linecap="round"/>`
  );
}

function legUpperArt(spec: CharacterSpec): string {
  const { upper, w } = spec.leg;
  const r = w / 2;
  const kind = spec.outfit.bottom;
  if (kind === "pants") return s`<rect x="${-r}" y="-6" width="${w}" height="${upper + 6 + r * 0.7}" rx="${r * 0.7}" fill="{{bottom}}" ${S3}/>`;
  let out = s`<rect x="${-r + 2}" y="-6" width="${w - 4}" height="${upper + 6 + r * 0.7}" rx="${r * 0.7}" fill="{{skin}}" ${S3}/>`;
  if (kind === "shorts") {
    const cuff = upper * 0.5;
    out += s`<path d="M ${-r} -6 L ${r} -6 L ${r + 1} ${cuff} L ${-r - 1} ${cuff} Z" fill="{{bottom}}" ${S3}/>`;
    out += s`<path d="M ${-r - 1} ${cuff - 5} L ${r + 1} ${cuff - 5}" fill="none" stroke="{{bottom-dark}}" stroke-width="3"/>`;
  }
  return out;
}

function legLowerArt(spec: CharacterSpec): string {
  const { lower, w } = spec.leg;
  const r = w / 2;
  if (spec.outfit.bottom === "pants")
    return (
      s`<rect x="${-r + 1}" y="${-r * 0.6}" width="${w - 2}" height="${lower + r * 0.6 + 3}" rx="${r * 0.55}" fill="{{bottom}}" ${S3}/>` +
      s`<path d="M ${-r + 1} ${lower - 6} L ${r - 1} ${lower - 6}" fill="none" stroke="{{bottom-dark}}" stroke-width="3"/>`
    );
  let out = s`<rect x="${-r + 2}" y="${-r * 0.6}" width="${w - 4}" height="${lower + r * 0.6 + 3}" rx="${r * 0.55}" fill="{{skin}}" ${S3}/>`;
  if (spec.outfit.socks) {
    const top = lower * 0.5;
    out += s`<path d="M ${-r + 2} ${top} L ${r - 2} ${top} L ${r - 2} ${lower + 3} L ${-r + 2} ${lower + 3} Z" fill="${WHITE}" ${S3}/>`;
    out += s`<path d="M ${-r + 2} ${top + 6} L ${r - 2} ${top + 6}" fill="none" stroke="{{accent}}" stroke-width="3"/>`;
  }
  return out;
}

function footArt(spec: CharacterSpec, side: -1 | 1): { body: string; box: Box } {
  const { w, foot } = spec.leg;
  const r = w / 2;
  const out = side * 9;
  const x0 = Math.min(-r - 3, -r - 3 + out);
  const x1 = Math.max(r + 3, r + 3 + out);
  if (spec.species) {
    // A rounded paw with two toe lines, in the "shoes" colour.
    const cx = (x0 + x1) / 2;
    const paw =
      s`<path d="M ${x0 + 10} -6 L ${x1 - 10} -6 Q ${x1 + 2} -6 ${x1 + 2} ${foot * 0.5} Q ${x1 + 2} ${foot} ${x1 - 8} ${foot} L ${x0 + 8} ${foot} Q ${x0 - 2} ${foot} ${x0 - 2} ${foot * 0.5} Q ${x0 - 2} -6 ${x0 + 10} -6 Z" fill="{{shoes}}" ${S3}/>` +
      s`<path d="M ${cx - 7} ${foot - 1.5} l 0 ${-foot * 0.42} M ${cx + 7} ${foot - 1.5} l 0 ${-foot * 0.42}" fill="none" stroke="{{shoes-dark}}" stroke-width="2.6" stroke-linecap="round"/>`;
    return { body: paw, box: [x0 - 6, -9, x1 + 6, foot + 3] };
  }
  const body =
    s`<path d="M ${x0 + 9} -5 L ${x1 - 9} -5 Q ${x1} -5 ${x1} ${foot * 0.45} L ${x1} ${foot - 4} Q ${x1} ${foot} ${x1 - 5} ${foot} L ${x0 + 5} ${foot} Q ${x0} ${foot} ${x0} ${foot - 4} L ${x0} ${foot * 0.45} Q ${x0} -5 ${x0 + 9} -5 Z" fill="{{shoes}}" ${S3}/>` +
    s`<path d="M ${x0 + 1.5} ${foot - 5} L ${x1 - 1.5} ${foot - 5} L ${x1 - 1.5} ${foot - 3} Q ${x1 - 1.5} ${foot - 1.5} ${x1 - 5} ${foot - 1.5} L ${x0 + 5} ${foot - 1.5} Q ${x0 + 1.5} ${foot - 1.5} ${x0 + 1.5} ${foot - 3} Z" fill="{{shoes-dark}}"/>` +
    s`<path d="M ${-5 + out * 0.5} ${foot * 0.2} l 10 0" fill="none" stroke="{{accent}}" stroke-width="3" stroke-linecap="round"/>`;
  return { body, box: [x0 - 3, -8, x1 + 3, foot + 3] };
}

/** Head of an animal character: no human ears or nose; a muzzle, a nose and whiskers instead. */
function animalHeadArt(spec: CharacterSpec, species: Species): string {
  const hw = spec.head.w / 2;
  const h = spec.head.h;
  const my = -0.19 * h;
  let out = s`<path d="M ${-hw} ${-0.55 * h} C ${-hw} ${-1.02 * h} ${hw} ${-1.02 * h} ${hw} ${-0.55 * h} C ${hw} ${-0.12 * h} ${hw * 0.55} 4 0 4 C ${-hw * 0.55} 4 ${-hw} ${-0.12 * h} ${-hw} ${-0.55 * h} Z" fill="{{skin}}" ${S3}/>`;
  if (spec.face.blush) for (const sd of [-1, 1]) out += s`<ellipse cx="${sd * hw * 0.66}" cy="${-0.25 * h}" rx="9" ry="5.5" fill="#ff7a8a" opacity="0.38"/>`;
  if (species === "turtle") {
    // A lighter lower face, and two nostrils.
    out += s`<path d="M ${-hw + 5} ${-0.3 * h} Q 0 ${-0.42 * h} ${hw - 5} ${-0.3 * h} C ${hw - 6} ${-0.08 * h} ${hw * 0.5} 1 0 1 C ${-hw * 0.5} 1 ${-hw + 6} ${-0.08 * h} ${-hw + 5} ${-0.3 * h} Z" fill="{{skin-light}}"/>`;
    out += s`<circle cx="-4.5" cy="${my - 17}" r="1.9" fill="{{skin-dark}}"/><circle cx="4.5" cy="${my - 17}" r="1.9" fill="{{skin-dark}}"/>`;
    return out;
  }
  if (species === "bird") return out; // the beak is the mouth
  if (species === "elephant") {
    // The trunk hangs straight down between the eyes and curls at the tip; the mouth sits beside it (see ELEPHANT_MOUTH_X).
    const d = s`M 5 ${my - 27} C 5 ${my - 12} 7 ${my - 2} 8 ${my + 6} C 9 ${my + 16} 20 ${my + 21} 29 ${my + 15} C 34 ${my + 11} 32 ${my + 4} 27 ${my + 5}`;
    out += `<path d="${d}" fill="none" stroke="{{outline}}" stroke-width="20" stroke-linecap="round"/><path d="${d}" fill="none" stroke="{{skin}}" stroke-width="14" stroke-linecap="round"/>`;
    for (const y of [-14, -5, 4]) out += s`<path d="M 1 ${my + y} q 6 2.5 12 0" fill="none" stroke="{{skin-dark}}" stroke-width="2.2" stroke-linecap="round"/>`;
    return out;
  }
  if (species === "monkey") {
    // A pale face: around each eye and down over the muzzle.
    const ex = hw * 0.43;
    const ey = -0.47 * h;
    out += s`<ellipse cx="${-ex}" cy="${ey + 1}" rx="21" ry="22" fill="{{hair}}"/><ellipse cx="${ex}" cy="${ey + 1}" rx="21" ry="22" fill="{{hair}}"/><ellipse cx="0" cy="${my - 3}" rx="32" ry="22" fill="{{hair}}"/>`;
    out += s`<ellipse cx="-4" cy="${my - 17}" rx="1.9" ry="2.6" fill="{{skin-dark}}"/><ellipse cx="4" cy="${my - 17}" rx="1.9" ry="2.6" fill="{{skin-dark}}"/>`;
    return out;
  }
  const muzzleRx = species === "dog" ? 29 : species === "lion" ? 28 : 25;
  out += s`<ellipse cx="0" cy="${my - 3}" rx="${muzzleRx}" ry="20" fill="{{skin-light}}"/>`;
  if (species === "dog") {
    out += s`<ellipse cx="0" cy="${my - 18}" rx="9.5" ry="7" fill="{{outline}}"/><ellipse cx="-3" cy="${my - 20.5}" rx="3" ry="1.8" fill="${WHITE}" opacity="0.7"/>`;
  } else {
    const k = species === "cat" ? 1 : species === "lion" ? 1.25 : 0.85;
    out += s`<path d="M ${-7 * k} ${my - 22} Q 0 ${my - 24} ${7 * k} ${my - 22} Q ${5 * k} ${my - 15} 0 ${my - 14} Q ${-5 * k} ${my - 15} ${-7 * k} ${my - 22} Z" fill="${species === "lion" ? "#8a4b3a" : NOSE_PINK}" ${OL} stroke-width="2"/>`;
    for (const sd of [-1, 1])
      for (const dy of [-7, 1])
        out += s`<path d="M ${sd * (muzzleRx - 4)} ${my - 6 + dy * 0.4} L ${sd * (hw + 9)} ${my - 8 + dy}" fill="none" ${OL} stroke-width="1.7"/>`;
  }
  return out;
}

/** The part of an animal that sits on its hips: a tail, wagged by the engine through the "tail" bone. */
function tailArt(species: Species): { body: string; box: Box } {
  const stroke = (d: string, w: number, colour = "{{skin}}") =>
    `<path d="${d}" fill="none" stroke="{{outline}}" stroke-width="${w + 6}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${colour}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  switch (species) {
    case "rabbit":
      return { body: s`<circle cx="13" cy="-4" r="13" fill="{{skin-light}}" ${S3}/>`, box: [-6, -22, 32, 14] };
    case "dog":
      return { body: stroke("M 0 0 C 22 -2 34 -16 30 -40", 12), box: [-12, -54, 46, 12] };
    case "cat":
      return { body: stroke("M 0 0 C 30 8 46 -14 34 -40 C 30 -52 40 -62 48 -58", 11) + stroke("M 40.5 -60.5 C 43 -61.5 46 -60 48 -58", 11, "{{hair}}"), box: [-12, -74, 62, 20] };
    case "turtle":
      return { body: s`<path d="M -2 -8 Q 20 -4 30 10 Q 12 10 -2 6 Z" fill="{{skin}}" ${S3}/>`, box: [-8, -14, 36, 16] };
    case "lion":
      return { body: stroke("M 0 0 C 26 6 42 -8 36 -34", 8) + s`<ellipse cx="36" cy="-42" rx="9" ry="12" fill="{{hair}}" ${S3}/>`, box: [-10, -60, 54, 16] };
    case "elephant":
      return { body: stroke("M 0 0 C 16 2 24 10 22 26", 6) + s`<path d="M 16 24 L 28 24 L 22 38 Z" fill="{{skin-dark}}" ${S25}/>`, box: [-10, -10, 36, 44] };
    case "monkey":
      return { body: stroke("M 0 0 C 34 10 52 -10 44 -34 C 40 -48 24 -48 24 -36 C 24 -28 34 -27 35 -34", 8), box: [-10, -56, 62, 20] };
    case "bird": {
      const feather = (angle: number) => s`<ellipse cx="22" cy="0" rx="20" ry="7.5" fill="{{hair}}" ${S3} transform="rotate(${angle} 0 0)"/>`;
      return { body: feather(-32) + feather(-8) + feather(16), box: [-8, -34, 50, 26] };
    }
  }
}

function headArt(spec: CharacterSpec): string {
  if (spec.species) return animalHeadArt(spec, spec.species);
  const hw = spec.head.w / 2;
  const h = spec.head.h;
  const earY = -0.42 * h;
  let out = "";
  for (const sd of [-1, 1]) {
    out += s`<ellipse cx="${sd * (hw - 1)}" cy="${earY}" rx="10" ry="13.5" fill="{{skin}}" ${S3}/>`;
    out += s`<path d="M ${sd * (hw + 2)} ${earY - 5} q ${sd * 4} 5 0 10" fill="none" stroke="{{skin-dark}}" stroke-width="2.2" stroke-linecap="round"/>`;
  }
  out += s`<path d="M ${-hw} ${-0.55 * h} C ${-hw} ${-1.02 * h} ${hw} ${-1.02 * h} ${hw} ${-0.55 * h} C ${hw} ${-0.12 * h} ${hw * 0.55} 4 0 4 C ${-hw * 0.55} 4 ${-hw} ${-0.12 * h} ${-hw} ${-0.55 * h} Z" fill="{{skin}}" ${S3}/>`;
  if (spec.face.blush)
    for (const sd of [-1, 1]) out += s`<ellipse cx="${sd * hw * 0.62}" cy="${-0.27 * h}" rx="9" ry="5.5" fill="#ff7a8a" opacity="0.38"/>`;
  if (spec.face.freckles)
    for (const sd of [-1, 1])
      for (const [dx, dy] of [[0, 0], [5, 3], [-5, 3]])
        out += s`<circle cx="${sd * hw * 0.58 + dx}" cy="${-0.3 * h + dy}" r="1.3" fill="{{skin-dark}}"/>`;
  if (spec.face.wrinkles) {
    const line = (d: string) => `<path d="${d}" fill="none" stroke="{{skin-dark}}" stroke-width="2.2" stroke-linecap="round"/>`;
    for (const sd of [-1, 1]) {
      out += line(s`M ${sd * hw * 0.8} ${-0.52 * h} l ${sd * 7} -4 M ${sd * hw * 0.81} ${-0.46 * h} l ${sd * 8} 0 M ${sd * hw * 0.8} ${-0.4 * h} l ${sd * 7} 4`);
      out += line(s`M ${sd * hw * 0.36} ${-0.3 * h} q ${sd * 7} 8 ${sd * 2} 19`);
    }
    out += line(s`M ${-hw * 0.3} ${-0.79 * h} q ${hw * 0.3} -4 ${hw * 0.6} 0 M ${-hw * 0.22} ${-0.73 * h} q ${hw * 0.22} -3 ${hw * 0.44} 0`);
  }
  out += s`<path d="M -3.5 ${-0.34 * h} Q 0 ${-0.34 * h + 6} 4.5 ${-0.34 * h + 1}" fill="none" stroke="{{skin-dark}}" stroke-width="2.6" stroke-linecap="round"/>`;
  return out;
}

// ----------------------------------------------------------- assemble ----

export function buildCharacter(spec: CharacterSpec): CharacterRig {
  const hw = spec.head.w / 2;
  const h = spec.head.h;
  const { torso, arm, leg, hips, neck } = spec;
  const ankleY = -(leg.foot - 2);
  const hipY = ankleY - leg.lower - leg.upper;
  const torsoY = -(hips.h - 4);
  const shoulderX = torso.shoulder - arm.w * 0.3;
  const shoulderY = -torso.h + arm.w * 0.55;
  const ex = hw * 0.43;
  const ey = -0.47 * h;
  const my = -0.19 * h;
  const browY = -0.655 * h;

  const bones: RigBone[] = [
    { id: "root", parent: null, x: 0, y: 0 },
    { id: "hips", parent: "root", x: 0, y: hipY },
    { id: "torso", parent: "hips", x: 0, y: torsoY },
    { id: "neck", parent: "torso", x: 0, y: -torso.h + 2 },
    { id: "head", parent: "neck", x: 0, y: -neck.len },
    { id: "browL", parent: "head", x: -ex, y: browY },
    { id: "browR", parent: "head", x: ex, y: browY },
    { id: "armUpperL", parent: "torso", x: -shoulderX, y: shoulderY },
    { id: "armLowerL", parent: "armUpperL", x: 0, y: arm.upper },
    { id: "handL", parent: "armLowerL", x: 0, y: arm.lower },
    { id: "armUpperR", parent: "torso", x: shoulderX, y: shoulderY },
    { id: "armLowerR", parent: "armUpperR", x: 0, y: arm.upper },
    { id: "handR", parent: "armLowerR", x: 0, y: arm.lower },
    { id: "legUpperL", parent: "hips", x: -leg.gap, y: 0 },
    { id: "legLowerL", parent: "legUpperL", x: 0, y: leg.upper },
    { id: "footL", parent: "legLowerL", x: 0, y: leg.lower },
    { id: "legUpperR", parent: "hips", x: leg.gap, y: 0 },
    { id: "legLowerR", parent: "legUpperR", x: 0, y: leg.upper },
    { id: "footR", parent: "legLowerR", x: 0, y: leg.lower },
  ];
  // Animals have one bone more than the standard set; the engine wags whatever is attached to it.
  if (spec.species) bones.push({ id: "tail", parent: "hips", x: torso.waist * 0.55, y: -hips.h * 0.3 });

  const parts: RigPart[] = [];
  // A bird's bare legs are the colour of its feet, not of its feathers.
  const legSkin = (art: string) => (spec.species === "bird" ? art.replaceAll("{{skin}}", "{{shoes}}") : art);
  const ar = arm.w / 2 + 3;
  const lr = leg.w / 2 + 4;
  const hip = hipsArt(spec);

  for (const [sideName, side] of [["L", -1], ["R", 1]] as const) {
    const zOff = side === -1 ? 0 : 0.1;
    parts.push(part(`legUpper${sideName}`, `legUpper${sideName}`, 10 + zOff, [-lr, -9, lr, leg.upper + leg.w * 0.4 + 4], legSkin(legUpperArt(spec))));
    parts.push(part(`legLower${sideName}`, `legLower${sideName}`, 11 + zOff, [-lr, -leg.w * 0.35 - 3, lr, leg.lower + 7], legSkin(legLowerArt(spec))));
    const foot = footArt(spec, side);
    parts.push(part(`foot${sideName}`, `foot${sideName}`, 12 + zOff, foot.box, foot.body));
    parts.push(part(`armUpper${sideName}`, `armUpper${sideName}`, 50 + zOff, [-ar, -ar, ar, arm.upper + ar + 2], armUpperArt(spec)));
    parts.push(part(`hand${sideName}`, `hand${sideName}`, 51 + zOff, [-arm.hand * 1.7, -4, arm.hand * 1.7, arm.hand * 2.2], handArt(spec, side)));
    parts.push(part(`armLower${sideName}`, `armLower${sideName}`, 52 + zOff, [-ar, -ar, ar, arm.lower + ar], armLowerArt(spec)));
    parts.push(
      part(
        `brow${sideName}`,
        `brow${sideName}`,
        47,
        [-14, -9, 14, 7],
        s`<path d="M -9.5 1 Q 0 -4.5 9.5 1" fill="none" stroke="{{hair-dark}}" stroke-width="4.6" stroke-linecap="round"/>`,
      ),
    );
  }

  parts.push(part("hips", "hips", 20, hip.box, hip.body));
  if (spec.species) {
    const tail = tailArt(spec.species);
    parts.push(part("tail", "tail", 5, tail.box, tail.body));
  }
  if (spec.species === "turtle") {
    // The shell is behind the body and wider than it, so its rim frames the torso.
    const rx = torso.shoulder + 17;
    const cy = -torso.h * 0.47;
    const ry = torso.h * 0.64;
    const shell =
      s`<ellipse cx="0" cy="${cy}" rx="${rx}" ry="${ry}" fill="{{hair}}" ${S3}/>` +
      s`<ellipse cx="0" cy="${cy}" rx="${rx - 8}" ry="${ry - 8}" fill="none" stroke="{{hair-dark}}" stroke-width="3"/>`;
    parts.push(part("shell", "torso", 22, [-rx - 4, cy - ry - 4, rx + 4, cy + ry + 4], shell));
  }
  parts.push(part("torso", "torso", 30, [-torso.shoulder - 4, -torso.h - 4, torso.shoulder + 4, 8], torsoArt(spec)));
  parts.push(
    part(
      "neck",
      "neck",
      25,
      [-neck.w / 2 - 3, -neck.len - 16, neck.w / 2 + 3, 12],
      s`<rect x="${-neck.w / 2}" y="${-neck.len - 14}" width="${neck.w}" height="${neck.len + 24}" rx="5" fill="{{skin-dark}}" ${S3}/>`,
    ),
  );
  parts.push(part("head", "head", 40, [-hw - 14, -h * 0.95, hw + 14, spec.species === "elephant" ? 22 : 8], headArt(spec)));

  for (const v of ["open", "closed", "happy", "sad", "wide"])
    parts.push(part(`eyes-${v}`, "head", 42, [-ex - 20, ey - 18, ex + 20, ey + 18], eyesArt(v, ex, ey, !!spec.face.lashes), "eyes", v));
  for (const v of ["A", "B", "C", "D", "E", "F", "G", "H", "smile", "grin", "frown", "flat", "oh", "laugh", "cry"])
    if (spec.species === "elephant") parts.push(part(`mouth-${v}`, "head", 43, [-18 + ELEPHANT_MOUTH_X, my - 13, 18 + ELEPHANT_MOUTH_X, my + 19], `<g transform="translate(${ELEPHANT_MOUTH_X} 2) scale(0.9)">${mouthArt(v, my / 0.9)}</g>`, "mouth", v));
    else parts.push(part(`mouth-${v}`, "head", 43, [-18, my - 15, 18, my + 17], spec.species === "bird" ? beakArt(v, my) : mouthArt(v, my), "mouth", v));

  const tear = (cx: number) =>
    s`<path d="M ${cx} ${ey + 13} q -6 11 0 15 q 6 -4 0 -15 Z" fill="#8fd3ff" stroke="#3d8bd9" stroke-width="1.8" stroke-linejoin="round"/><path d="M ${cx + 1} ${ey + 31} q -4 8 0 11 q 4 -3 0 -11 Z" fill="#8fd3ff" stroke="#3d8bd9" stroke-width="1.6" stroke-linejoin="round"/>`;
  parts.push(part("fx-tears", "head", 44, [-ex - 12, ey + 8, ex + 12, ey + 46], tear(-ex) + tear(ex), "faceFx", "tears"));

  if (spec.face.glasses) {
    const g =
      s`<rect x="${-ex - 14}" y="${ey - 13}" width="28" height="26" rx="9" fill="${WHITE}" fill-opacity="0.18" ${S25}/>` +
      s`<rect x="${ex - 14}" y="${ey - 13}" width="28" height="26" rx="9" fill="${WHITE}" fill-opacity="0.18" ${S25}/>` +
      s`<path d="M ${-ex + 14} ${ey - 2} Q 0 ${ey - 7} ${ex - 14} ${ey - 2} M ${-ex - 14} ${ey - 3} L ${-hw + 1} ${ey - 7} M ${ex + 14} ${ey - 3} L ${hw - 1} ${ey - 7}" fill="none" ${S25}/>`;
    parts.push(part("glasses", "head", 48, [-hw - 3, ey - 17, hw + 3, ey + 17], g));
  }

  // Rabbit ears stand well above the head.
  const headroom = spec.species === "rabbit" ? Math.round(0.95 * h) : spec.species ? Math.round(0.38 * h) : 0;
  for (const style of spec.hairStyles) {
    const art = spec.species ? animalStyleArt(spec.species, style, hw, h, ex, ey) : hairArt(style, hw, h);
    const box: Box = [-hw - 52, Math.min(-1.36 * h, -0.98 * h - headroom - 6), hw + 52, 0.5 * h];
    parts.push(part(`hair-${style}-front`, "head", 45, box, art.front, "hair", style));
    if (art.back) parts.push(part(`hair-${style}-back`, "head", 4, box, art.back, "hair", style));
    if (art.mark) parts.push(part(`hair-${style}-mark`, "head", 41, box, art.mark, "hair", style));
  }

  const height = Math.round(-(hipY + torsoY - torso.h + 2 - neck.len - 0.98 * h) + 6);
  return {
    format: "toonstudio-rig",
    version: 1,
    id: spec.id,
    name: spec.name,
    description: spec.description,
    width: Math.round((torso.shoulder + arm.w) * 2 + 16),
    height,
    palette: spec.palette,
    slots: { hair: spec.hairStyles[0], eyes: "open", mouth: "smile", faceFx: "none" },
    hairStyles: spec.hairStyles.map((id) => ({ id, name: HAIR_NAMES[id] })),
    ...(spec.species ? { hairLabel: HEAD_LABELS[spec.species], headroom } : {}),
    voice: spec.voice,
    bones,
    parts,
  };
}

// -------------------------------------------------------------- specs ----

const ADULT_M = {
  head: { w: 104, h: 112 },
  neck: { w: 26, len: 10 },
  torso: { h: 118, shoulder: 46, waist: 37 },
  hips: { h: 26 },
  arm: { upper: 70, lower: 64, w: 24, hand: 13 },
  leg: { upper: 84, lower: 82, w: 30, gap: 19, foot: 18 },
};
const ADULT_F = {
  head: { w: 102, h: 110 },
  neck: { w: 22, len: 10 },
  torso: { h: 112, shoulder: 41, waist: 32 },
  hips: { h: 26 },
  arm: { upper: 68, lower: 62, w: 21, hand: 12 },
  leg: { upper: 84, lower: 82, w: 27, gap: 17, foot: 17 },
};
const CHILD = {
  head: { w: 100, h: 106 },
  neck: { w: 21, len: 7 },
  torso: { h: 84, shoulder: 36, waist: 30 },
  hips: { h: 20 },
  arm: { upper: 50, lower: 46, w: 20, hand: 11.5 },
  leg: { upper: 56, lower: 54, w: 25, gap: 15.5, foot: 15 },
};

/** What the "hair" slot holds for each species. */
const HEAD_LABELS: Record<Species, string> = { rabbit: "Ears", dog: "Ears", cat: "Ears", turtle: "Headwear", lion: "Mane", elephant: "Ears", monkey: "Head", bird: "Head feathers" };

/** Animals are child-sized, with a slightly larger head. */
const ANIMAL = {
  head: { w: 110, h: 104 },
  neck: { w: 22, len: 6 },
  torso: { h: 82, shoulder: 37, waist: 32 },
  hips: { h: 20 },
  arm: { upper: 48, lower: 44, w: 21, hand: 12.5 },
  leg: { upper: 50, lower: 46, w: 26, gap: 16, foot: 16 },
};

export const CHARACTER_SPECS: CharacterSpec[] = [
  {
    id: "young-man",
    name: "Young Man",
    description: "Casual young adult in a striped tee and jeans.",
    voice: "male",
    ...ADULT_M,
    outfit: { top: "tee", sleeves: "short", bottom: "pants" },
    face: {},
    hairStyles: ["short", "swoop", "spiky"],
    palette: { skin: "#f6c7a1", hair: "#4a3226", top: "#3d8bfd", bottom: "#3b4a7a", shoes: "#f1f1f4", accent: "#ffd166" },
  },
  {
    id: "young-woman",
    name: "Young Woman",
    description: "Young adult with long hair, blouse and trousers.",
    voice: "female",
    ...ADULT_F,
    outfit: { top: "blouse", sleeves: "short", bottom: "pants" },
    face: { lashes: true, blush: true },
    hairStyles: ["long", "ponytail", "bob"],
    palette: { skin: "#ffdbc4", hair: "#7a4a2a", top: "#e667a8", bottom: "#2e3350", shoes: "#f5b93a", accent: "#ffffff" },
  },
  {
    id: "schoolboy",
    name: "Schoolboy",
    description: "Primary school pupil in shirt, tie and shorts.",
    voice: "child",
    ...CHILD,
    outfit: { top: "shirtTie", sleeves: "short", bottom: "shorts", socks: true },
    face: { freckles: true },
    hairStyles: ["bowl", "spiky", "short"],
    palette: { skin: "#f6c7a1", hair: "#2a2330", top: "#ffffff", bottom: "#2e3350", shoes: "#3a3340", accent: "#e5484d" },
  },
  {
    id: "schoolgirl",
    name: "Schoolgirl",
    description: "Primary school pupil in a sailor uniform with pigtails.",
    voice: "child",
    ...CHILD,
    outfit: { top: "sailor", sleeves: "short", bottom: "skirt", skirtLength: 34, socks: true },
    face: { lashes: true, blush: true },
    hairStyles: ["pigtails", "bob", "ponytail"],
    palette: { skin: "#ffdbc4", hair: "#4a3226", top: "#ffffff", bottom: "#3d4f9a", shoes: "#3a3340", accent: "#e5484d" },
  },
  {
    id: "teacher",
    name: "Teacher",
    description: "Teacher with glasses, cardigan and long skirt.",
    voice: "female",
    ...ADULT_F,
    outfit: { top: "cardigan", sleeves: "long", bottom: "skirt", skirtLength: 96 },
    face: { lashes: true, glasses: true },
    hairStyles: ["bun", "bob", "long"],
    palette: { skin: "#e8b088", hair: "#5a3a2a", top: "#22b8a6", bottom: "#59607a", shoes: "#7a4a2a", accent: "#f5b93a" },
  },
  {
    id: "office-worker",
    name: "Office Worker",
    description: "Office worker in a suit and tie.",
    voice: "male",
    ...ADULT_M,
    outfit: { top: "suit", sleeves: "long", bottom: "pants" },
    face: {},
    hairStyles: ["swoop", "short", "spiky"],
    palette: { skin: "#d19a6b", hair: "#2a2330", top: "#2e3350", bottom: "#343a5c", shoes: "#2a2330", accent: "#7c5cff" },
  },
  {
    id: "grandma",
    name: "Grandma",
    description: "Elderly Cambodian woman with grey hair, a krama scarf and a long sampot skirt.",
    voice: "female",
    ...ADULT_F,
    torso: { h: 108, shoulder: 41, waist: 35 },
    leg: { upper: 76, lower: 74, w: 27, gap: 17, foot: 17 },
    outfit: { top: "krama", sleeves: "long", bottom: "skirt", skirtLength: 104, skirtHem: true },
    face: { wrinkles: true, blush: true },
    hairStyles: ["bun", "headscarf", "bob"],
    palette: { skin: "#d9a074", hair: "#d9d9de", top: "#f4efe6", bottom: "#7a2f4f", shoes: "#6b4a2a", accent: "#c8353b" },
  },
  {
    id: "rabbit",
    name: "Rabbit",
    description: "Cheerful white rabbit in a striped tee and shorts.",
    voice: "child",
    ...ANIMAL,
    species: "rabbit",
    outfit: { top: "tee", sleeves: "short", bottom: "shorts" },
    face: { blush: true },
    hairStyles: ["upright", "lop", "bent"],
    palette: { skin: "#f4efe9", hair: "#f6b3c1", top: "#f2793a", bottom: "#3d8bfd", shoes: "#fbf8f4", accent: "#ffd166" },
  },
  {
    id: "dog",
    name: "Dog",
    description: "Friendly brown dog in a shirt and tie.",
    voice: "male",
    ...ANIMAL,
    species: "dog",
    outfit: { top: "shirtTie", sleeves: "short", bottom: "shorts" },
    face: {},
    hairStyles: ["floppy", "perky", "patch"],
    palette: { skin: "#d9a066", hair: "#8a5a3a", top: "#ffffff", bottom: "#4caf50", shoes: "#f0d2a8", accent: "#e5484d" },
  },
  {
    id: "cat",
    name: "Cat",
    description: "Curious grey cat in a sailor top and shorts.",
    voice: "female",
    ...ANIMAL,
    species: "cat",
    outfit: { top: "sailor", sleeves: "short", bottom: "shorts" },
    face: { lashes: true },
    hairStyles: ["pointed", "tufted", "striped"],
    palette: { skin: "#b9bcc9", hair: "#6d7186", top: "#ffffff", bottom: "#7c5cff", shoes: "#f2f0ea", accent: "#f5b93a" },
  },
  {
    id: "turtle",
    name: "Turtle",
    description: "Calm green turtle with a shell, wearing shorts.",
    voice: "male",
    ...ANIMAL,
    torso: { h: 82, shoulder: 39, waist: 34 },
    species: "turtle",
    outfit: { top: "plastron", sleeves: "none", bottom: "shorts" },
    face: {},
    hairStyles: ["plain", "cap", "bow"],
    palette: { skin: "#8fcf6a", hair: "#3f8f5b", top: "#f2dd9a", bottom: "#3d8bfd", shoes: "#a9dd86", accent: "#e5484d" },
  },
  {
    id: "lion",
    name: "Lion",
    description: "Proud golden lion with a mane, in a suit and tie.",
    voice: "male",
    ...ANIMAL,
    species: "lion",
    outfit: { top: "suit", sleeves: "long", bottom: "pants" },
    face: {},
    hairStyles: ["mane", "cub", "crown"],
    palette: { skin: "#f2c260", hair: "#b5662b", top: "#3b4a7a", bottom: "#2e3350", shoes: "#f6d98f", accent: "#e5484d" },
  },
  {
    id: "elephant",
    name: "Elephant",
    description: "Gentle grey elephant with big ears and a trunk, in a blouse and shorts.",
    voice: "male",
    ...ANIMAL,
    torso: { h: 84, shoulder: 40, waist: 35 },
    species: "elephant",
    outfit: { top: "blouse", sleeves: "short", bottom: "shorts" },
    face: { blush: true },
    hairStyles: ["big", "small", "flower"],
    palette: { skin: "#a9b4c6", hair: "#f3b6c4", top: "#22b8a6", bottom: "#f5b93a", shoes: "#c3ccda", accent: "#e667a8" },
  },
  {
    id: "monkey",
    name: "Monkey",
    description: "Playful brown monkey with a long tail, in a striped tee and shorts.",
    voice: "child",
    ...ANIMAL,
    species: "monkey",
    outfit: { top: "tee", sleeves: "short", bottom: "shorts" },
    face: {},
    hairStyles: ["round", "tufty", "cap"],
    palette: { skin: "#a8744f", hair: "#f1cfa5", top: "#f5b93a", bottom: "#4caf50", shoes: "#f1cfa5", accent: "#e5484d" },
  },
  {
    id: "bird",
    name: "Bird",
    description: "Chirpy blue bird with a beak and wings.",
    voice: "female",
    ...ANIMAL,
    species: "bird",
    outfit: { top: "belly", sleeves: "none", bottom: "shorts" },
    face: { blush: true },
    hairStyles: ["crest", "smooth", "bow"],
    palette: { skin: "#4aa8f0", hair: "#2f6fd0", top: "#4aa8f0", bottom: "#2f6fd0", shoes: "#f5a13a", accent: "#f5a13a" },
  },
];
