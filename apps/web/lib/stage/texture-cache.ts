import { CanvasSource, Texture } from "pixi.js";

interface Entry {
  texture: Texture | null;
  promise: Promise<Texture | null>;
  lastUsed: number;
}

/**
 * Rasterises SVG markup (or image URLs) to GPU textures once and shares them
 * between every sprite that needs them. Loading is lazy and asynchronous:
 * `get` returns null until the texture is ready and calls `onReady` when any
 * pending texture finishes so the stage can redraw.
 */
export class TextureCache {
  private entries = new Map<string, Entry>();
  private tick = 0;
  /** Textures requested but not loaded (or failed) yet. A frame exporter waits for this to reach 0. */
  pending = 0;
  onReady: () => void = () => {};

  constructor(private maxEntries = 600) {}

  private load(key: string, src: string, width: number | null, height: number | null, resolution: number): Entry {
    const promise = (async (): Promise<Texture | null> => {
      try {
        const img = new Image();
        img.decoding = "async";
        // Media served by the local API is cross-origin; without this the canvas is tainted.
        if (/^https?:/.test(src)) img.crossOrigin = "anonymous";
        img.src = src;
        await img.decode();
        const w = width ?? img.naturalWidth;
        const h = height ?? img.naturalHeight;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.ceil(w * resolution));
        canvas.height = Math.max(1, Math.ceil(h * resolution));
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const source = new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: "linear" });
        const texture = new Texture({ source });
        const entry = this.entries.get(key);
        if (!entry) {
          texture.destroy(true);
          return null;
        }
        entry.texture = texture;
        this.onReady();
        return texture;
      } catch (err) {
        console.warn("[textures] failed to load", key.slice(0, 80), err);
        return null;
      } finally {
        this.pending--;
      }
    })();
    this.pending++;
    const entry: Entry = { texture: null, promise, lastUsed: this.tick };
    this.entries.set(key, entry);
    this.evict();
    return entry;
  }

  /** Texture for SVG markup drawn at `width` x `height` logical px. */
  svg(key: string, markup: () => string, width: number, height: number, resolution = 2): Texture | null {
    let e = this.entries.get(key);
    if (!e) e = this.load(key, "data:image/svg+xml;charset=utf-8," + encodeURIComponent(markup()), width, height, resolution);
    e.lastUsed = ++this.tick;
    return e.texture;
  }

  /** Texture for an image URL (blob:, data: or same-origin) at its natural size. */
  url(key: string, url: string): Texture | null {
    let e = this.entries.get(key);
    if (!e) e = this.load(key, url, null, null, 1);
    e.lastUsed = ++this.tick;
    return e.texture;
  }

  /** Resolves when everything requested so far has finished loading. */
  async settle(): Promise<void> {
    await Promise.all([...this.entries.values()].map((e) => e.promise));
  }

  private evict(): void {
    if (this.entries.size <= this.maxEntries) return;
    const sorted = [...this.entries.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [key, entry] of sorted.slice(0, this.entries.size - this.maxEntries)) {
      entry.texture?.destroy(true);
      this.entries.delete(key);
    }
  }

  destroy(): void {
    for (const e of this.entries.values()) e.texture?.destroy(true);
    this.entries.clear();
  }
}
