import { Assets, Sprite, type Spritesheet, type Texture } from 'pixi.js';

/** A frame's original-art size and position on its source sheet (written by tools/process_art.py). */
export interface ArtInfo {
  w: number;
  h: number;
  sheetX: number;
  sheetY: number;
}

/**
 * A single-level sprite sheet from the art pipeline. Frames may be packed
 * at a reduced scale; everything here works in original-art px, so callers
 * never see the packing scale.
 */
export class Atlas {
  private constructor(private readonly sheet: Spritesheet) {}

  static async load(path: string): Promise<Atlas> {
    const sheet = await Assets.load<Spritesheet>({
      src: `${import.meta.env.BASE_URL}assets/${path}`,
      // Objects and effects are drawn at many sizes, mostly smaller than packed: mipmaps keep them clean.
      data: { textureOptions: { autoGenerateMipmaps: true, scaleMode: 'linear', mipmapFilter: 'linear' } },
    });
    return new Atlas(sheet);
  }

  has(frame: string): boolean {
    return frame in this.sheet.textures;
  }

  /** Frame names starting with `prefix`, in numeric order (`dirt-0`, `dirt-1`, …). */
  list(prefix: string): string[] {
    return Object.keys(this.sheet.textures)
      .filter((n) => n.startsWith(prefix))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }

  texture(frame: string): Texture {
    const t = this.sheet.textures[frame];
    if (!t) throw new Error(`atlas has no frame "${frame}"`);
    return t;
  }

  art(frame: string): ArtInfo {
    return (this.sheet.data.frames[frame] as unknown as { art: ArtInfo }).art;
  }

  /** A sprite laid out in source-sheet px: placed where the frame sat on the sheet, at its original size. */
  sheetSprite(frame: string): Sprite {
    const a = this.art(frame);
    const s = new Sprite(this.texture(frame));
    s.position.set(a.sheetX, a.sheetY);
    s.scale.set(a.w / s.texture.width, a.h / s.texture.height);
    return s;
  }

  /** Points `sprite` at `frame`, sized so its larger side is `size` units. */
  setFrame(sprite: Sprite, frame: string, size: number): void {
    const a = this.art(frame);
    this.setFrameScale(sprite, frame, size / Math.max(a.w, a.h));
  }

  /** Points `sprite` at `frame`, drawn at `unitsPerArtPx` (so frames of one animation keep their relative sizes). */
  setFrameScale(sprite: Sprite, frame: string, unitsPerArtPx: number): void {
    const a = this.art(frame);
    sprite.texture = this.texture(frame);
    sprite.scale.set((unitsPerArtPx * a.w) / sprite.texture.width, (unitsPerArtPx * a.h) / sprite.texture.height);
  }
}
