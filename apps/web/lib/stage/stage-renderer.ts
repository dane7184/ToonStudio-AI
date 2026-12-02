/**
 * PixiJS stage renderer. It owns no animation logic: every frame it asks the
 * shared animation runtime (packages/animation-engine) what the scene looks
 * like at time T and mirrors that onto sprites. `render(time)` is synchronous
 * and idempotent, so the editor preview and a frame-by-frame exporter get the
 * same picture for the same timestamp.
 */
import { Application, Container, Graphics, Matrix, Sprite, Text, Texture } from "pixi.js";
import {
  ART_REFERENCE_HEIGHT,
  apply,
  cameraAt,
  cameraMatrix,
  characterInputFor,
  characterRootMatrix,
  characterScale,
  compose,
  drawOrder,
  evaluateCharacter,
  heldPropTransform,
  holderOf,
  isSceneObjectVisible,
  locate,
  mergePalette,
  multiply,
  objectTransformAt,
  resolveSvg,
  stageSize,
  textAnimationAt,
  transitionLayers,
  visibleParts,
  type Matrix as M,
  type StageSize,
} from "@toonstudio/animation-engine";
import { getBackground, getCharacter, getProp } from "@toonstudio/character-assets";
import type { CharacterObject, Project, PropObject, Scene, SceneObject, TextObject } from "@toonstudio/scene-schema";
import { TextureCache } from "./texture-cache";

/** Oriented box of an object in stage coordinates (before the camera). */
export interface ObjectBox {
  cx: number;
  cy: number;
  width: number;
  height: number;
  rotation: number;
}

export type AssetResolver = (ref: string) => string | null;

const pixiMatrix = new Matrix();
function setMatrix(target: Container, m: M): void {
  pixiMatrix.set(m[0], m[1], m[2], m[3], m[4], m[5]);
  target.setFromMatrix(pixiMatrix);
}

interface Node {
  container: Container;
  box: ObjectBox | null;
  update(obj: SceneObject, scene: Scene, t: number, layer: SceneLayer): void;
  destroy(): void;
}

class CharacterNode implements Node {
  container = new Container();
  box: ObjectBox | null = null;
  private sprites = new Map<string, Sprite>();
  private paletteKey = "";

  update(obj: SceneObject, scene: Scene, t: number, layer: SceneLayer): void {
    const o = obj as CharacterObject;
    const rig = getCharacter(o.characterId);
    if (!rig) {
      this.container.visible = false;
      this.box = null;
      return;
    }
    const stage = layer.stage;
    const tr = objectTransformAt(o, t);
    const root = characterRootMatrix(o, tr, rig, stage);
    const frame = evaluateCharacter(rig, characterInputFor(scene, o, t), root);
    const palette = mergePalette(rig.palette, o.customization);
    const paletteKey = `${rig.id}|${Object.values(palette).join("")}`;
    if (paletteKey !== this.paletteKey) {
      this.paletteKey = paletteKey;
      for (const s of this.sprites.values()) s.texture = Texture.EMPTY;
    }
    this.container.alpha = tr.opacity;

    const shown = new Set<string>();
    let index = 0;
    for (const part of visibleParts(rig, frame.slots)) {
      const texture = layer.textures.svg(`${paletteKey}|${part.id}`, () => resolveSvg(part.svg, palette), part.width, part.height, 2);
      if (!texture) continue;
      let sprite = this.sprites.get(part.id);
      if (!sprite) {
        sprite = new Sprite(texture);
        this.sprites.set(part.id, sprite);
        this.container.addChild(sprite);
      }
      if (sprite.texture !== texture) sprite.texture = texture;
      sprite.visible = true;
      sprite.zIndex = index++;
      // Texture is rasterised at 2x: scale back and pin the part's pivot to the bone joint.
      setMatrix(sprite, multiply(frame.world[part.bone], [0.5, 0, 0, 0.5, -part.pivotX, -part.pivotY]));
      shown.add(part.id);
    }
    for (const [id, sprite] of this.sprites) if (!shown.has(id)) sprite.visible = false;
    this.container.sortableChildren = true;

    const k = characterScale(rig, tr.scale, stage);
    const h = rig.height * k;
    const centre = apply(compose({ x: tr.x * stage.width, y: tr.y * stage.height, rotation: tr.rotation, scaleX: 1, scaleY: 1 }), 0, -h / 2);
    this.box = { cx: centre.x, cy: centre.y, width: rig.width * k, height: h, rotation: tr.rotation };
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}

class PropNode implements Node {
  container = new Container();
  box: ObjectBox | null = null;
  private sprite = new Sprite();

  constructor() {
    this.sprite.anchor.set(0.5, 1);
    this.container.addChild(this.sprite);
  }

  update(obj: SceneObject, scene: Scene, t: number, layer: SceneLayer): void {
    const o = obj as PropObject;
    const stage = layer.stage;
    // A held prop is centred on its holder's palm; a free one stands on its x / y.
    const held = heldPropTransform(scene, o, t, stage, getCharacter);
    const tr = held ?? objectTransformAt(o, t);
    this.sprite.anchor.set(0.5, held ? 0.5 : 1);
    const art = stage.height / ART_REFERENCE_HEIGHT;
    let texture: Texture | null = null;
    let w = 200;
    let h = 200;
    const builtIn = o.propId ? getProp(o.propId) : undefined;
    if (builtIn) {
      w = builtIn.width;
      h = builtIn.height;
      texture = layer.textures.svg(`prop|${builtIn.id}`, () => builtIn.svg, w, h, 2);
    } else if (o.src) {
      const url = layer.resolveAsset(o.src);
      if (url) {
        texture = layer.textures.url(`asset|${o.src}`, url);
        if (texture) {
          // Imported images are fitted into a 400 art-px box at scale 1.
          const fit = 400 / Math.max(texture.width, texture.height);
          w = texture.width * fit;
          h = texture.height * fit;
        }
      }
    }
    const width = w * art * tr.scale;
    const height = h * art * tr.scale;
    this.sprite.visible = !!texture;
    if (texture) {
      if (this.sprite.texture !== texture) this.sprite.texture = texture;
      this.sprite.width = width;
      this.sprite.height = height;
      // A held prop mirrors with its holder, like everything else they wear or carry.
      const flip = o.flipX !== (held !== null && (holderOf(scene, o)?.flipX ?? false));
      this.sprite.scale.x = Math.abs(this.sprite.scale.x) * (flip ? -1 : 1);
    }
    this.container.position.set(tr.x * stage.width, tr.y * stage.height);
    this.container.angle = tr.rotation;
    this.container.alpha = tr.opacity;
    const centre = apply(compose({ x: tr.x * stage.width, y: tr.y * stage.height, rotation: tr.rotation, scaleX: 1, scaleY: 1 }), 0, held ? 0 : -height / 2);
    this.box = { cx: centre.x, cy: centre.y, width, height, rotation: tr.rotation };
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}

const FONT = '"Segoe UI", "Noto Sans", "Helvetica Neue", Arial, sans-serif';

class TextNode implements Node {
  container = new Container();
  box: ObjectBox | null = null;
  private bubble = new Graphics();
  private label = new Text({ text: "", style: { fontFamily: FONT } });
  private styleKey = "";
  private bubbleKey = "";

  constructor() {
    this.label.anchor.set(0.5);
    this.container.addChild(this.bubble, this.label);
  }

  update(obj: SceneObject, scene: Scene, t: number, layer: SceneLayer): void {
    const o = obj as TextObject;
    const stage = layer.stage;
    const tr = objectTransformAt(o, t);
    const anim = textAnimationAt(o, t);
    const bubble = o.style === "speech" || o.style === "thought";
    const fill = bubble ? "#2b2440" : o.color;

    const styleKey = [o.style, o.fontSize, fill, o.align, o.maxWidth, stage.width].join("|");
    if (styleKey !== this.styleKey) {
      this.styleKey = styleKey;
      this.label.style = {
        fontFamily: FONT,
        fontSize: o.fontSize,
        fontWeight: o.style === "title" ? "800" : o.style === "plain" ? "500" : "600",
        fill,
        align: o.align,
        wordWrap: true,
        wordWrapWidth: o.maxWidth * stage.width,
        lineHeight: Math.round(o.fontSize * 1.25),
        padding: 8,
        ...(o.style === "title" ? { stroke: { color: "#2b2440", width: Math.max(4, o.fontSize * 0.14), join: "round" as const } } : {}),
      };
      this.bubbleKey = "";
    }
    // The full text decides the layout so a typewriter reveal does not resize the bubble.
    if (this.label.text !== o.text) {
      this.label.text = o.text;
      this.bubbleKey = "";
    }
    const fullW = Math.max(this.label.width, o.fontSize);
    const fullH = Math.max(this.label.height, o.fontSize);
    const shown = Number.isFinite(anim.visibleChars) ? o.text.slice(0, anim.visibleChars) : o.text;

    const padX = bubble ? o.fontSize * 0.75 : o.style === "subtitle" || o.background ? o.fontSize * 0.5 : 0;
    const padY = bubble ? o.fontSize * 0.55 : o.style === "subtitle" || o.background ? o.fontSize * 0.3 : 0;
    const w = fullW + padX * 2;
    const h = fullH + padY * 2;
    const cx = tr.x * stage.width;
    const cy = tr.y * stage.height;

    // Tail towards the speaking character (in this node's local, unrotated space).
    let tail: { x: number; y: number } | null = null;
    if (bubble && o.targetId) {
      const target = layer.boxOf(o.targetId);
      if (target) {
        const top = apply(
          compose({ x: target.cx, y: target.cy, rotation: target.rotation, scaleX: 1, scaleY: 1 }),
          0,
          -target.height * 0.36,
        );
        tail = { x: Math.round(top.x - cx), y: Math.round(top.y - cy) };
      }
    }

    const bubbleKey = [o.style, o.background, Math.round(w), Math.round(h), tail?.x, tail?.y].join("|");
    if (bubbleKey !== this.bubbleKey) {
      this.bubbleKey = bubbleKey;
      const g = this.bubble;
      g.clear();
      const r = Math.min(h / 2, o.fontSize * 0.9);
      const line = { color: "#2b2440", width: Math.max(3, o.fontSize * 0.09) };
      if (bubble) {
        if (tail && Math.hypot(tail.x, tail.y) > h * 0.7) {
          const len = Math.hypot(tail.x, tail.y);
          const ux = tail.x / len;
          const uy = tail.y / len;
          if (o.style === "speech") {
            const reach = Math.min(len * 0.55, h * 0.5 + o.fontSize * 1.6);
            const base = o.fontSize * 0.45;
            g.poly([-uy * base, ux * base, uy * base, -ux * base, ux * reach, uy * reach]).fill("#ffffff").stroke(line);
          } else {
            for (let i = 0; i < 3; i++) {
              const d = h * 0.5 + o.fontSize * (0.5 + i * 0.75);
              if (d > len * 0.8) break;
              g.circle(ux * d, uy * d, o.fontSize * (0.3 - i * 0.07)).fill("#ffffff").stroke(line);
            }
          }
        }
        g.roundRect(-w / 2, -h / 2, w, h, o.style === "thought" ? h / 2 : r).fill("#ffffff").stroke(line);
        if (o.style === "speech" && tail && Math.hypot(tail.x, tail.y) > h * 0.7) {
          // Hide the outline where the tail joins the bubble.
          const len = Math.hypot(tail.x, tail.y);
          const ux = tail.x / len;
          const uy = tail.y / len;
          const base = o.fontSize * 0.45 - line.width / 2;
          const reach = h * 0.5 + 2;
          g.poly([-uy * base, ux * base, uy * base, -ux * base, uy * base + ux * reach, -ux * base + uy * reach, -uy * base + ux * reach, ux * base + uy * reach]).fill("#ffffff");
          g.roundRect(-w / 2 + line.width, -h / 2 + line.width, w - line.width * 2, h - line.width * 2, Math.max(1, r - line.width)).fill("#ffffff");
        }
      } else if (o.style === "subtitle") {
        g.roundRect(-w / 2, -h / 2, w, h, o.fontSize * 0.3).fill({ color: o.background ?? "#000000", alpha: 0.62 });
      } else if (o.background) {
        g.roundRect(-w / 2, -h / 2, w, h, o.fontSize * 0.3).fill(o.background);
      }
    }

    if (shown !== o.text) {
      // Typewriter: keep the first glyph where it will finally sit.
      this.label.text = shown;
      this.label.anchor.set(0, 0);
      this.label.position.set(-fullW / 2, -fullH / 2);
      this.label.style.align = "left";
      this.bubbleKey = "";
      this.styleKey = "";
    } else {
      this.label.anchor.set(0.5);
      this.label.position.set(0, 0);
    }

    this.container.position.set(cx, cy + anim.dy);
    this.container.angle = tr.rotation;
    this.container.scale.set(tr.scale * anim.scale);
    this.container.alpha = tr.opacity * anim.opacity;
    this.box = { cx, cy, width: w * tr.scale, height: h * tr.scale, rotation: tr.rotation };
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}

class SceneLayer {
  container = new Container();
  private background = new Sprite();
  private backdrop = new Graphics();
  private world = new Container();
  private nodes = new Map<string, { type: string; node: Node }>();
  private sceneId = "";
  private backdropKey = "";
  stage: StageSize = { width: 1080, height: 1920 };

  constructor(
    readonly textures: TextureCache,
    readonly resolveAsset: AssetResolver,
  ) {
    this.world.sortableChildren = true;
    this.background.anchor.set(0.5);
    this.world.addChild(this.background);
    this.background.zIndex = -100000;
    this.container.addChild(this.backdrop, this.world);
  }

  boxOf(id: string): ObjectBox | null {
    return this.nodes.get(id)?.node.box ?? null;
  }

  boxes(): Map<string, ObjectBox> {
    const out = new Map<string, ObjectBox>();
    for (const [id, { node }] of this.nodes) if (node.box && node.container.visible) out.set(id, node.box);
    return out;
  }

  sync(scene: Scene, t: number, stage: StageSize): void {
    this.stage = stage;
    if (scene.id !== this.sceneId) {
      this.sceneId = scene.id;
      for (const { node } of this.nodes.values()) node.destroy();
      this.nodes.clear();
    }
    const backdropKey = `${scene.backgroundColor}|${stage.width}|${stage.height}`;
    if (backdropKey !== this.backdropKey) {
      this.backdropKey = backdropKey;
      this.backdrop.clear().rect(0, 0, stage.width, stage.height).fill(scene.backgroundColor);
    }

    // Background art: "cover" fit, full height, horizontally centred.
    let bgTexture: Texture | null = null;
    const bg = scene.backgroundId ? getBackground(scene.backgroundId) : undefined;
    if (bg) bgTexture = this.textures.svg(`bg|${bg.id}`, () => bg.svg, 1920, 1080, 1.5);
    else if (scene.backgroundSrc) {
      const url = this.resolveAsset(scene.backgroundSrc);
      if (url) bgTexture = this.textures.url(`asset|${scene.backgroundSrc}`, url);
    }
    this.background.visible = !!bgTexture;
    if (bgTexture) {
      if (this.background.texture !== bgTexture) this.background.texture = bgTexture;
      const k = Math.max(stage.width / bgTexture.width, stage.height / bgTexture.height);
      this.background.scale.set(k);
      this.background.position.set(stage.width / 2, stage.height / 2);
    }

    setMatrix(this.world, cameraMatrix(cameraAt(scene, t), stage));

    const alive = new Set<string>();
    const ordered = drawOrder(scene);
    // Characters and props first so bubbles can aim at up-to-date boxes.
    const pass = [...ordered.filter((o) => o.type !== "text"), ...ordered.filter((o) => o.type === "text")];
    for (const obj of pass) {
      alive.add(obj.id);
      let entry = this.nodes.get(obj.id);
      if (!entry || entry.type !== obj.type) {
        entry?.node.destroy();
        const node = obj.type === "character" ? new CharacterNode() : obj.type === "prop" ? new PropNode() : new TextNode();
        entry = { type: obj.type, node };
        this.nodes.set(obj.id, entry);
        this.world.addChild(node.container);
      }
      const visible = isSceneObjectVisible(scene, obj, t);
      entry.node.container.visible = visible;
      // Text keeps a stable order above the cast unless z says otherwise.
      entry.node.container.zIndex = ordered.indexOf(obj);
      if (visible) entry.node.update(obj, scene, t, this);
    }
    for (const [id, entry] of this.nodes) {
      if (!alive.has(id)) {
        entry.node.destroy();
        this.nodes.delete(id);
      }
    }
  }

  destroy(): void {
    for (const { node } of this.nodes.values()) node.destroy();
    this.container.destroy({ children: true });
  }
}

export interface StageRendererOptions {
  canvas: HTMLCanvasElement;
  /** Backing-store pixel size. */
  width: number;
  height: number;
  resolveAsset?: AssetResolver;
  /** Keep the drawing buffer readable (needed for thumbnails / frame capture). */
  preserveDrawingBuffer?: boolean;
}

export class StageRenderer {
  private app = new Application();
  private root = new Container();
  private current!: SceneLayer;
  private outgoing!: SceneLayer;
  private mask = new Graphics();
  readonly textures = new TextureCache();
  private project: Project | null = null;
  private lastTime = 0;
  private ready = false;
  private destroyed = false;
  /** Called when late-loading textures require a redraw. */
  onInvalidate: () => void = () => {};

  static async create(options: StageRendererOptions): Promise<StageRenderer> {
    const r = new StageRenderer();
    await r.app.init({
      canvas: options.canvas,
      width: options.width,
      height: options.height,
      backgroundColor: "#000000",
      antialias: true,
      autoStart: false,
      sharedTicker: false,
      preference: "webgl",
      preserveDrawingBuffer: options.preserveDrawingBuffer ?? false,
      powerPreference: "low-power",
    });
    const resolve = options.resolveAsset ?? (() => null);
    r.outgoing = new SceneLayer(r.textures, resolve);
    r.current = new SceneLayer(r.textures, resolve);
    r.root.addChild(r.outgoing.container, r.current.container, r.mask);
    r.app.stage.addChild(r.root);
    r.textures.onReady = () => {
      if (r.destroyed) return;
      r.render(r.lastTime);
      r.onInvalidate();
    };
    r.ready = true;
    return r;
  }

  setProject(project: Project): void {
    this.project = project;
  }

  resize(width: number, height: number): void {
    if (!this.ready || this.destroyed) return;
    this.app.renderer.resize(Math.max(2, Math.round(width)), Math.max(2, Math.round(height)));
    this.render(this.lastTime);
  }

  /** Draw the project at global time `time` (seconds). */
  render(time: number): void {
    const project = this.project;
    if (!project || !this.ready || this.destroyed) return;
    this.lastTime = time;
    const stage = stageSize(project);
    const k = this.app.renderer.width / stage.width;
    this.root.scale.set(k, this.app.renderer.height / stage.height);

    const loc = locate(project, time);
    const scene = project.scenes[loc.sceneIndex];
    this.current.sync(scene, loc.localTime, stage);
    if (loc.transition) {
      const from = project.scenes[loc.transition.fromSceneIndex];
      this.outgoing.container.visible = true;
      this.outgoing.sync(from, from.duration, stage);
      const layers = transitionLayers(loc.transition.type, loc.transition.progress, stage);
      this.current.container.position.set(layers.incoming.x, layers.incoming.y);
      this.current.container.alpha = layers.incoming.alpha;
      this.outgoing.container.position.set(layers.outgoing.x, layers.outgoing.y);
      this.outgoing.container.alpha = layers.outgoing.alpha;
    } else {
      this.outgoing.container.visible = false;
      this.current.container.position.set(0, 0);
      this.current.container.alpha = 1;
    }
    this.app.renderer.render(this.app.stage);
  }

  /** Boxes of the visible objects of the scene drawn last, in stage coordinates. */
  boxes(): Map<string, ObjectBox> {
    return this.ready ? this.current.boxes() : new Map();
  }

  /** PNG data URL of the current frame, scaled to `maxSize` on the long edge. */
  snapshot(maxSize = 360): string | null {
    if (!this.ready || this.destroyed) return null;
    this.app.renderer.render(this.app.stage);
    const src = this.app.canvas as HTMLCanvasElement;
    const k = Math.min(1, maxSize / Math.max(src.width, src.height));
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(src.width * k));
    out.height = Math.max(1, Math.round(src.height * k));
    const ctx = out.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(src, 0, 0, out.width, out.height);
    return out.toDataURL("image/png");
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (!this.ready) return;
    this.current.destroy();
    this.outgoing.destroy();
    this.textures.destroy();
    // Keep the <canvas> element: React owns it.
    this.app.destroy({ removeView: false }, { children: true });
  }
}
